import { describe, expect, it } from 'vitest';
import { apply, derive, newGame, perJob, previewSheet, steadyState, type GameState } from '../src/sim';
import { getPart } from '../src/data/parts';
import { migrate } from '../src/save/save';
import { atx, HOT, STOCK, withParts } from './helpers';

const R = (n: number, id: string) => Array(n).fill(id) as string[];
const job = (id: string, over: Partial<GameState> = {}) => ({ jobs: { ...perJob(0), [id]: 1 }, marketing: 30, ...over }) as Partial<GameState>;
const computeCap = (s: GameState) => derive(s).jobs[0].computeCap;

describe('power follows the work being done', () => {
  it('an idle machine draws far less than a busy one', () => {
    const idle = derive(withParts(STOCK, { marketing: 0 }));
    const busy = derive(withParts(STOCK, HOT));
    expect(idle.load).toBeLessThan(0.3);
    expect(busy.load).toBeGreaterThan(0.9);
    expect(idle.powerDraw).toBeLessThan(busy.powerDraw * 0.7);
  });

  it('a machine that is shut down draws nothing', () => {
    const s = withParts(STOCK, HOT);
    expect(derive({ ...s, machine: { ...s.machine, status: 'shutdown' } }).powerDraw).toBe(0);
  });

  it('a busy machine runs hotter than the same machine with few customers', () => {
    const quiet = withParts(STOCK, { marketing: 0 });
    const busy = withParts(STOCK, HOT);
    expect(steadyState(busy, busy.machine, 1).temp).toBeGreaterThan(steadyState(quiet, quiet.machine, 1).temp + 5);
  });
});

describe('bandwidth is billed on traffic, not on uplink size', () => {
  it('a bigger network card does not raise the bill when the traffic is the same', () => {
    const small = withParts([...STOCK, 'nic-a-g0'], job('web', { marketing: 0 }));
    const big = withParts([...STOCK, 'nic-c-g0'], job('web', { marketing: 0 }));
    expect(derive(big).uplinkMbps).toBeGreaterThan(derive(small).uplinkMbps * 3);
    expect(derive(big).throughput).toBeCloseTo(derive(small).throughput, 9);
    expect(derive(big).bills.bandwidth).toBeCloseTo(derive(small).bills.bandwidth, 9);
  });

  it('more customers mean more traffic and a bigger bill', () => {
    const a = derive(withParts([...STOCK, 'nic-c-g0'], { marketing: 0 }));
    const b = derive(withParts([...STOCK, 'nic-c-g0'], { marketing: 8 }));
    expect(b.trafficMbps).toBeGreaterThan(a.trafficMbps);
    expect(b.bills.bandwidth).toBeGreaterThan(a.bills.bandwidth);
  });
});

describe('CPU brands: Vertex has many cores, Apex has fast ones', () => {
  const build = (cpu: string) => atx([cpu, ...R(3, 'ram-l-g0'), 'nic-c-g0', 'psu-mid-g0', 'cooler-tower-g0', ...R(2, 'fan-g0')]);
  it('work that splits across cores favours Vertex', () => {
    const v = computeCap(withParts(build('cpu-std-g0'), job('web')));
    const a = computeCap(withParts(build('cpu-a-std-g0'), job('web')));
    expect(v).toBeGreaterThan(a);
  });
  it('work that cannot be split favours Apex', () => {
    const v = computeCap(withParts(build('cpu-std-g0'), job('security')));
    const a = computeCap(withParts(build('cpu-a-std-g0'), job('security')));
    expect(a).toBeGreaterThan(v);
  });
  it('the brands are named and have fewer cores on Apex', () => {
    expect(getPart('cpu-std-g0').brand).toBe('Vertex');
    expect(getPart('cpu-a-std-g0').brand).toBe('Apex');
    expect(getPart('cpu-a-std-g0').cores!).toBeLessThan(getPart('cpu-std-g0').cores!);
    expect(getPart('cpu-a-std-g0').perCore!).toBeGreaterThan(getPart('cpu-std-g0').perCore!);
  });
});

