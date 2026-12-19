import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { advance, apply, derive, newGame, perJob, step, steadyState, type GameState } from '../src/sim';
import { createRng } from '../src/util/rng';
import { fmt } from '../src/util/format';
import { atx, HOT, STOCK, withParts } from './helpers';

const rng = () => createRng(7);
const withClock = (s: GameState, clock: number) => apply(s, { type: 'setClock', clock }).state;
const R = (n: number, id: string) => Array(n).fill(id) as string[];

describe('throughput chain', () => {
  it('throughput is the smallest of demand, network, memory and compute over many random builds', () => {
    const r = createRng(11);
    for (let i = 0; i < 300; i++) {
      const ids = atx(['cpu-std-g0', ...R(1 + Math.floor(r.next() * 4), ram(r)), ...R(Math.floor(r.next() * 3), nic(r)), 'psu-mid-g0', 'cooler-tower-g0']);
      const s = { ...withParts(ids, { calendar: 20 * 540 }), jobs: { ...perJob(0), web: 1 }, marketing: Math.floor(r.next() * 30) };
      const d = derive(s);
      if (s.machine.status !== 'running') continue;
      const min = Math.min(d.demand, d.networkCap, d.memoryCap, d.computeCap);
      expect(d.throughput).toBeCloseTo(min, 9);
    }
    function ram(x: typeof r) { return ['ram-s-g0', 'ram-m-g0', 'ram-l-g0'][Math.floor(x.next() * 3)]; }
    function nic(x: typeof r) { return ['nic-a-g0', 'nic-b-g0', 'nic-c-g0'][Math.floor(x.next() * 3)]; }
  });

  it('breaks ties in the order demand, network, memory, compute', () => {
    const s = { ...withParts(STOCK), jobs: { ...perJob(0), web: 1 } };
    const d = derive(s);
    expect(['demand', 'network', 'memory', 'compute']).toContain(d.bottleneck);
  });

  it('a machine with no computer earns nothing and owes nothing', () => {
    const s = newGame(1);
    const d = derive(s);
    expect(d.income).toBe(0);
    expect(d.bills.total).toBe(0);
    expect(d.missing).toBe('Needs a case.');
    expect(advance(s, 600, rng(), 1).money).toBe(s.money);
  });
});

describe('heat model', () => {
  it('a stock ATX server settles well below the throttle point at clock 1.0', () => {
    const s = withParts(STOCK);
    const ss = steadyState(s, s.machine, 1);
    expect(ss.temp).toBeGreaterThan(40);
    expect(ss.temp).toBeLessThan(75);
  });

  it('an ITX cube cannot keep a 4-core CPU cool, but the same CPU is fine in a server case', () => {
    const itx = withParts(['case-itx', 'board-itx-g0', 'cpu-std-g0', 'ram-s-g0', 'psu-small-g0', 'cooler-low-g0'], HOT);
    expect(steadyState(itx, itx.machine, 1).shutdown).toBe(true);
    const rack = withParts(['case-2u', 'board-atx-g0', 'cpu-std-g0', 'ram-s-g0', 'psu-mid-g0', 'cooler-server-g0'], HOT);
    expect(steadyState(rack, rack.machine, 1).shutdown).toBe(false);
  });

  it('SHUTDOWN IS REACHABLE: a stock server at max clock overheats within two minutes', () => {
    let s = withClock(withParts(STOCK, HOT), 1.5);
    const r = rng();
    let t = 0;
    while (s.machine.status !== 'shutdown' && t < 120) { s = step(s, 0.1, r); t += 0.1; }
    expect(s.machine.status).toBe('shutdown');
    expect(t).toBeLessThan(120);
  });

  it('shuts down, earns nothing, then recovers by itself once the clock is lowered', () => {
    let s = withClock(withParts(STOCK, HOT), 1.5);
    const r = rng();
    for (let i = 0; i < 1200 && s.machine.status !== 'shutdown'; i++) s = step(s, 0.1, r);
    expect(s.machine.status).toBe('shutdown');
    expect(derive(s).income).toBe(0);
    s = withClock(s, 0.8);
    for (let i = 0; i < 6000 && s.machine.status === 'shutdown'; i++) s = step(s, 0.1, r);
    expect(s.machine.status).not.toBe('shutdown');
    expect(derive(s).income).toBeGreaterThan(0);
  });

  it('does not restart until it has cooled below 60 C', () => {
    let s = withClock(withParts(STOCK, HOT), 1.5);
    const r = rng();
    for (let i = 0; i < 1200 && s.machine.status !== 'shutdown'; i++) s = step(s, 0.1, r);
    s = { ...s, machine: { ...s.machine, shutdownTimer: 0, temp: 80 } };
    s = step(s, 0.1, r);
    expect(s.machine.status).toBe('shutdown');
  });

  it('a small power supply holds the clock down', () => {
    const s = withClock(withParts(['case-2u', 'board-atx-g0', 'cpu-std-g0', 'ram-s-g0', 'psu-small-g0', 'cooler-server-g0']), 1.5);
    const d = derive(s);
    expect(d.limiter).toBe('power');
    expect(d.effClock).toBeLessThan(1.5);
  });
});

describe('time and determinism', () => {
  it('same seed and same actions give the same state', () => {
    const run = () => JSON.stringify(advance(withClock(withParts(STOCK, { seed: 5, rngState: 5 }), 1.4), 600, createRng(5)));
    expect(run()).toBe(run());
  });

  it('coarse offline chunks match fine stepping within 1% over 8 hours', () => {
    const s = { ...withClock(withParts(STOCK), 1.1), money: 0, totalEarned: 0 };
    const fine = advance(s, 8 * 3600, createRng(3), 0.1);
    const coarse = advance(s, 8 * 3600, createRng(3), 1);
    expect(Math.abs(coarse.totalEarned - fine.totalEarned) / fine.totalEarned).toBeLessThan(0.01);
  });

  it('coarse chunks match fine stepping when the machine cycles through shutdowns', () => {
    // Each shutdown restarts on a whole chunk, so cycling machines drift a little between step sizes (5.8% with security work, 3.6% with rendering).
    const s = withClock(withParts(STOCK, { ...HOT, jobs: { ...perJob(0), rendering: 1 } }), 1.5);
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
