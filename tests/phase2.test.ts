import { describe, expect, it } from 'vitest';
import {
  advance, apply, bestClock, bestPlan, candidates, derive, newGame, newMachine, perJob, steadyState, yearOf, tierLockReason,
  type GameState, type Machine, type UpgradeId,
} from '../src/sim';
import { JOBS, type JobId } from '../src/data/jobs';
import { EVENTS, getEvent } from '../src/data/events';
import { TIERS } from '../src/data/tiers';
import { catchUp } from '../src/save/offline';
import { migrate } from '../src/save/save';
import { createRng } from '../src/util/rng';

function machineWith(owned: Partial<Record<UpgradeId, number>>, tierId = 'old-pc'): Machine {
  const m = newMachine(tierId);
  return { ...m, owned: { ...m.owned, ...owned }, unlocked: { memory: true, uplink: true, power: true } };
}

/** A state set far enough into the game that every job is unlocked. */
function late(machine: Machine): GameState {
  return { ...newGame(1), calendar: 20 * 540, reputation: 1000, machine };
}

function bestSingleJob(s: GameState): JobId {
  let best: JobId = 'web';
  let bestV = -Infinity;
  for (const j of JOBS) {
    if (j.price === 0) continue;
    const st = { ...s, jobs: { ...perJob(0), [j.id]: 1 } };
    const v = steadyState(st, st.machine, 1).income;
    if (v > bestV) {
      bestV = v;
      best = j.id;
    }
  }
  return best;
}