describe('graphics cards: Prism renders, Cortex does AI', () => {
  const base = ['cpu-std-g0', ...R(4, 'ram-l-g0'), 'nic-c-g0', 'psu-mid-g1', 'cooler-tower-g0', ...R(4, 'fan-g0')];
  const mk = (gpu: string | null, jobId: string) => withParts(atx(gpu ? [...base.filter((x) => !x.endsWith('-g0') || true), gpu] : base).map((x) => x), job(jobId, { calendar: 20 * 540 }));
  it('a card speeds up rendering, more with Prism than with Cortex', () => {
    const none = computeCap(mk(null, 'rendering'));
    const prism = computeCap(mk('gpu-prism1-g1', 'rendering'));
    const cortex = computeCap(mk('gpu-cortex1-g1', 'rendering'));
    expect(prism).toBeGreaterThan(cortex);
    expect(cortex).toBeGreaterThan(none);
  });
  it('a card speeds up AI, more with Cortex than with Prism', () => {
    const prism = computeCap(mk('gpu-prism1-g1', 'ai'));
    const cortex = computeCap(mk('gpu-cortex1-g1', 'ai'));
    expect(cortex).toBeGreaterThan(prism);
  });
  it('web hosting does not use the card, and the card still draws power', () => {
    const none = mk(null, 'web');
    const gpu = mk('gpu-prism1-g1', 'web');
    expect(computeCap(gpu)).toBeCloseTo(computeCap(none), 6);
    expect(derive(gpu).powerDraw).toBeGreaterThan(derive(none).powerDraw);
  });
  it('a card takes a slot that network cards also use', () => {
    let s = withParts(atx(['cpu-std-g0', 'ram-m-g0', 'nic-a-g0', 'nic-a-g0', 'psu-mid-g0', 'cooler-tower-g0']));
    s = { ...s, money: 1e6 };
    const r = apply(s, { type: 'buy', def: 'gpu-prism1-g1' });
    expect(r.ok).toBe(true);
    const r2 = apply(r.state, { type: 'buy', def: 'nic-a-g0' });
    expect(r2.ok).toBe(false);
    expect(r2.ok ? '' : r2.reason).toMatch(/card slot/);
  });
});

describe('drives: spinning disks are slow, flash is fast', () => {
  const base = ['cpu-std-g1', ...R(4, 'ram-l-g1'), 'nic-c-g1', 'psu-mid-g1', 'cooler-tower-g1', ...R(2, 'fan-g1')];
  const mk = (drives: string[]) => withParts(['case-atx', 'board-atx-g1', ...base.slice(0, 1), ...base.slice(1), ...drives], job('storage', { calendar: 20 * 540 }));
  it('without a drive the built-in storage limits the storage job; drives lift it', () => {
    const d0 = derive(mk([]));
    expect(d0.bottleneck).toBe('disk');
    const hdd = derive(mk(['drive-s1-g1']));
    const ssd = derive(mk(['drive-q1-g1']));
    expect(hdd.diskCap).toBeGreaterThan(d0.diskCap);
    expect(ssd.diskCap).toBeGreaterThan(hdd.diskCap);
  });
  it('flash draws less power than a spinning disk', () => {
    expect(getPart('drive-q1-g1').watts!).toBeLessThan(getPart('drive-s1-g1').watts!);
  });
  it('a case has a limited number of drive bays', () => {
    let s = withParts(['case-itx', 'board-itx-g0', 'cpu-lite-g0', 'ram-s-g0', 'psu-small-g0', 'cooler-low-g0', 'drive-s1-g0'], { money: 1e6 });
    const r = apply(s, { type: 'buy', def: 'drive-s1-g0' });
    expect(r.ok).toBe(false);
    expect(r.ok ? '' : r.reason).toMatch(/drive bay/);
  });
});

