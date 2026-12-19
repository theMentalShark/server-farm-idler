import { CLOCK_MAX, CLOCK_MIN } from '../data/constants';
import { JOBS, getJob, type JobId } from '../data/jobs';
import { PARTS, getPart, type PartDef, type PartKind, FORM_RANK } from '../data/parts';
import { ROOMS } from '../data/rooms';
import { apply, canInstall, isMaxed, partPrice, roomCapacity, upgradeCost } from './apply';
import { buildParts, resaleValue } from './build';
import { steadyState } from './derive';
import { jobUnlocked, yearOf } from './effects';
import { perJob } from './state';
import type { Action, GameState, Machine } from './types';

const SOFT_P = 6;

/**
 * Settled net income using a soft minimum (p-norm) of each job's stage capacities.
 * Unlike a hard minimum it rewards raising a stage that is tied for the bottleneck,
 * so the greedy buyer never stalls on ties.
 */
const SAFE_TEMP = 82;
export function softNet(s: GameState, m: Machine, clock: number): { value: number; shutdown: boolean; temp: number } {
  const ss = steadyState(s, m, clock);
  let gross = 0;
  for (const j of ss.jobCaps) {
    gross += j.price * Math.pow(j.caps.reduce((a, x) => a + Math.pow(x, -SOFT_P), 0), -1 / SOFT_P);
  }
  // A machine that runs hotter than the safe limit at this clock is not a working machine: it throttles and a heatwave shuts it down.
  const unsafe = ss.shutdown || ss.temp > SAFE_TEMP;
  return { value: unsafe ? -ss.bills.total : gross - ss.bills.total, shutdown: ss.shutdown, temp: ss.temp };
}

/** Best clock for the given machine: highest soft net income that stays below `safeTemp`. */
export function bestClock(s: GameState, m: Machine, safeTemp = 82, stepC = 0.05): number {
  let best = CLOCK_MIN;
  let bestV = -Infinity;
  for (let c = CLOCK_MIN; c <= CLOCK_MAX + 1e-9; c += stepC) {
    const r = softNet(s, m, c);
    if (r.shutdown || r.temp > safeTemp) continue;
    if (r.value > bestV + 1e-12) {
      bestV = r.value;
      best = c;
    }
  }
  return Math.round(best * 100) / 100;
}

export interface Plan {
  weights: Record<JobId, number>;
  clock: number;
  value: number;
}

function withJobs(s: GameState, weights: Record<JobId, number>, m: Machine): GameState {
  return { ...s, jobs: weights, machine: m };
}

/** Pick a job mix (a single job, or the best two blended) and a clock for it. */
export function bestPlan(s: GameState, m: Machine = s.machine): Plan {
  const unlocked = JOBS.filter((j) => jobUnlocked(s, j) && getJob(j.id).price > 0);
  const single = (id: JobId) => ({ ...perJob(0), [id]: 1 });
  const probe = (w: Record<JobId, number>) => softNet(withJobs(s, w, { ...m, clock: 1 }), { ...m, clock: 1 }, 1).value;
  const scored = unlocked.map((j) => ({ id: j.id, v: probe(single(j.id)) })).sort((a, b) => b.v - a.v);
  let weights = single(scored[0]?.id ?? 'web');
  // A mix of two jobs that lean on different stages uses more of the machine than either alone.
  let bestV = scored[0]?.v ?? 0;
  const top = scored.slice(0, 4);
  for (let i = 0; i < top.length; i++) {
    for (let k = i + 1; k < top.length; k++) {
      for (const f of [0.3, 0.4, 0.5, 0.6, 0.7]) {
        const mix = { ...perJob(0), [top[i].id]: f, [top[k].id]: 1 - f };
        const v = probe(mix);
        if (v > bestV * 1.02) {
          bestV = v;
          weights = mix;
        }
      }
    }
  }
  // Volunteer work earns the reputation that security work needs.
  const sec = getJob('security');
  if (yearOf(s) >= sec.unlockYear && s.reputation < sec.unlockRep) {
    const scale = 0.85;
    weights = Object.fromEntries(Object.entries(weights).map(([k, v]) => [k, v * scale])) as Record<JobId, number>;
    weights.volunteer = 0.15;
  }
  const st = withJobs(s, weights, m);
  const clock = bestClock(st, m);
  return { weights, clock, value: softNet(st, m, clock).value };
}

/** Value used to compare purchases. */
export function potentialIncome(s: GameState, m: Machine = s.machine): number {
  if (!bootable(m)) return 0;
  return bestPlan(s, m).value;
}

const bootable = (m: Machine) => m.build.case !== null && m.build.board !== null && m.build.cpus.length > 0 && m.build.ram.length > 0 && m.build.psu !== null && m.build.cooler !== null;