describe('jobs favour different hardware', () => {
  it('CPU-starved builds prefer storage and memory-starved builds prefer rendering', () => {
    const cpuStarved = late(machineWith({ uplink: 8, memory: 14, core: 0, marketing: 8 }));
    const memoryStarved = late(machineWith({ memory: 0, uplink: 8, core: 6, psu: 8, fan: 6, heatsink: 6, marketing: 12 }));
    expect(bestSingleJob(cpuStarved)).toBe('storage');
    expect(bestSingleJob(memoryStarved)).toBe('rendering');
  });

  it('no single job is best on every machine in a spread of builds', () => {
    const builds = [
      machineWith({}),
      machineWith({ core: 6, psu: 8, fan: 6, heatsink: 6 }),
      machineWith({ uplink: 8, memory: 10, marketing: 10 }),
      machineWith({ memory: 18, core: 6, psu: 8, fan: 6, heatsink: 6, uplink: 5, marketing: 12 }),
      machineWith({ uplink: 8, memory: 14, core: 0, marketing: 8 }),
      machineWith({ memory: 0, uplink: 8, core: 6, psu: 8, fan: 6, heatsink: 6, marketing: 12 }),
    ];
    const picks = new Set(builds.map((m) => bestSingleJob(late(m))));
    expect(picks.size).toBeGreaterThanOrEqual(3);
  });

  it('the job mix splits capacity between jobs', () => {
    const s = late(machineWith({ core: 4, memory: 6, uplink: 4, psu: 4, fan: 4 }));
    const mixed = { ...s, jobs: { ...perJob(0), web: 0.5, rendering: 0.5 } };
    const d = derive(mixed);
    expect(d.jobs.map((j) => j.id).sort()).toEqual(['rendering', 'web']);
    expect(d.jobs.reduce((a, j) => a + j.share, 0)).toBeCloseTo(1, 9);
    expect(d.income).toBeCloseTo(d.jobs.reduce((a, j) => a + j.throughput * j.price, 0), 9);
  });

  it('locked jobs cannot be turned on, and an empty mix falls back to web hosting', () => {
    const s = newGame(1);
    const r = apply(s, { type: 'setJob', job: 'ai', weight: 1 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/2009/);
    const sec = apply({ ...s, calendar: 8 * 540 }, { type: 'setJob', job: 'security', weight: 1 });
    expect(sec.ok).toBe(false);
    if (!sec.ok) expect(sec.reason).toMatch(/reputation/);
    const none = { ...s, jobs: perJob(0) };
    expect(derive(none).jobs.map((j) => j.id)).toEqual(['web']);
  });

  it('volunteer research earns reputation but no cash', () => {
    let s = newGame(1);
    s = apply(s, { type: 'setJob', job: 'volunteer', weight: 1 }).state;
    s = apply(s, { type: 'setJob', job: 'web', weight: 0 }).state;
    expect(derive(s).income).toBe(0);
    const after = advance(s, 60, createRng(1));
    expect(after.reputation).toBeGreaterThan(0);
  });
});

describe('events change the best choice', () => {
  const ranking = (s: GameState) =>
    JOBS.filter((j) => j.price > 0)
      .map((j) => [j.id, steadyState({ ...s, jobs: { ...perJob(0), [j.id]: 1 } }, s.machine, 1).income] as const)
      .sort((x, y) => y[1] - x[1])
      .map(([id]) => id)
      .join('>');
  const during = (s: GameState, id: string): GameState => ({ ...s, events: { ...s.events, active: { id, endsAt: 1e9 } } });
  const netRich = () => late(machineWith({ uplink: 8, memory: 14, core: 3, psu: 3, fan: 2, marketing: 10 }));
  const mid = () => late(machineWith({ core: 4, psu: 4, fan: 4, heatsink: 3, uplink: 6, memory: 6, marketing: 8 }));
  const blackFridayBuild = () => late(machineWith({ core: 0, memory: 11, uplink: 6, psu: 8, fan: 6, heatsink: 6, marketing: 2 }));

  it('every event changes the ranking of at least two choices (jobs, clock or purchases)', () => {
    const changed: Record<string, boolean> = {
      'crypto-boom': ranking(during(netRich(), 'crypto-boom')) !== ranking(netRich()),
      'ddos-wave': ranking(during(netRich(), 'ddos-wave')) !== ranking(netRich()),
      outage: ranking(during(netRich(), 'outage')) !== ranking(netRich()),
      'gpu-generation': ranking(during(netRich(), 'gpu-generation')) !== ranking(netRich()),
      'black-friday': ranking(during(blackFridayBuild(), 'black-friday')) !== ranking(blackFridayBuild()),
      heatwave: bestClock(during(netRich(), 'heatwave'), netRich().machine) !== bestClock(netRich(), netRich().machine),
      'energy-spike': bestClock(during(mid(), 'energy-spike'), mid().machine) !== bestClock(mid(), mid().machine),
      'chip-shortage': (() => {
        const order = (s: GameState) => candidates(s, bestPlan(s)).filter((c) => Number.isFinite(c.payback)).sort((x, y) => x.payback - y.payback).map((c) => c.label).join('>');
        return order(during(mid(), 'chip-shortage')) !== order(mid());
      })(),
    };
    for (const e of EVENTS) expect(changed[e.id], e.id).toBe(true);
  });

  it('a crypto boom roughly doubles rendering income', () => {
    const base = mid();
    const rendering = (s: GameState) => steadyState({ ...s, jobs: { ...perJob(0), rendering: 1 } }, s.machine, 1).income;
    expect(rendering(during(base, 'crypto-boom'))).toBeGreaterThan(rendering(base) * 2);
  });

  it('the event list covers the plan: boom, shortage, energy, heat, attack, outage, GPU, Black Friday', () => {
    for (const id of ['crypto-boom', 'chip-shortage', 'energy-spike', 'heatwave', 'ddos-wave', 'outage', 'gpu-generation', 'black-friday']) {
      expect(EVENTS.some((e) => e.id === id)).toBe(true);
    }
  });

  it('a heatwave pushes a comfortable machine toward shutdown', () => {
    const s = { ...newGame(1), machine: { ...newGame(1).machine, clock: 1.3 } };
    const hot = { ...s, events: { ...s.events, active: { id: 'heatwave', endsAt: 1e9 } } };
    // Throttling softens the rise, but the room is clearly hotter and the machine runs hotter.
    expect(steadyState(hot, hot.machine, 1.3).temp).toBeGreaterThan(steadyState(s, s.machine, 1.3).temp + 3);
    expect(derive(hot).ambient).toBe(35);
  });

  it('energy spikes raise the power bill and chip shortages raise costs', () => {
    const s = newGame(1);
    const spike = { ...s, events: { ...s.events, active: { id: 'energy-spike', endsAt: 1e9 } } };
    expect(derive(spike).bills.power).toBeCloseTo(derive(s).bills.power * getEvent('energy-spike').powerPriceMul!, 9);
    const short = { ...s, money: 1e6, events: { ...s.events, active: { id: 'chip-shortage', endsAt: 1e9 } } };
    const normal = { ...s, money: 1e6 };
    const a = apply(normal, { type: 'buyUpgrade', id: 'core' }).state;
    const b = apply(short, { type: 'buyUpgrade', id: 'core' }).state;
    expect(1e6 - b.money).toBeCloseTo((1e6 - a.money) * 1.5, 9);
    // Chip shortages hit hardware only: marketing costs the same.
    const m1 = apply(normal, { type: 'buyUpgrade', id: 'marketing' }).state;
    const m2 = apply(short, { type: 'buyUpgrade', id: 'marketing' }).state;
    expect(1e6 - m2.money).toBeCloseTo(1e6 - m1.money, 9);
  });

  it('events start, end and leave a gap, deterministically for a seed', () => {
    const run = (seed: number) => {
      let s = newGame(seed);
      const rng = createRng(seed);
      const seen = new Set<string>();
      for (let t = 0; t < 3600; t++) {
        s = advance(s, 1, rng, 1);
        if (s.events.active) seen.add(s.events.active.id);
      }
      return { json: JSON.stringify(s), seen };
    };
    const a = run(3);
    expect(run(3).json).toBe(a.json);
    expect(a.seen.size).toBeGreaterThanOrEqual(3);
  });

  it('never has two events at once, and warns before major ones', () => {
    let s = newGame(5);
    const rng = createRng(5);
    let sawPending = false;
    for (let t = 0; t < 7200; t++) {
      s = advance(s, 1, rng, 1);
      if (s.events.pending) {
        sawPending = true;
        expect(s.events.active).toBeNull();
      }
    }
    expect(sawPending).toBe(true);
  });
});

describe('calendar and eras', () => {
  it('runs about 9 minutes per game year while online', () => {
    const s = advance(newGame(1), 540, createRng(1), 1);
    expect(yearOf(s)).toBeCloseTo(2001, 3);
  });

  it('stands still during offline catch-up, but money still flows', () => {
    const s = { ...newGame(1), lastSavedAt: 1 };
    const r = catchUp(s, 1 + 3 * 3600 * 1000);
    expect(r.state.calendar).toBe(0);
    expect(r.state.events).toEqual(s.events);
    expect(r.state.market.priceMul).toEqual(s.market.priceMul);
    expect(r.state.money).toBeGreaterThan(s.money);
  });

  it('an event that was active when the player left does not run for the whole absence', () => {
    const base = { ...newGame(1), lastSavedAt: 1, calendar: 20 * 540, reputation: 1000, machine: machineWith({}) };
    const withOutage = { ...base, events: { ...base.events, active: { id: 'outage', endsAt: base.calendar + 1e6 } } };
    const t = 1 + 3 * 3600 * 1000;
    const a = catchUp(base, t).state.money;
    const b = catchUp(withOutage, t).state.money;
    expect(Math.abs(b - a) / a).toBeLessThan(0.01);
    // The stored event stays, so it resumes when the player is back online.
    expect(catchUp(withOutage, t).state.events.active?.id).toBe('outage');
  });

  it('rendering demand does not depend on the calendar phase offline', () => {
    const mk = (cal: number) => ({ ...newGame(1), money: 1e5, lastSavedAt: 1, calendar: cal, reputation: 1000, jobs: { ...perJob(0), rendering: 1 }, machine: machineWith({ uplink: 8, memory: 14, core: 6, psu: 8, fan: 6, heatsink: 6 }) });
    const t = 1 + 2 * 3600 * 1000;
    const a = catchUp(mk(20 * 540), t).state.money;
    const b = catchUp(mk(20 * 540 + 22.5), t).state.money;
    // The two phases differ by hundreds of dollars over two hours if the spike leaks into offline time.
    expect(Math.abs(b - a)).toBeLessThan(1);
  });

  it('hardware is gated by era', () => {
    const s = { ...newGame(1), money: 1e12 };
    const next = TIERS[1];
    expect(tierLockReason(s, next)).toMatch(/2001/);
    expect(apply(s, { type: 'buyTier' }).ok).toBe(false);
    expect(apply({ ...s, calendar: 3 * 540 }, { type: 'buyTier' }).ok).toBe(true);
  });
});

describe('market and bills', () => {
  it('prices drift but stay within bounds over a long run', () => {
    let s = newGame(2);
    const rng = createRng(2);
    let lo = Infinity;
    let hi = -Infinity;
    for (let t = 0; t < 20000; t += 10) {
      s = advance(s, 10, rng, 10);
      for (const j of JOBS) {
        lo = Math.min(lo, s.market.priceMul[j.id]);
        hi = Math.max(hi, s.market.priceMul[j.id]);
      }
      expect(s.market.powerPrice).toBeGreaterThanOrEqual(0.08);
      expect(s.market.powerPrice).toBeLessThanOrEqual(0.15);
    }
    expect(lo).toBeGreaterThanOrEqual(0.6);
    expect(hi).toBeLessThanOrEqual(1.6);
    expect(hi - lo).toBeGreaterThan(0.05);
  });

  it('net income is gross income minus bills, and shows a loss when bills exceed income', () => {
    const s = newGame(1);
    const d = derive(s);
    expect(d.net).toBeCloseTo(d.income - d.bills.total, 12);
    expect(d.bills.total).toBeCloseTo(d.bills.power + d.bills.space + d.bills.bandwidth + d.bills.staff, 12);
    const losing = derive({ ...s, jobs: { ...perJob(0), volunteer: 1 } });
    expect(losing.income).toBe(0);
    expect(losing.net).toBeLessThan(0);
  });

  it('money never goes below zero', () => {
    const s = { ...newGame(1), money: 0, jobs: { ...perJob(0), volunteer: 1 } };
    expect(advance(s, 120, createRng(1), 1).money).toBe(0);
  });

  it('power bills stay under 40% of income at stock settings in every tier', () => {
    for (const t of TIERS) {
      const s = { ...newGame(1), calendar: 20 * 540 };
      const m = { ...s.machine, tierId: t.id };
      const ss = steadyState(s, m, 1);
      expect(ss.bills.power / ss.income, t.id).toBeLessThan(0.4);
    }
  });
});

describe('save migration v1 to v2', () => {
  it('loads a version 1 save and fills in the new fields', () => {
    const v1 = {
      version: 1, seed: 4, rngState: 99, money: 123, totalEarned: 456, gameTime: 789,
      machine: { ...newGame(4).machine, owned: { core: 2, memory: 0, uplink: 1, psu: 0, heatsink: 0, fan: 1, marketing: 3, fastRestart: 0 } },
      market: { billingPerReq: 0.01 },
      stats: { shutdowns: 1, purchases: 9, tierUps: 0 },
      lastSavedAt: 1700000000000,
    };
    const r = migrate(v1);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.version).toBe(2);
    expect(r.state.money).toBe(123);
    expect(r.state.machine.owned.core).toBe(2);
    expect(r.state.calendar).toBe(0);
    expect(r.state.jobs.web).toBe(1);
    expect(r.state.events.history).toEqual([]);
    expect(derive(r.state).income).toBeGreaterThan(0);
  });
});