describe('water cooling', () => {
  const mk = (cooler: string) => withParts(atx(['cpu-std-g0', ...R(2, 'ram-m-g0'), 'psu-mid-g0', cooler, ...R(2, 'fan-g0')]), HOT);
  it('an all-in-one loop runs the same machine cooler than a tower', () => {
    expect(steadyState(mk('cooler-glacia-aio-g0'), mk('cooler-glacia-aio-g0').machine, 1).temp).toBeLessThan(steadyState(mk('cooler-tower-g0'), mk('cooler-tower-g0').machine, 1).temp - 5);
  });
  it('the pump draws power even when the machine is idle', () => {
    const idleAir = derive({ ...mk('cooler-tower-g0'), marketing: 0 });
    const idleWater = derive({ ...mk('cooler-torrent-aio-g0'), marketing: 0 });
    expect(idleWater.powerDraw).toBeGreaterThan(idleAir.powerDraw + 4);
  });
  it('Torrent moves more heat than Glacia and its pump draws more', () => {
    expect(getPart('cooler-torrent-aio-g0').cool!).toBeGreaterThan(getPart('cooler-glacia-aio-g0').cool!);
    expect(getPart('cooler-torrent-aio-g0').watts!).toBeGreaterThan(getPart('cooler-glacia-aio-g0').watts!);
  });
  it('a water loop does not fit a small case, and a custom loop needs a server case', () => {
    const itx = withParts(['case-itx', 'board-itx-g0'], { money: 1e6 });
    expect(apply(itx, { type: 'buy', def: 'cooler-glacia-aio-g0' }).ok).toBe(false);
    const tower = withParts(['case-atx', 'board-atx-g0'], { money: 1e6 });
    expect(apply(tower, { type: 'buy', def: 'cooler-glacia-aio-g0' }).ok).toBe(true);
    const r = apply(tower, { type: 'buy', def: 'cooler-glacia-loop-g0' });
    expect(r.ok).toBe(false);
  });
});