/** Value of a state under fixed job weights, at the best clock (coarse, for speed). */
function valueOf(s: GameState, weights: Record<JobId, number>): number {
  if (!bootable(s.machine)) return 0;
  const st = withJobs(s, weights, s.machine);
  const c = bestClock(st, st.machine, 82, 0.1);
  return softNet(st, { ...st.machine, clock: c }, c).value;
}

export interface Choice {
  actions: Action[];
  label: string;
  /** Cash needed in total: what is bought minus what is sold. */
  cost: number;
  delta: number;
  payback: number;
}

/** Runs actions on a copy of the state with unlimited cash. Null if any is illegal. */
function simulate(s: GameState, actions: Action[]): GameState | null {
  let st: GameState = { ...s, money: 1e15 };
  for (const a of actions) {
    const r = apply(st, a);
    if (!r.ok) return null;
    st = r.state;
  }
  return st;
}

function netCost(s: GameState, actions: Action[]): number {
  let cost = 0;
  const sold = new Set<number>();
  for (const a of actions) {
    if (a.type === 'buy') {
      cost += partPrice(s, getPart(a.def));
      if (a.replace !== undefined && !sold.has(a.replace)) {
        const f = ownedMap(s).get(a.replace);
        if (f) cost -= resaleValue(s, f);
        sold.add(a.replace);
      }
    } else if (a.type === 'sell' && !sold.has(a.iid)) {
      const f = ownedMap(s).get(a.iid);
      if (f) cost -= resaleValue(s, f);
      sold.add(a.iid);
    } else if (a.type === 'buyUpgrade') cost += upgradeCost(s, a.id);
  }
  return cost;
}

const ownedMap = (s: GameState) => new Map([...buildParts(s.machine.build), ...s.inventory].map((p) => [p.iid, p]));
const available = (s: GameState, kind: PartKind): PartDef[] => PARTS.filter((p) => p.kind === kind && yearOf(s) >= p.year);
const weakness = (d: PartDef) => (d.kind === 'ram' ? d.gb! : d.kind === 'nic' ? d.mbps! : d.kind === 'cpu' ? d.cores! * d.perCore! : d.kind === 'gpu' ? d.gpuPerf! : d.kind === 'drive' ? d.mbs! : d.cool ?? 0);
const SINGLE_KINDS = new Set<PartKind>(['psu', 'cooler']);

/** One-part moves: add to a free slot, or replace the weakest part of a full set, or swap the power supply or cooler. */
function singleMoves(s: GameState): Action[][] {
  const out: Action[][] = [];
  const b = s.machine.build;
  for (const kind of ['cpu', 'ram', 'nic', 'gpu', 'drive', 'psu', 'cooler', 'fan'] as PartKind[]) {
    const installed = buildParts(b).filter((p) => getPart(p.def).kind === kind);
    for (const d of available(s, kind)) {
      const direct = canInstall(s, d);
      if (SINGLE_KINDS.has(kind)) {
        const cur = installed[0];
        if (cur && cur.def !== d.id && !direct) out.push([{ type: 'buy', def: d.id, replace: cur.iid }]);
      } else if (!direct) {
        out.push([{ type: 'buy', def: d.id }]);
      } else if (installed.length > 0 && /full|used/.test(direct)) {
        const weakest = installed.reduce((a, p) => (weakness(getPart(p.def)) < weakness(getPart(a.def)) ? p : a));
        if (weakness(getPart(weakest.def)) < weakness(d)) out.push([{ type: 'buy', def: d.id, replace: weakest.iid }]);
      }
    }
  }
  if (!isMaxed(s, 'marketing')) out.push([{ type: 'buyUpgrade', id: 'marketing' }]);
  return out;
}