describe('the limit shown matches what the boxes show', () => {
  it('in a job mix, the fullest stage is the one named, even when another job has a bigger gap', () => {
    // Uplink serves the fewest requests (97) and is the fullest stage. The old "stage whose removal helps most"
    // rule named compute here, so the uplink limit did not show.
    const m = machineWith({ uplink: 5, memory: 10, core: 0, marketing: 9, psu: 8, fan: 6, heatsink: 6 });
    const s = { ...late(m), jobs: { ...perJob(0), web: 0.6, storage: 0.4 } };
    const d = derive(s);
    expect(d.limiter).toBe('none');
    expect(d.bottleneck).toBe('network');
    const top = Math.max(...Object.values(d.utilisation));
    expect(d.utilisation.network).toBeCloseTo(top, 9);
    expect(d.networkCap).toBeLessThan(d.computeCap);
  });

  it('with one job the bottleneck is its smallest capacity', () => {
    for (const owned of [{ uplink: 0 }, { memory: 0, uplink: 8, core: 6 }, { core: 0, uplink: 8, memory: 14, marketing: 0 }]) {
      const d = derive({ ...late(machineWith({ psu: 8, fan: 6, heatsink: 6, ...owned })), jobs: { ...perJob(0), web: 1 } });
      const caps = { demand: d.demand, network: d.networkCap, memory: d.memoryCap, compute: d.computeCap };
      const smallest = (Object.keys(caps) as (keyof typeof caps)[]).reduce((a, b) => (caps[b] < caps[a] - 1e-9 ? b : a));
      expect(d.bottleneck).toBe(smallest);
    }
  });
});
