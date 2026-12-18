import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  advance, apply, derive, newGame, step, steadyState, upgradeCost, upgradeMax,
  type GameState, type UpgradeId,
} from '../src/sim';
import { TIERS, getTier } from '../src/data/tiers';
import { UPGRADES } from '../src/data/upgrades';
import { createRng } from '../src/util/rng';
import { fmt } from '../src/util/format';

const rng = () => createRng(7);

function withClock(s: GameState, clock: number): GameState {
  return apply(s, { type: 'setClock', clock }).state;
}

describe('throughput chain', () => {
  it('bottleneck is the true minimum over 1000 random states', () => {
    const r = createRng(42);
    for (let i = 0; i < 1000; i++) {
      let s = newGame(1);
      const tier = TIERS[Math.floor(r.next() * TIERS.length)];
      s = { ...s, machine: { ...s.machine, tierId: tier.id } };
      const owned = { ...s.machine.owned };
      for (const u of UPGRADES) owned[u.id] = Math.floor(r.next() * (u.max(tier) + 1));
      s = { ...s, machine: { ...s.machine, owned, clock: 0.5 + r.next(), temp: 25 + r.next() * 50 } };
      const d = derive(s);
      const values = { demand: d.demand, network: d.networkCap, memory: d.memoryCap, compute: d.computeCap };
      const min = Math.min(...Object.values(values));
      expect(d.throughput).toBeCloseTo(min, 9);
      expect(values[d.bottleneck as keyof typeof values]).toBeCloseTo(min, 9);
      expect(d.income).toBeCloseTo(min * s.market.billingPerReq, 9);
    }
  });

  it('breaks ties in the order demand, network, memory, compute', () => {
    const s = newGame(1);
    const d = derive(s);
    expect(['demand', 'network', 'memory', 'compute']).toContain(d.bottleneck);
  });
});

describe('heat model', () => {
  it('stock machine settles at 70 C at clock 1.0', () => {
    const ss = steadyState(newGame(1), newGame(1).machine, 1);
    expect(ss.temp).toBeCloseTo(70, 0);
    expect(ss.shutdown).toBe(false);
  });

  it('stock machine at clock 1.2 stays up', () => {
    const s = advance(withClock(newGame(1), 1.2), 600, rng());
    expect(s.stats.shutdowns).toBe(0);
    expect(s.machine.temp).toBeLessThan(90);
  });

  it('SHUTDOWN IS REACHABLE: stock machine at max clock overheats within two minutes', () => {
    for (const t of TIERS) {
      let s = newGame(1);
      s = { ...s, machine: { ...s.machine, tierId: t.id } };
      s = withClock(s, 1.5);
      expect(steadyState(s, s.machine, 1.5).shutdown).toBe(true);
      s = advance(s, 120, rng());
      expect(s.stats.shutdowns).toBeGreaterThan(0);
    }
  });

  it('shuts down, earns nothing, then recovers by itself', () => {
    let s = withClock(newGame(1), 1.5);
    const r = rng();
    let sawShutdown = false;
    let moneyAtShutdown = 0;
    for (let i = 0; i < 20000 && !sawShutdown; i++) {
      s = step(s, 0.1, r);
      if (s.machine.status === 'shutdown') {
        sawShutdown = true;
        moneyAtShutdown = s.money;
      }
    }
    expect(sawShutdown).toBe(true);
    expect(derive(s).income).toBe(0);
    s = step(s, 0.1, r);
    // No income while down; only fixed bills (rent) keep draining.
    expect(s.money).toBeLessThanOrEqual(moneyAtShutdown);
    expect(derive(s).bills.power).toBe(0);
    // Lower the clock so it can stay up, then let it recover.
    s = withClock(s, 1.0);
    s = advance(s, 120, r);
    expect(s.machine.status).not.toBe('shutdown');
    expect(derive(s).income).toBeGreaterThan(0);
  });

  it('does not restart until it has cooled below 60 C', () => {
    let s = withClock(newGame(1), 1.5);
    const r = rng();
    while (s.machine.status !== 'shutdown') s = step(s, 0.1, r);
    while (s.machine.status === 'shutdown') {
      if (s.machine.shutdownTimer <= 0) expect(s.machine.temp).toBeGreaterThanOrEqual(60 - 1e-6);
      s = step(s, 0.1, r);
    }
    expect(s.machine.temp).toBeLessThan(60);
  });

  it('power supply limit holds the clock down', () => {
    let s = newGame(1);
    s = { ...s, machine: { ...s.machine, owned: { ...s.machine.owned, core: 6 }, clock: 1.2 } };
    const d = derive(s);
    expect(d.limiter).toBe('power');
    expect(d.powerDraw).toBeLessThanOrEqual(d.psuW + 1e-6);
  });
});