/** Whole-machine moves: a different board (new generation or form factor) with a fresh set of parts around it. */
function platformMoves(s: GameState, ceiling: number): Action[][] {
  const out: Action[][] = [];
  const b = s.machine.build;
  if (!b.board) return out;
  const cur = getPart(b.board.def);
  const owned = buildParts(b);
  const boards = available(s, 'board').filter((d) => d.gen > cur.gen || (d.gen === cur.gen && FORM_RANK[d.form!] > FORM_RANK[cur.form!]));
  const maxGen = Math.max(...boards.map((d) => d.gen), cur.gen);
  for (const board of boards.filter((d) => d.gen >= cur.gen && d.gen <= Math.min(maxGen, cur.gen + 1))) {
    // Case: keep the current one if the board fits and it is not too small for the cooler we want.
    const cases = available(s, 'case').filter((c) => c.form === 'server' || c.form === board.form || (board.form === 'itx'));
    const caseOpts = cases.filter((c) => (b.case && getPart(b.case.def).id === c.id) || true).filter((c) => (['itx', 'atx', 'server'].indexOf(board.form!) <= ['itx', 'atx', 'server'].indexOf(c.form!)));
    for (const kase of caseOpts) {
      const room = kase.size! > roomCapacity(s) ? ROOMS.filter((r) => yearOf(s) >= r.year && r.capacity >= kase.size!).sort((x, y) => x.rent - y.rent)[0] : null;
      if (kase.size! > roomCapacity(s) && !room) continue;
      const maxCl = kase.maxCoolerClass!;
      const coolers = available(s, 'cooler').filter((c) => c.gen === board.gen && c.partClass! <= maxCl).sort((x, y) => y.partClass! - x.partClass!);
      const cooler = coolers[0];
      if (!cooler) continue;
      for (const cpu of available(s, 'cpu').filter((c) => c.gen === board.gen)) {
        const need = board.idleW! + cpu.cores! * cpu.coreW! * board.sockets! * 0.7; // sized for a full set of CPUs so the machine can grow
        const psu = available(s, 'psu').filter((p) => p.partClass! <= kase.maxPsuClass! && p.gen === board.gen && p.watts! > need).sort((x, y) => x.price - y.price)[0];
        if (!psu) continue;
        for (const ram of available(s, 'ram').filter((r) => r.gen === board.gen)) {
          for (const nCpu of new Set([1, board.sockets!])) for (const nRam of new Set([Math.min(2, board.ramSlots!), board.ramSlots!])) {
            for (const nFans of new Set([0, Math.min(2, kase.fanMounts!), kase.fanMounts!])) {
              const acts: Action[] = [];
              if (room) acts.push({ type: 'rentRoom', room: room.id });
              // sell everything that has to come out, then buy the new set
              const keepNics = owned.filter((p) => getPart(p.def).kind === 'nic').slice(0, board.cardSlots!);
              const keepIds = new Set(keepNics.map((p) => p.iid));
              for (const p of owned) if (!keepIds.has(p.iid)) acts.push({ type: 'sell', iid: p.iid });
              acts.push({ type: 'buy', def: kase.id }, { type: 'buy', def: board.id });
              // network cards that stay were moved to storage when the board came out: put them back
              for (const n of keepNics) acts.push({ type: 'install', iid: n.iid });
              for (let i = 0; i < nCpu; i++) acts.push({ type: 'buy', def: cpu.id });
              for (let i = 0; i < nRam; i++) acts.push({ type: 'buy', def: ram.id });
              acts.push({ type: 'buy', def: psu.id }, { type: 'buy', def: cooler.id });
              for (let i = 0; i < nFans; i++) acts.push({ type: 'buy', def: `fan-g${board.gen}` });
              if (netCost(s, acts) <= ceiling) out.push(acts);
            }
          }
        }
      }
    }
  }
  return out;
}

const labelOf = (acts: Action[]): string => {
  const buys = acts.filter((a): a is Extract<Action, { type: 'buy' }> => a.type === 'buy');
  if (buys.length === 0) return acts[0]?.type === 'buyUpgrade' ? 'Marketing' : 'Move';
  if (buys.length === 1) return getPart(buys[0].def).name + (buys[0].replace !== undefined ? ' (swap)' : '');
  const board = buys.find((a) => getPart(a.def).kind === 'board');
  return board ? `Platform: ${getPart(board.def).name}` : `${buys.length} parts`;
};

/** The cheapest working computer, then upgrades with what is left, for a bot with nothing built. */
export function starterBuild(s: GameState, budget: number): Action[] | null {
  let best: { acts: Action[]; value: number } | null = null;
  const plan = { ...perJob(0), web: 1 };
  for (const kase of available(s, 'case').filter((c) => c.size! <= roomCapacity(s))) {
    for (const board of available(s, 'board').filter((d) => d.gen === 0 && ['itx', 'atx', 'server'].indexOf(d.form!) <= ['itx', 'atx', 'server'].indexOf(kase.form!))) {
      const by = (k: PartKind, f: (d: PartDef) => boolean) => available(s, k).filter(f).sort((x, y) => x.price - y.price)[0];
      const cpu = by('cpu', (d) => d.gen === 0);
      const ram = by('ram', (d) => d.gen === 0);
      const cooler = by('cooler', (d) => d.gen === 0 && d.partClass! <= kase.maxCoolerClass!);
      const psu = by('psu', (d) => d.gen === 0 && d.partClass! <= kase.maxPsuClass! && d.watts! > board.idleW! + cpu.cores! * cpu.coreW! * 0.7 + 4);
      if (!cpu || !ram || !cooler || !psu) continue;
      let acts: Action[] = [{ type: 'buy', def: kase.id }, { type: 'buy', def: board.id }, { type: 'buy', def: cpu.id }, { type: 'buy', def: ram.id }, { type: 'buy', def: psu.id }, { type: 'buy', def: cooler.id }];
      let st = simulate({ ...s, money: 0 }, acts);
      let spent = netCost(s, acts);
      if (!st || spent > budget) continue;
      // Spend what is left on the best-paying one-part upgrades.
      for (let i = 0; i < 40; i++) {
        const base = valueOf(st, plan);
        let pick: { a: Action[]; v: number; c: number } | null = null;
        for (const mv of singleMoves(st)) {
          if (mv[0].type === 'buyUpgrade') continue;
          const c = netCost(st, mv);
          if (spent + c > budget) continue;
          const after = simulate(st, mv);
          if (!after) continue;
          const v = valueOf(after, plan) - base;
          if (v > 1e-9 && (!pick || v / c > pick.v / pick.c)) pick = { a: mv, v, c };
        }
        if (!pick) break;
        acts = [...acts, ...pick.a];
        spent += pick.c;
        st = simulate(st, pick.a)!;
      }
      const value = valueOf(st!, plan);
      if (!best || value > best.value) best = { acts, value };
    }
  }
  return best?.acts ?? null;
}

