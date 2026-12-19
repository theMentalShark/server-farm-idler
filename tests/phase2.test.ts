import { describe, expect, it } from 'vitest';
import {
  advance, apply, bestClock, bestPlan, candidates, derive, newGame, perJob, steadyState, yearOf, partLockReason, rescue as _unused,
  type GameState,
} from '../src/sim';
import { JOBS } from '../src/data/jobs';
import { EVENTS, getEvent } from '../src/data/events';
import { getPart, GEN_YEARS } from '../src/data/parts';
import { catchUp } from '../src/save/offline';
import { migrate } from '../src/save/save';
import { createRng } from '../src/util/rng';
import { atx, bestSingleJob, during, ranking, STOCK, withParts } from './helpers';

void _unused;
const R = (n: number, id: string) => Array(n).fill(id) as string[];
const BUILDS = {
  cpuStarved: atx(['cpu-lite-g0', ...R(4, 'ram-l-g0'), ...R(2, 'nic-c-g0'), ...R(2, 'drive-s2-g0'), 'psu-mid-g0', 'cooler-tower-g0']),
  memStarved: atx(['cpu-std-g0', 'ram-s-g0', ...R(3, 'nic-c-g0'), 'psu-mid-g0', 'cooler-tower-g0']),
  netStarved: atx(['cpu-std-g0', ...R(4, 'ram-l-g0'), 'psu-mid-g0', 'cooler-tower-g0']),
  balanced: atx(['cpu-std-g0', ...R(3, 'ram-l-g0'), 'nic-b-g0', 'nic-b-g0', 'psu-mid-g0', 'cooler-tower-g0', ...R(4, 'fan-g0')]),
  stock: STOCK,
};
const grown = (ids: string[], marketing = 14): GameState => ({ ...withParts(ids), marketing });

describe('jobs favour different hardware', () => {
  it('CPU-starved builds prefer storage, memory-starved builds prefer rendering, network-starved builds prefer AI', () => {
    expect(bestSingleJob(grown(BUILDS.cpuStarved))).toBe('storage');
    expect(bestSingleJob(grown(BUILDS.memStarved))).toBe('rendering');
    expect(bestSingleJob(grown(BUILDS.netStarved))).toBe('ai');
  });

  it('no single job is best on every build', () => {
    const picks = new Set(Object.values(BUILDS).map((ids) => bestSingleJob(grown(ids))));
    expect(picks.size).toBeGreaterThanOrEqual(3);
  });

  it('the job mix splits capacity between jobs', () => {
    const s = { ...grown(BUILDS.balanced), jobs: { ...perJob(0), web: 0.5, storage: 0.5 } };
    const d = derive(s);
    expect(d.jobs.map((j) => j.share)).toEqual([0.5, 0.5].map((x) => expect.closeTo(x, 9)));
  });

  it('locked jobs cannot be turned on, and an empty mix falls back to web hosting', () => {
    const s = { ...withParts(STOCK, { calendar: 0, reputation: 0 }) };
    const r = apply(s, { type: 'setJob', job: 'ai', weight: 1 });
    expect(r.ok).toBe(false);
    const none = { ...s, jobs: perJob(0) };
    expect(derive(none).jobs.map((j) => j.id)).toEqual(['web']);
  });

  it('volunteer research earns reputation but no cash', () => {
    const s = { ...withParts(STOCK, { calendar: 0 }), jobs: { ...perJob(0), volunteer: 1 }, money: 0 };
    const d = derive(s);
    expect(d.income).toBe(0);
    expect(d.repRate).toBeGreaterThan(0);
    expect(advance(s, 100, createRng(1), 1).reputation).toBeGreaterThan(0);
  });
});

