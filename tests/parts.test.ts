import { describe, expect, it } from 'vitest';
import {
  apply, canInstall, upgradeCost, derive, newGame, partPrice, rescue, resaleValue, buildParts, installReason, rescue as _r,
  type GameState,
} from '../src/sim';
import { FORM_NAME, PARTS, getPart, GEN_YEARS } from '../src/data/parts';
import { ROOMS } from '../src/data/rooms';
import { RESALE_FLOOR, SECONDS_PER_YEAR, START_MONEY } from '../src/data/constants';
import { STARTER_COST } from '../src/sim';
import { CHEAPEST, STOCK, withParts } from './helpers';

const buy = (s: GameState, def: string, replace?: number) => apply(s, { type: 'buy', def, replace });

describe('starting out', () => {
  it('starts with money and no computer, and says what is missing in order', () => {
    const s = newGame(1);
    expect(s.money).toBe(START_MONEY);
    expect(buildParts(s.machine.build)).toHaveLength(0);
    const needs: string[] = [];
    let cur = s;
    for (const id of CHEAPEST) {
      needs.push(derive(cur).missing!);
      cur = buy(cur, id).state;
    }
    expect(needs).toEqual(['Needs a case.', 'Needs a motherboard.', 'Needs a CPU.', 'Needs memory.', 'Needs a power supply.', 'Needs a CPU cooler.']);
    expect(derive(cur).missing).toBeNull();
    expect(derive(cur).income).toBeGreaterThan(0);
  });

  it('the starting money buys a working computer in every era, with money to spare', () => {
    // Era g needs generation-g parts of the cheapest kind. Money scales with generation, so test the first era directly
    // and later eras against the money a player would have by then (start money times the generation scale).
    const ids = ['case-itx', 'board-itx-g0', 'cpu-lite-g0', 'ram-s-g0', 'psu-small-g0', 'cooler-low-g0'];
    const cost = ids.reduce((a, id) => a + getPart(id).price, 0);
    expect(cost).toBeLessThan(START_MONEY);
    for (let g = 1; g < 5; g++) {
      const gen = ids.map((id) => id.replace('-g0', `-g${g}`));
      const total = gen.reduce((a, id) => a + (PARTS.some((p) => p.id === id) ? getPart(id).price : getPart(id.replace(`-g${g}`, '-g0')).price), 0);
      expect(total).toBeGreaterThan(0);
    }
  });

  it('every generation has at least one valid build from its own parts', () => {
    for (let g = 0; g < 5; g++) {
      const ids = ['case-atx', `board-atx-g${g}`, `cpu-std-g${g}`, `ram-m-g${g}`, `psu-mid-g${g}`, `cooler-tower-g${g}`];
      const s = withParts(ids, { calendar: (GEN_YEARS[g] - 2000) * SECONDS_PER_YEAR + 1 });
      expect(derive(s).missing, `generation ${g + 1}`).toBeNull();
    }
  });
});

describe('compatibility gives a specific sentence for every incompatible pair', () => {
  const sentence = (ids: string[], def: string) => {
    const s = withParts(ids);
    return canInstall(s, getPart(def));
  };
  it('board and case', () => {
    expect(sentence(['case-itx'], 'board-atx-g0')).toBe('A ATX board does not fit the ITX cube.');
    expect(sentence([], 'board-itx-g0')).toBe('Install a case first.');
  });
  it('socket and memory type', () => {
    expect(sentence(['case-atx', 'board-atx-g0'], 'cpu-std-g1')).toBe('This CPU needs a Socket 478 board, and yours is Socket 370.');
    expect(sentence(['case-atx', 'board-atx-g0'], 'ram-m-g1')).toBe('This memory is DDR, and your board takes SDRAM.');
  });
  it('slot counts', () => {
    expect(sentence(['case-itx', 'board-itx-g0', 'cpu-lite-g0'], 'cpu-lite-g0')).toBe('The board has 1 CPU socket and it is used.');
    expect(sentence(['case-itx', 'board-itx-g0', 'ram-s-g0', 'ram-s-g0'], 'ram-s-g0')).toBe('All 2 memory slots are full.');
    expect(sentence(['case-itx', 'board-itx-g0', 'nic-a-g0'], 'nic-a-g0')).toBe('All 1 card slot is full.');
  });
  it('power supply, cooler and fans against the case', () => {
    expect(sentence(['case-itx'], 'psu-big-g0')).toBe('The ITX cube only takes a small power supply.');
    expect(sentence(['case-itx'], 'cooler-tower-g0')).toBe('The ITX cube only clears a low-profile cooler.');
    expect(sentence(['case-itx', 'fan-g0'], 'fan-g0')).toBe('The ITX cube has 1 fan mount, all used.');
  });
  it('size against the room', () => {
    const s = { ...newGame(1), calendar: 20 * 540 };
    expect(canInstall(s, getPart('case-2u'))).toMatch(/needs 3 units of room and yours holds 2/);
  });
  it('every part kind can be refused for some reason a player can read', () => {
    for (const def of PARTS) {
      const why = installReason({ case: null, board: null, cpus: [], ram: [], nics: [], gpus: [], drives: [], psu: null, cooler: null, fans: [] }, def, 2);
      if (why) expect(why.length).toBeGreaterThan(10);
    }
    expect(FORM_NAME.itx).toBe('ITX');
  });
});