describe('build sheets', () => {
  it('a new game has a starter sheet that boots, and a good starting build does not lose money', () => {
    const s = newGame(1);
    const pv = previewSheet(s, s.sheets[0]);
    expect(pv.ready).toBe(true);
    expect(pv.buyCost).toBeLessThanOrEqual(s.money);
    expect(pv.net).toBeGreaterThan(0);
  });

  it('planning costs nothing and does not touch the machine', () => {
    let s = newGame(1);
    s = apply(s, { type: 'sheetNew', name: 'Test', parts: ['case-atx', 'board-atx-g0'] }).state;
    const before = JSON.stringify({ m: s.money, mach: s.machine, inv: s.inventory });
    previewSheet(s, s.sheets[1]);
    s = apply(s, { type: 'sheetAdd', id: s.sheets[1].id, def: 'cpu-std-g0' }).state;
    expect(JSON.stringify({ m: s.money, mach: s.machine, inv: s.inventory })).toBe(before);
    expect(s.sheets[1].parts).toHaveLength(3);
  });

  it('a part that does not fit the sheet is refused with a reason', () => {
    let s = newGame(1);
    s = apply(s, { type: 'sheetNew', name: 'Small', parts: ['case-itx', 'board-itx-g0'] }).state;
    const id = s.sheets[1].id;
    const r = apply(s, { type: 'sheetAdd', id, def: 'cpu-std-g1' });
    expect(r.ok).toBe(false);
    const r2 = apply(s, { type: 'sheetAdd', id, def: 'board-atx-g0' });
    expect(r2.ok).toBe(false);
    expect(r2.ok ? '' : r2.reason).toMatch(/one motherboard/i);
  });

  it('building a sheet buys the parts and boots the computer, at the previewed cost', () => {
    const s = newGame(1);
    const pv = previewSheet(s, s.sheets[0]);
    const r = apply(s, { type: 'sheetBuild', id: s.sheets[0].id });
    expect(r.ok).toBe(true);
    expect(r.state.money).toBeCloseTo(s.money - pv.buyCost, 6);
    expect(derive(r.state).missing).toBeNull();
    const ss = steadyState(r.state, r.state.machine, 1);
    expect(ss.net).toBeCloseTo(pv.net, 6);
  });

  it('too little money leaves everything unchanged and says so', () => {
    const s = { ...newGame(1), money: 50 };
    const r = apply(s, { type: 'sheetBuild', id: s.sheets[0].id });
    expect(r.ok).toBe(false);
    expect(r.ok ? '' : r.reason).toMatch(/money/i);
    expect(JSON.stringify(r.state)).toBe(JSON.stringify(s));
  });

  it('parts you already own are reused, so a rebuild only pays for what is new', () => {
    let s = withParts(STOCK, { money: 5000 });
    s = apply(s, { type: 'sheetNew', name: 'More RAM', parts: [...STOCK, 'ram-m-g0'] }).state;
    const sh = s.sheets[s.sheets.length - 1];
    const pv = previewSheet(s, sh);
    expect(pv.reused).toBe(STOCK.length);
    expect(pv.buyCost).toBeCloseTo(getPart('ram-m-g0').price, 6);
    const r = apply(s, { type: 'sheetBuild', id: sh.id });
    expect(r.ok).toBe(true);
    expect(r.state.money).toBeCloseTo(s.money - pv.buyCost, 6);
    expect(r.state.machine.build.ram).toHaveLength(3);
    expect(r.state.inventory).toHaveLength(0);
  });

  it('a case that needs a bigger room cannot be built until the room is rented', () => {
    let s = { ...newGame(1), calendar: 300, money: 5000 };
    s = apply(s, { type: 'sheetNew', name: 'Server', parts: ['case-2u', 'board-server-g0', 'cpu-std-g0', 'ram-m-g0', 'psu-mid-g0', 'cooler-server-g0'] }).state;
    const sh = s.sheets[s.sheets.length - 1];
    expect(previewSheet(s, sh).roomNeeded?.id).toBe('room');
    expect(apply(s, { type: 'sheetBuild', id: sh.id }).ok).toBe(false);
    const rented = apply(s, { type: 'rentRoom', room: 'room' }).state;
    expect(apply(rented, { type: 'sheetBuild', id: sh.id }).ok).toBe(true);
  });

  it('sheets can be renamed and deleted, and the number of sheets is limited', () => {
    let s = newGame(1);
    s = apply(s, { type: 'sheetRename', id: s.sheets[0].id, name: 'Mine' }).state;
    expect(s.sheets[0].name).toBe('Mine');
    expect(apply(s, { type: 'sheetRename', id: s.sheets[0].id, name: '   ' }).ok).toBe(false);
    s = apply(s, { type: 'sheetDelete', id: s.sheets[0].id }).state;
    expect(s.sheets).toHaveLength(0);
    for (let i = 0; i < 12; i++) s = apply(s, { type: 'sheetNew', name: `S${i}` }).state;
    expect(apply(s, { type: 'sheetNew', name: 'one too many' }).ok).toBe(false);
  });
});

describe('saves from version 3', () => {
  it('get graphics and drive slots, a starter sheet and the correct request price', () => {
    const v3 = JSON.parse(JSON.stringify(newGame(1)));
    delete v3.sheets;
    delete v3.nextSheet;
    v3.version = 3;
    v3.market.billingPerReq = 0.01;
    delete v3.machine.build.gpus;
    delete v3.machine.build.drives;
    const r = migrate(v3);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.version).toBe(5);
    expect(r.state.market.billingPerReq).toBe(0.1);
    expect(r.state.machine.build.gpus).toEqual([]);
    expect(r.state.machine.build.drives).toEqual([]);
    expect(r.state.sheets).toHaveLength(1);
  });
});