describe('events change the best choice', () => {
  const balanced = () => grown(BUILDS.balanced);

  it('every event changes the ranking of at least two choices (jobs, clock or purchases)', () => {
    const order = (s: GameState) => candidates(s, bestPlan(s), 5).filter((c) => Number.isFinite(c.payback)).sort((x, y) => x.payback - y.payback).slice(0, 4).map((c) => c.label).join('>');
    // Web hosting is limited by customers here (47 req/s), so a rush of web visitors lifts it above storage.
    const web = grown(atx(['cpu-lite-g0', ...R(2, 'ram-m-g0'), 'nic-b-g0', ...R(2, 'drive-s2-g0'), 'psu-mid-g0', 'cooler-tower-g0', ...R(4, 'fan-g0')]), 2);
    const small = grown(atx(['cpu-std-g0', ...R(2, 'ram-m-g0'), 'nic-b-g0', 'psu-mid-g0', 'cooler-tower-g0', ...R(2, 'fan-g0')]));
    const changed: Record<string, boolean> = {
      'crypto-boom': ranking(during(balanced(), 'crypto-boom')) !== ranking(balanced()),
      'ddos-wave': ranking(during(balanced(), 'ddos-wave')) !== ranking(balanced()),
      outage: ranking(during(balanced(), 'outage')) !== ranking(balanced()),
      'gpu-generation': ranking(during(balanced(), 'gpu-generation')) !== ranking(balanced()),
      'black-friday': ranking(during(web, 'black-friday')) !== ranking(web),
      heatwave: bestClock(during(balanced(), 'heatwave'), balanced().machine) !== bestClock(balanced(), balanced().machine),
      // A small build earns little per watt, so dearer electricity makes a slower clock the better choice.
      'energy-spike': bestClock(during(small, 'energy-spike'), small.machine) !== bestClock(small, small.machine),
      // Hardware gets 50% dearer and marketing does not, so marketing moves up the list.
      'chip-shortage': order(during(grown(STOCK, 0), 'chip-shortage')) !== order(grown(STOCK, 0)),
    };
    for (const e of EVENTS) expect(changed[e.id], e.id).toBe(true);
  });

  it('a crypto boom roughly doubles rendering income', () => {
    const base = balanced();
    const rendering = (s: GameState) => steadyState({ ...s, jobs: { ...perJob(0), rendering: 1 } }, s.machine, 1).income;
    expect(rendering(during(base, 'crypto-boom'))).toBeGreaterThan(rendering(base) * 2);
  });

  it('the event list covers the plan: boom, shortage, energy, heat, attack, outage, GPU, Black Friday', () => {
    for (const id of ['crypto-boom', 'chip-shortage', 'energy-spike', 'heatwave', 'ddos-wave', 'outage', 'gpu-generation', 'black-friday']) {
      expect(EVENTS.some((e) => e.id === id)).toBe(true);
    }
  });

  it('a heatwave pushes a comfortable machine toward shutdown', () => {
    const s = withParts(STOCK, { calendar: 0 });
    const hot = during(s, 'heatwave');
    expect(steadyState(hot, hot.machine, 1).temp).toBeGreaterThan(steadyState(s, s.machine, 1).temp + 3);
    expect(derive(hot).ambient).toBe(35);
  });

  it('energy spikes raise the power bill', () => {
    const s = withParts(STOCK, { calendar: 0 });
    expect(derive(during(s, 'energy-spike')).bills.power).toBeCloseTo(derive(s).bills.power * getEvent('energy-spike').powerPriceMul!, 9);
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
    expect(yearOf(advance(newGame(1), 540, createRng(1), 1))).toBeCloseTo(2001, 3);
  });

  it('stands still during offline catch-up, but money still flows', () => {
    const s = { ...withParts(STOCK, { calendar: 0 }), lastSavedAt: 1 };
    const r = catchUp(s, 1 + 3 * 3600 * 1000);
    expect(r.state.calendar).toBe(0);
    expect(r.state.events).toEqual(s.events);
    expect(r.state.market.priceMul).toEqual(s.market.priceMul);
    expect(r.state.money).toBeGreaterThan(s.money);
  });

  it('with no computer, being away earns nothing and costs nothing', () => {
    const s = { ...newGame(1), lastSavedAt: 1 };
    const r = catchUp(s, 1 + 3 * 3600 * 1000);
    expect(r.state.money).toBe(s.money);
    expect(r.summary.earned).toBe(0);
  });

  it('an event that was active when the player left does not run for the whole absence', () => {
    const base = { ...withParts(STOCK), lastSavedAt: 1 };
    const withOutage = { ...base, events: { ...base.events, active: { id: 'outage', endsAt: base.calendar + 1e6 } } };
    const t = 1 + 3 * 3600 * 1000;
    const a = catchUp(base, t).state.money;
    const b = catchUp(withOutage, t).state.money;
    expect(Math.abs(b - a) / a).toBeLessThan(0.01);
    expect(catchUp(withOutage, t).state.events.active?.id).toBe('outage');
  });

  it('rendering demand does not depend on the calendar phase offline', () => {
    const mk = (cal: number) => ({ ...withParts(BUILDS.balanced, { calendar: cal, money: 1e5 }), lastSavedAt: 1, jobs: { ...perJob(0), rendering: 1 } });
    const t = 1 + 2 * 3600 * 1000;
    const a = catchUp(mk(20 * 540), t).state.money;
    const b = catchUp(mk(20 * 540 + 22.5), t).state.money;
    expect(Math.abs(b - a)).toBeLessThan(1);
  });

  it('parts are gated by era', () => {
    const s = withParts(STOCK, { calendar: 0 });
    expect(partLockReason(s, getPart('cpu-std-g1'))).toMatch(/2001/);
    expect(apply({ ...s, money: 1e6 }, { type: 'buy', def: 'cpu-std-g1' }).ok).toBe(false);
    expect(partLockReason({ ...s, calendar: 541 }, getPart('cpu-std-g1'))).toBeNull();
    expect(GEN_YEARS[0]).toBe(2000);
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
    const s = withParts(STOCK);
    const d = derive(s);
    expect(d.net).toBeCloseTo(d.income - d.bills.total, 12);
    expect(d.bills.total).toBeCloseTo(d.bills.power + d.bills.space + d.bills.bandwidth + d.bills.staff, 12);
    const losing = derive({ ...s, jobs: { ...perJob(0), volunteer: 1 } });
    expect(losing.income).toBe(0);
    expect(losing.net).toBeLessThan(0);
  });

  it('money never goes below zero', () => {
    const s = { ...withParts(STOCK, { money: 0 }), jobs: { ...perJob(0), volunteer: 1 } };
    expect(advance(s, 120, createRng(1), 1).money).toBe(0);
  });

  it('power bills stay under 40% of income for a developed build in every generation', () => {
    for (let g = 0; g < 5; g++) {
      const ids = ['case-atx', `board-atx-g${g}`, `cpu-std-g${g}`, ...R(3, `ram-l-g${g}`), `nic-b-g${g}`, `nic-b-g${g}`, `psu-mid-g${g}`, `cooler-tower-g${g}`, ...R(4, `fan-g${g}`)];
      const s = { ...withParts(ids, { calendar: (GEN_YEARS[g] - 2000) * 540 + 1 }), marketing: 12, jobs: { ...perJob(0), web: 1 } };
      const ss = steadyState(s, s.machine, 1);
      expect(ss.bills.power / ss.income, `generation ${g + 1}`).toBeLessThan(0.4);
    }
  });
});

