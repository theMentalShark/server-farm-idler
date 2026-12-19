import { describe, expect, it } from 'vitest';
import { advance, apply, derive, newGame, perJob, step, usedByOthers, availableRoom, type GameState } from '../src/sim';
import { migrate } from '../src/save/save';
import { createRng } from '../src/util/rng';
import { atx, HOT, STOCK, withParts } from './helpers';

const addMachine = (s: GameState) => {
  const r = apply(s, { type: 'addMachine' });
  if (!r.ok) throw new Error(r.reason);
  return r.state;
};
/** Builds a second machine from the given parts, in a room big enough for both. */
function twoMachines(parts: string[] = STOCK, over: Partial<GameState> = {}): GameState {
  let s = withParts(parts, { room: 'garage', ...over });
  s = addMachine(s);
  s = { ...s, money: 1e9 };
  for (const def of parts) {
    const r = apply(s, { type: 'buy', def });
    if (!r.ok) throw new Error(`${def}: ${r.reason}`);
    s = r.state;
  }
  return { ...s, money: over.money ?? 1000 };
}

describe('several machines in one room', () => {
  it('a room holds machines until its units run out', () => {
    let s = withParts(STOCK, { room: 'closet' }); // ATX tower = 2 units, closet holds 2
    expect(apply(s, { type: 'addMachine' }).ok).toBe(false);
    s = { ...s, room: 'garage' };
    s = addMachine(s);
    expect(s.others).toHaveLength(1);
    expect(usedByOthers(s)).toBe(2);
    expect(availableRoom(s)).toBe(6);
    expect(s.machine.build.case).toBeNull();
  });

  it('the new machine needs a case that fits what is left of the room', () => {
    let s = withParts(['case-2u', 'board-atx-g0', 'cpu-std-g0', 'ram-m-g0', 'psu-mid-g0', 'cooler-server-g0'], { room: 'garage' });
    s = addMachine(s);
    s = { ...s, money: 1e6 };
    expect(apply(s, { type: 'buy', def: 'case-atx' }).ok).toBe(true); // 3 + 2 of 8 units
    const r = apply(s, { type: 'buy', def: 'case-rack' }); // needs 8, only 5 left
    expect(r.ok).toBe(false);
    expect(r.ok ? '' : r.reason).toMatch(/units of room/);
  });

  it('you cannot add a machine before the current one has a case', () => {
    let s = { ...newGame(1), room: 'garage', money: 1e6 };
    expect(apply(s, { type: 'addMachine' }).ok).toBe(false);
  });

  it('switching machines swaps which one you edit, and keeps each build', () => {
    let s = twoMachines();
    const second = s.machine.id;
    const first = s.others[0].id;
    s = apply(s, { type: 'selectMachine', id: first }).state;
    expect(s.machine.id).toBe(first);
    expect(s.others[0].id).toBe(second);
    expect(s.machine.build.case).not.toBeNull();
    expect(s.others[0].build.case).not.toBeNull();
    expect(apply(s, { type: 'selectMachine', id: 999 }).ok).toBe(false);
  });

  it('the room rent is paid once, but power, bandwidth and staff are paid per machine', () => {
    const one = derive(withParts(STOCK, { room: 'garage' }));
    const two = derive(twoMachines());
    expect(two.bills.space).toBeCloseTo(one.bills.space, 9);
    expect(two.bills.power).toBeGreaterThan(one.bills.power * 1.5);
  });

  it('customers are shared: a second machine adds capacity, not demand', () => {
    const j = { jobs: { ...perJob(0), web: 1 } };
    const one = derive(withParts(STOCK, { room: 'garage', marketing: 0, ...j }));
    const two = derive(twoMachines(STOCK, { marketing: 0, ...j }));
    expect(two.income).toBeLessThanOrEqual(one.demand * 0.1 * 1.0001 + 1e-9 + one.income);
    // demand-limited machine: the pair earns about what one earned, not double
    const demandLimited = { marketing: 0, jobs: { ...perJob(0), volunteer: 1 } };
    const a = derive(withParts([...STOCK, 'nic-c-g0'], { room: 'garage', ...demandLimited, jobs: { ...perJob(0), web: 1 } }));
    const b = derive(twoMachines([...STOCK, 'nic-c-g0'], { ...demandLimited, jobs: { ...perJob(0), web: 1 } }));
    expect(b.income).toBeCloseTo(a.income, 6);
    // with plenty of customers the second machine nearly doubles income
    const busy = { marketing: 30, jobs: { ...perJob(0), web: 1 } };
    const c = derive(withParts([...STOCK, 'nic-c-g0'], { room: 'garage', ...busy }));
    const d2 = derive(twoMachines([...STOCK, 'nic-c-g0'], busy));
    expect(d2.income).toBeGreaterThan(c.income * 1.8);
  });

  it('each machine heats and shuts down on its own', () => {
    let s = twoMachines(STOCK, HOT);
    s = { ...s, machine: { ...s.machine, clock: 1.5 }, others: s.others.map((o) => ({ ...o, clock: 0.5 })) };
    const rng = createRng(1);
    for (let i = 0; i < 1800 && s.machine.status !== 'shutdown'; i++) s = step(s, 0.1, rng);
    expect(s.machine.status).toBe('shutdown');
    expect(s.others[0].status).not.toBe('shutdown');
    expect(s.stats.shutdowns).toBeGreaterThan(0);
  });

  it('scrapping a machine sends its parts to storage', () => {
    let s = twoMachines();
    const gone = s.others[0];
    const n = gone.build.cpus.length + gone.build.ram.length + 4;
    s = apply(s, { type: 'scrapMachine', id: gone.id }).state;
    expect(s.others).toHaveLength(0);
    expect(s.inventory.length).toBeGreaterThanOrEqual(n);
    expect(apply(s, { type: 'scrapMachine', id: s.machine.id }).ok).toBe(false); // the last machine stays
  });

  it('a smaller room cannot hold the whole fleet', () => {
    const s = twoMachines();
    const r = apply(s, { type: 'rentRoom', room: 'closet' });
    expect(r.ok).toBe(false);
    expect(r.ok ? '' : r.reason).toMatch(/units/);
  });

  it('every machine earns while you are away', () => {
    const parts = [...STOCK, 'nic-c-g0'];
    const s = { ...twoMachines(parts, { marketing: 30, money: 0 }), lastSavedAt: 1 };
    const solo = advance({ ...withParts(parts, { room: 'garage', marketing: 30, money: 0 }) }, 600, createRng(2), 1, { offline: true });
    const duo = advance(s, 600, createRng(2), 1, { offline: true });
    expect(duo.money).toBeGreaterThan(solo.money * 1.5);
  });

  it('saves with several machines round-trip, and version 4 saves get machine id 1', () => {
    const s = twoMachines();
    const back = migrate(JSON.parse(JSON.stringify(s)));
    expect(back.ok).toBe(true);
    if (back.ok) expect(back.state.others).toHaveLength(1);
    const v4 = JSON.parse(JSON.stringify(withParts(STOCK)));
    v4.version = 4;
    delete v4.others;
    delete v4.nextMachine;
    delete v4.machine.id;
    const up = migrate(v4);
    expect(up.ok).toBe(true);
    if (up.ok) {
      expect(up.state.machine.id).toBe(1);
      expect(up.state.nextMachine).toBe(2);
    }
    const bad = JSON.parse(JSON.stringify(s));
    bad.others[0].id = bad.machine.id;
    expect(migrate(bad).ok).toBe(false);
  });

  it('a fleet of identical machines is atx() build parts, kept simple', () => {
    expect(atx(['cpu-std-g0'])).toContain('case-atx');
  });
});

describe('taking a part out', () => {
  it('goes to storage and can be installed again', () => {
    const s = withParts(STOCK);
    const cpu = s.machine.build.cpus[0];
    const out = apply(s, { type: 'uninstall', iid: cpu.iid });
    expect(out.ok).toBe(true);
    expect(out.state.machine.build.cpus).toHaveLength(0);
    expect(out.state.inventory.map((p) => p.iid)).toContain(cpu.iid);
    const back = apply(out.state, { type: 'install', iid: cpu.iid });
    expect(back.ok).toBe(true);
    expect(back.state.machine.build.cpus).toHaveLength(1);
    expect(back.state.inventory.map((p) => p.iid)).not.toContain(cpu.iid);
  });
});