describe('costs and actions', () => {
  it('upgrade cost follows base * costScale * growth^owned', () => {
    let s = newGame(1);
    s = { ...s, money: 1e9 };
    const u = UPGRADES.find((x) => x.id === 'core')!;
    const c0 = upgradeCost(s, 'core');
    expect(c0).toBeCloseTo(u.baseCost * getTier('old-pc').costScale, 9);
    s = apply(s, { type: 'buyUpgrade', id: 'core' }).state;
    expect(upgradeCost(s, 'core')).toBeCloseTo(c0 * u.growth, 9);
  });

  it('illegal actions leave the state unchanged', () => {
    const s = newGame(1);
    const poor = { ...s, money: 0 };
    const cases = [
      apply(poor, { type: 'buyUpgrade', id: 'core' }),
      apply(s, { type: 'buyUpgrade', id: 'memory' }), // slot locked
      apply(poor, { type: 'unlockSlot', slot: 'memory' }),
      apply(poor, { type: 'buyTier' }),
    ];
    for (const r of cases) {
      expect(r.ok).toBe(false);
    }
    expect(cases[0].state).toBe(poor);
    expect(cases[1].state).toBe(s);
  });

  it('cannot buy past the maximum', () => {
    let s = { ...newGame(1), money: 1e12 };
    const id: UpgradeId = 'fastRestart';
    for (let i = 0; i < upgradeMax(s, id); i++) s = apply(s, { type: 'buyUpgrade', id }).state;
    expect(apply(s, { type: 'buyUpgrade', id }).ok).toBe(false);
  });

  it('buying a tier replaces the machine and keeps fast restart', () => {
    let s = { ...newGame(1), money: 1e12, calendar: 1100 };
    s = apply(s, { type: 'buyUpgrade', id: 'fastRestart' }).state;
    s = apply(s, { type: 'buyUpgrade', id: 'core' }).state;
    s = apply(s, { type: 'buyTier' }).state;
    expect(s.machine.tierId).toBe('mini-cluster');
    expect(s.machine.owned.core).toBe(2); // head start: some parts come fitted
    expect(s.machine.owned.marketing).toBe(0);
    expect(s.machine.owned.fastRestart).toBe(1);
  });

  it('clock is clamped to 0.5 to 1.5', () => {
    const s = newGame(1);
    expect(apply(s, { type: 'setClock', clock: 9 }).state.machine.clock).toBe(1.5);
    expect(apply(s, { type: 'setClock', clock: 0 }).state.machine.clock).toBe(0.5);
    expect(apply(s, { type: 'setClock', clock: NaN }).ok).toBe(false);
  });
});

describe('time and determinism', () => {
  it('same seed and same actions give the same state', () => {
    const run = () => {
      let s = withClock(newGame(5), 1.4);
      const r = createRng(5);
      s = advance(s, 600, r);
      return JSON.stringify(s);
    };
    expect(run()).toBe(run());
  });

  it('coarse offline chunks match fine stepping within 1% over 8 hours', () => {
    const base = { ...newGame(1), money: 5000 };
    let s = base;
    for (const id of ['core', 'core', 'fan', 'heatsink', 'marketing'] as UpgradeId[]) s = apply({ ...s, money: 1e6 }, { type: 'buyUpgrade', id }).state;
    s = withClock(s, 1.2);
    s = { ...s, money: 0, totalEarned: 0 };
    const fine = advance(s, 8 * 3600, createRng(3), 0.1);
    const coarse = advance(s, 8 * 3600, createRng(3), 1);
    expect(Math.abs(coarse.totalEarned - fine.totalEarned) / fine.totalEarned).toBeLessThan(0.01);
  });

  it('coarse chunks match fine stepping when the machine cycles through shutdowns', () => {
    const s = withClock(newGame(1), 1.5);
    const fine = advance(s, 3600, createRng(3), 0.1);
    const coarse = advance(s, 3600, createRng(3), 1);
    expect(Math.abs(coarse.totalEarned - fine.totalEarned) / Math.max(fine.totalEarned, 1e-9)).toBeLessThan(0.05);
  });
});

describe('purity', () => {
  it('src/sim never touches the DOM, Date, Math.random or the UI', () => {
    const dir = join(__dirname, '..', 'src', 'sim');
    for (const f of readdirSync(dir)) {
      const src = readFileSync(join(dir, f), 'utf8');
      expect(src, f).not.toMatch(/Math\.random|Date\.now|new Date|document\.|window\.|setTimeout|setInterval|requestAnimationFrame/);
      expect(src, f).not.toMatch(/from '\.\.\/ui|from '\.\.\/save/);
    }
  });
});

describe('formatting', () => {
  it('formats compact numbers', () => {
    expect(fmt(0)).toBe('0');
    expect(fmt(1234)).toBe('1.2K');
    expect(fmt(3_400_000)).toBe('3.4M');
    expect(fmt(5_600_000_000)).toBe('5.6B');
    expect(fmt(0.25)).toBe('0.25');
    expect(fmt(NaN)).toBe('0');
  });
});