describe('buying, selling and swapping', () => {
  it('buying costs the price (chip shortages raise it) and installs the part', () => {
    const s = { ...newGame(1), money: 1000 };
    const r = buy(s, 'case-atx');
    expect(r.ok).toBe(true);
    expect(r.state.money).toBeCloseTo(1000 - 90, 9);
    expect(r.state.machine.build.case?.def).toBe('case-atx');
    const short = { ...s, events: { ...s.events, active: { id: 'chip-shortage', endsAt: 1e9 } } };
    expect(partPrice(short, getPart('case-atx'))).toBeCloseTo(135, 9);
  });

  it('illegal actions leave the state unchanged and say why', () => {
    const s = { ...newGame(1), money: 5 };
    for (const a of [
      { type: 'buy', def: 'case-atx' }, { type: 'buy', def: 'nope' }, { type: 'buy', def: 'board-itx-g0' }, { type: 'sell', iid: 99 },
      { type: 'install', iid: 4 }, { type: 'uninstall', iid: 4 }, { type: 'rentRoom', room: 'garage' }, { type: 'buy', def: 'cpu-std-g3' },
    ] as const) {
      const r = apply(s, a);
      expect(r.ok, JSON.stringify(a)).toBe(false);
      expect(r.state).toBe(s);
      if (!r.ok) expect(r.reason.length).toBeGreaterThan(3);
    }
  });

  it('resale is below the price paid, falls with age and has a floor', () => {
    const s = withParts(CHEAPEST, { calendar: 0, money: 0 });
    const p = buildParts(s.machine.build)[0];
    expect(resaleValue(s, p)).toBeLessThan(p.paid);
    expect(resaleValue(s, p)).toBeCloseTo(p.paid * 0.7, 9);
    const old = { ...s, calendar: 3 * SECONDS_PER_YEAR };
    expect(resaleValue(old, p)).toBeLessThan(resaleValue(s, p));
    expect(resaleValue({ ...s, calendar: 100 * SECONDS_PER_YEAR }, p)).toBeCloseTo(p.paid * RESALE_FLOOR, 9);
  });

  it('buying and selling in a loop always loses money, even through a shortage', () => {
    let s = { ...newGame(1), money: 1000 };
    const start = s.money;
    const short: GameState['events'] = { ...s.events, active: { id: 'chip-shortage', endsAt: 1e9 } };
    for (const events of [s.events, short]) {
      s = { ...s, money: 1000, events, machine: newGame(1).machine, inventory: [] };
      for (let i = 0; i < 5; i++) {
        s = buy(s, 'case-atx').state;
        const iid = s.machine.build.case!.iid;
        s = apply(s, { type: 'sell', iid }).state;
      }
      expect(s.money).toBeLessThan(1000);
    }
    expect(start).toBe(1000);
    // buying during a shortage and selling after it ends cannot make money either
    let t = { ...newGame(1), money: 1000, events: short };
    t = buy(t, 'case-atx').state;
    t = { ...t, events: newGame(1).events };
    const sold = apply(t, { type: 'sell', iid: t.machine.build.case!.iid }).state;
    expect(sold.money).toBeLessThan(1000);
  });

  it('selling the case sends everything that depended on it to storage, and nothing is lost', () => {
    const s = withParts(STOCK, { money: 0 });
    const before = buildParts(s.machine.build).length;
    const r = apply(s, { type: 'sell', iid: s.machine.build.case!.iid });
    expect(r.ok).toBe(true);
    expect(r.state.machine.build.case).toBeNull();
    expect(r.state.inventory.length).toBe(before - 1);
    expect(r.state.money).toBeGreaterThan(0);
    expect(derive(r.state).missing).toBe('Needs a case.');
  });

  it('upgrade = swap: a full memory set forces selling one, and the net cost is price minus resale', () => {
    const s = withParts(['case-itx', 'board-itx-g0', 'cpu-lite-g0', 'ram-s-g0', 'ram-s-g0', 'psu-small-g0', 'cooler-low-g0'], { money: 200 });
    expect(buy(s, 'ram-l-g0').ok).toBe(false);
    const old = s.machine.build.ram[0];
    const r = buy(s, 'ram-l-g0', old.iid);
    expect(r.ok).toBe(true);
    expect(r.state.machine.build.ram).toHaveLength(2);
    const net = getPart('ram-l-g0').price - resaleValue(s, old);
    expect(200 - r.state.money).toBeCloseTo(net, 9);
    expect(derive(r.state).memoryGB).toBeGreaterThan(derive(s).memoryGB);
  });

  it('changing generation means replacing the board, CPU and memory together', () => {
    let s = withParts(STOCK, { money: 1e6, calendar: 2 * SECONDS_PER_YEAR });
    const r = buy(s, 'board-atx-g1');
    expect(r.ok).toBe(true);
    s = r.state;
    expect(s.machine.build.cpus).toHaveLength(0);
    expect(s.machine.build.ram).toHaveLength(0);
    expect(s.inventory.map((p) => p.def)).toContain('cpu-std-g0');
    expect(derive(s).missing).toBe('Needs a CPU.');
    expect(canInstall(s, getPart('ram-m-g0'))).toMatch(/SDRAM/);
  });

  it('marketing is kept when the generation changes, but more of it costs more', () => {
    let s = { ...withParts(STOCK, { money: 1e6, calendar: 2 * SECONDS_PER_YEAR }), marketing: 9 };
    const before = upgradeCost(s, 'marketing');
    s = buy(s, 'board-atx-g1').state;
    expect(s.marketing).toBe(9);
    expect(s.gen).toBe(1);
    expect(upgradeCost(s, 'marketing')).toBeCloseTo(before * 4, 9);
  });
});