describe('saves from before the parts system', () => {
  it('loads a version 1 save through every migration and starts with no computer', () => {
    const v1 = {
      version: 1, seed: 4, rngState: 99, money: 123, totalEarned: 456, gameTime: 789,
      machine: { tierId: 'old-pc', owned: { core: 2, memory: 0, uplink: 1, psu: 0, heatsink: 0, fan: 1, marketing: 3, fastRestart: 0 }, unlocked: { memory: false, uplink: false, power: false }, clock: 1.2, temp: 40, status: 'running', shutdownTimer: 0 },
      market: { billingPerReq: 0.01 },
      stats: { shutdowns: 1, purchases: 9, tierUps: 0 },
      lastSavedAt: 1700000000000,
    };
    const r = migrate(v1);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.version).toBe(4);
    expect(r.state.money).toBe(900);
    expect(r.state.machine.clock).toBe(1.2);
    expect(derive(r.state).missing).toBe('Needs a case.');
    expect(r.state.stats.purchases).toBe(9);
  });

  it('sells a bigger old machine into cash at 60% of its tier price', () => {
    const v2 = { ...JSON.parse(JSON.stringify(newGame(1))), version: 2, money: 1000, machine: { tierId: 'rack-1u', owned: { core: 1, memory: 1, uplink: 1, psu: 0, heatsink: 0, fan: 0, marketing: 0, fastRestart: 2 }, unlocked: { memory: true, uplink: true, power: false }, clock: 1, temp: 30, status: 'running', shutdownTimer: 0 }, stats: { shutdowns: 0, purchases: 5, tierUps: 2 } };
    const r = migrate(v2);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.money).toBeCloseTo(1000 + 1800 * 0.6, 6);
    expect(r.state.restart).toBe(2);
  });
});

describe('the limit shown matches what the boxes show', () => {
  it('the named stage is the fullest one, and with one job it is the smallest capacity', () => {
    for (const ids of Object.values(BUILDS)) {
      const s = { ...grown(ids), jobs: { ...perJob(0), web: 1 } };
      const d = derive(s);
      const caps = { demand: d.demand, network: d.networkCap, memory: d.memoryCap, compute: d.computeCap };
      const smallest = (Object.keys(caps) as (keyof typeof caps)[]).reduce((a, b) => (caps[b] < caps[a] - 1e-9 ? b : a));
      expect(d.bottleneck).toBe(smallest);
    }
  });

  it('in a job mix, the named stage matches the fullest stage shown in the boxes', () => {
    for (const ids of Object.values(BUILDS)) {
      const d = derive({ ...grown(ids), jobs: { ...perJob(0), web: 0.6, storage: 0.4 } });
      if (d.limiter !== 'none') continue;
      const top = Math.max(...Object.values(d.utilisation));
      expect(d.utilisation[d.bottleneck as 'network']).toBeCloseTo(top, 9);
    }
  });
});
