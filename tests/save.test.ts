import { describe, expect, it } from 'vitest';
import { advance, apply, derive, newGame } from '../src/sim';
import { HOT, STOCK, withParts } from './helpers';
import { catchUp } from '../src/save/offline';
import { deserialize, exportString, importString, serialize, validate } from '../src/save/save';
import { createRng } from '../src/util/rng';

function played() {
  let s = { ...withParts(STOCK, { calendar: 0, money: 500, seed: 9, rngState: 9 }) };
  s = apply(s, { type: 'buy', def: 'nic-a-g0' }).state;
  s = apply(s, { type: 'sell', iid: s.machine.build.fans[0].iid }).state;
  s = apply(s, { type: 'setClock', clock: 1.1 }).state;
  return advance(s, 300, createRng(9));
}

describe('save round trip', () => {
  it('serialize then deserialize gives an identical state', () => {
    const s = played();
    const r = deserialize(serialize(s));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.state).toEqual(s);
  });

  it('export then import gives an identical state', async () => {
    const s = played();
    const text = await exportString(s);
    expect(text.startsWith('SFI1:')).toBe(true);
    expect(text.length).toBeLessThan(serialize(s).length);
    const r = await importString(text);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.state).toEqual(s);
  });
});

describe('import rejects bad input without touching anything', () => {
  it('rejects garbage, wrong prefix, damaged text and tampered values', async () => {
    expect((await importString('hello')).ok).toBe(false);
    expect((await importString('SFI1:!!!notbase64!!!')).ok).toBe(false);
    const good = await exportString(played());
    expect((await importString(good.slice(0, good.length - 12))).ok).toBe(false);
    expect(deserialize('{not json').ok).toBe(false);
    const s = played();
    expect(validate({ ...s, money: Number.NaN } as never).ok).toBe(false);
    expect(validate({ ...s, money: -5 } as never).ok).toBe(false);
    expect(validate({ ...s, machine: { ...s.machine, build: { ...s.machine.build, case: { iid: 1, def: 'nope', paid: 1, at: 0 } } } } as never).ok).toBe(false);
    expect(validate({ ...s, room: 'nowhere' } as never).ok).toBe(false);
    expect(validate({ ...s, inventory: [{ iid: 1, def: 'case-atx', paid: -5, at: 0 }] } as never).ok).toBe(false);
    expect(validate({ ...s, machine: { ...s.machine, clock: 99 } } as never).ok).toBe(false);
    expect(validate({ ...s, events: { ...s.events, active: { id: 'nope', endsAt: 5 } } } as never).ok).toBe(false);
    expect(validate({ ...s, events: { ...s.events, pending: { id: 'outage', startsAt: 'soon' } } } as never).ok).toBe(false);
    expect(validate({ ...s, events: { ...s.events, history: [{ id: 'nope', at: 1 }] } } as never).ok).toBe(false);
    expect(deserialize(JSON.stringify({ ...s, version: 999 })).ok).toBe(false);
    expect(deserialize(JSON.stringify({ ...s, version: 0 })).ok).toBe(false);
  });
});

describe('offline catch-up', () => {
  it('credits earnings for elapsed time and stamps the save', () => {
    const s = { ...played(), lastSavedAt: 1_000_000 };
    const r = catchUp(s, 1_000_000 + 3600 * 1000);
    expect(r.summary.counted).toBe(3600);
    expect(r.summary.earned).toBeGreaterThan(0);
    expect(r.state.money).toBeGreaterThan(s.money);
    expect(r.state.lastSavedAt).toBe(1_000_000 + 3600 * 1000);
  });

  it('caps at 8 hours and says so', () => {
    const s = { ...played(), lastSavedAt: 1 };
    const r = catchUp(s, 1 + 30 * 3600 * 1000);
    expect(r.summary.capped).toBe(true);
    expect(r.summary.counted).toBe(8 * 3600);
  });

  it('matches stepping within 1%', () => {
    const s = { ...played(), lastSavedAt: 1 };
    const away = catchUp(s, 1 + 2 * 3600 * 1000);
    const stepped = advance(s, 2 * 3600, createRng(s.rngState), 0.1, { offline: true });
    expect(Math.abs(away.state.totalEarned - stepped.totalEarned) / stepped.totalEarned).toBeLessThan(0.01);
  });

  it('does nothing for a brand new game', () => {
    const r = catchUp(newGame(1), 5_000_000);
    expect(r.summary.counted).toBe(0);
    expect(derive(r.state).income).toBe(0);
  });

  it('reports shutdowns that happened while away', () => {
    let s = { ...withParts(STOCK, HOT), lastSavedAt: 1 };
    s = apply(s, { type: 'setClock', clock: 1.5 }).state;
    const r = catchUp(s, 1 + 1800 * 1000);
    expect(r.summary.shutdowns).toBeGreaterThan(0);
  });
});