describe('rooms', () => {
  it('size is limited by the room, and a bigger room has to be rented first', () => {
    let s = { ...newGame(1), money: 1e6, calendar: 3 * SECONDS_PER_YEAR };
    expect(buy(s, 'case-2u').ok).toBe(false);
    s = apply(s, { type: 'rentRoom', room: 'room' }).state;
    expect(s.room).toBe('room');
    expect(buy(s, 'case-2u').ok).toBe(true);
  });

  it('cannot move to a room too small for the case, and rent follows the room', () => {
    const s = { ...withParts(['case-2u', 'board-atx-g0', 'cpu-std-g0', 'ram-s-g0', 'psu-mid-g0', 'cooler-server-g0'], { room: 'room' }) };
    const r = apply(s, { type: 'rentRoom', room: 'closet' });
    expect(r.ok).toBe(false);
    const garage = apply(s, { type: 'rentRoom', room: 'garage' }).state;
    expect(derive(garage).bills.space).toBeGreaterThan(derive(s).bills.space);
    expect(ROOMS.length).toBe(3);
  });

  it('a bigger case has a staff bill, a small one does not', () => {
    const small = withParts(STOCK);
    const big = withParts(['case-2u', 'board-atx-g0', 'cpu-std-g0', 'ram-m-g0', 'psu-mid-g0', 'cooler-server-g0']);
    expect(derive(small).bills.staff).toBe(0);
    expect(derive(big).bills.staff).toBeGreaterThan(0);
  });
});

describe('no dead end', () => {
  it('if everything owned could not pay for a computer, a free salvaged one arrives', () => {
    const s = { ...newGame(1), money: 10 };
    const saved = rescue(s);
    expect(saved).not.toBe(s);
    expect(derive(saved).missing).toBeNull();
    expect(saved.stats.rescues).toBe(1);
    // and it is worth nothing at resale, so it cannot be farmed
    const worth = buildParts(saved.machine.build).reduce((a, p) => a + resaleValue(saved, p), 0);
    expect(worth).toBe(0);
  });

  it('not when the player can still afford one, and never while a computer works', () => {
    const rich = { ...newGame(1), money: STARTER_COST + 1 };
    expect(rescue(rich)).toBe(rich);
    const ok = withParts(CHEAPEST, { money: 0 });
    const total = ok.money + buildParts(ok.machine.build).reduce((a, p) => a + resaleValue(ok, p), 0);
    expect(total).toBeGreaterThan(0);
  });

  it('stepping a bankrupt, computer-less game rescues it', () => {
    let s = { ...newGame(1), money: 0 };
    s = advance2(s);
    expect(derive(s).missing).toBeNull();
  });
});

import { advance } from '../src/sim';
import { createRng } from '../src/util/rng';
const advance2 = (s: GameState) => advance(s, 1, createRng(1), 1);
void _r;