let cacheKey = '';
let cached: Choice[] = [];

/** Every purchase the greedy-ROI strategy would consider right now. */
export function candidates(s: GameState, plan: Plan, income = 0): Choice[] {
  const b = s.machine.build;
  const sig = buildParts(b).map((p) => p.def).join(',') + '|' + s.inventory.length + '|' + s.marketing + '|' + s.room + '|' + Math.floor(yearOf(s)) + '|' + Object.entries(plan.weights).map(([k, v]) => `${k}${v.toFixed(2)}`).join('') + '|' + Math.floor(Math.log2(Math.max(2, s.money + income * 300))) + '|' + (s.events.active?.id ?? '');
  if (sig === cacheKey) return cached.map((c) => ({ ...c }));
  const ceiling = s.money + income * 300;
  const base = valueOf(s, plan.weights);
  const out: Choice[] = [];
  const moves = [...singleMoves(s), ...platformMoves(s, ceiling)];
  for (const acts of moves) {
    const after = simulate(s, acts);
    if (!after) continue;
    const cost = netCost(s, acts);
    const delta = valueOf(after, plan.weights) - base;
    out.push({ actions: acts, label: labelOf(acts), cost: Math.max(0, cost), delta, payback: delta > Math.max(1e-9, Math.abs(base) * 1e-4) ? Math.max(0, cost) / delta : Infinity });
  }
  cacheKey = sig;
  cached = out;
  return out.map((c) => ({ ...c }));
}

export interface Decision {
  plan: Plan;
  buy?: Choice;
}

/**
 * "Always buy best payback" among options reachable within `maxWaitSec` of income.
 * It waits for the best reachable one rather than buying a worse one now, and saves for a
 * much better deal (such as a new platform) when that is within `maxSaveSec`.
 */
export function greedyDecision(s: GameState, income: number, maxWaitSec = 40, maxSaveSec = 40): Decision {
  if (!bootable(s.machine)) {
    const plan: Plan = { weights: { ...perJob(0), web: 1 }, clock: 1, value: 0 };
    const acts = starterBuild(s, s.money * 0.92);
    if (!acts) return { plan };
    return { plan, buy: { actions: acts, label: 'First computer', cost: netCost(s, acts), delta: 1, payback: 0 } };
  }
  const plan = bestPlan(s);
  const list = candidates(s, plan, income);
  const useful = list.filter((c) => Number.isFinite(c.payback)).sort((a, b) => a.payback - b.payback);
  const reachable = useful.filter((c) => c.cost <= s.money + income * maxWaitSec);
  const best = reachable[0];
  const top = useful[0];
  const saving = top && top !== best && top.cost <= s.money + income * maxSaveSec && top.payback * 3 < (best ? best.payback : Infinity);
  const pick: Choice | undefined = !saving && best && best.cost <= s.money ? best : undefined;
  return { plan, buy: pick };
}

/** Apply a decision's actions. Returns the new state. */
export function execute(s: GameState, d: Decision): GameState {
  let st = s;
  if (Math.abs(st.machine.clock - d.plan.clock) > 1e-9) st = apply(st, { type: 'setClock', clock: d.plan.clock }).state;
  for (const j of JOBS) {
    const w = d.plan.weights[j.id] ?? 0;
    if (Math.abs((st.jobs[j.id] ?? 0) - w) > 1e-9) {
      const r = apply(st, { type: 'setJob', job: j.id, weight: w });
      if (r.ok) st = r.state;
    }
  }
  if (d.buy) {
    for (const a of d.buy.actions) {
      const r = apply(st, a);
      if (!r.ok) return s; // never half-apply a bundle
      st = r.state;
    }
  }
  return st;
}
