import {
  AMBIENT, BASE_DEMAND, BW_PER_MBPS_MONTH, CLOCK_POWER_EXP, GB_PER_REQ_PER_SEC, HOURS_PER_SEC, LOAD_FLOOR, MARKETING_STEP,
  MB_PER_REQ, MIN_THROTTLE, POWER_BILL_SCALE, SECONDS_PER_MONTH, SHUTDOWN_TEMP, THROTTLE_TEMP,
} from '../data/constants';
import { JOBS, getJob } from '../data/jobs';
import { getRoom } from '../data/rooms';
import { RESTART_DELAYS } from '../data/upgrades';
import { GEN_SCALE_OF, machineStats, type MachineStats } from './build';
import { activeEffects, jobUnlocked, yearOf, type Effects } from './effects';
import type { Bills, Derived, GameState, JobResult, Machine, Stage } from './types';

export { machineStats };
export type { MachineStats };

/** Customer demand before the job mix: it grows with the machine's generation and with marketing. */
export function demandOf(state: GameState, s: MachineStats): number {
  // Customers are shared by every running machine; the newest generation sets how big the customers are.
  const rs = readyMachines(state);
  const gen = Math.max(s.gen, ...rs.map((r) => r.gen));
  return (BASE_DEMAND * GEN_SCALE_OF(gen) * Math.pow(MARKETING_STEP, state.marketing)) / Math.max(1, rs.length);
}

/** Stats of every machine in the fleet that can run. */
export function readyMachines(state: GameState): MachineStats[] {
  const out: MachineStats[] = [];
  for (const m of [state.machine, ...state.others]) {
    const s = machineStats(m);
    if (s.ready) out.push(s);
  }
  return out;
}

export function throttleFactor(temp: number): number {
  if (temp <= THROTTLE_TEMP) return 1;
  if (temp >= SHUTDOWN_TEMP) return MIN_THROTTLE;
  return 1 - (1 - MIN_THROTTLE) * ((temp - THROTTLE_TEMP) / (SHUTDOWN_TEMP - THROTTLE_TEMP));
}

/** Watts drawn. The board and drives draw a fixed amount; the CPUs and graphics cards draw little when idle and a lot when busy. */
export function powerAt(s: MachineStats, clock: number, load = 1): number {
  const busy = LOAD_FLOOR + (1 - LOAD_FLOOR) * Math.min(1, Math.max(0, load));
  return s.idleW + (s.cpuW * Math.pow(clock, CLOCK_POWER_EXP) + s.gpuW) * busy;
}

/** How busy the CPUs are: each job uses its slice of the machine at throughput / capacity. */
export function loadOf(jobs: JobResult[]): number {
  return Math.min(1, jobs.reduce((a, j) => a + (j.computeCap > 1e-12 ? j.share * Math.min(1, j.throughput / j.computeCap) : 0), 0));
}

/** Requests per second the processors can serve for this job at this clock, per unit of machine share. */
export function computeSpeed(s: MachineStats, jobId: (typeof JOBS)[number]['id'], effClock: number): number {
  const j = getJob(jobId);
  const speedup = 1 / (j.serial + (1 - j.serial) / Math.max(1, s.cores));
  const cpu = s.perCore * speedup * effClock;
  const gp = j.gpu ? (j.gpu.kind === 'raster' ? s.gpuRaster : s.gpuTensor) : 0;
  if (!j.gpu || gp <= 0) return cpu;
  if (cpu <= 0) return 0;
  return 1 / ((1 - j.gpu.frac) / cpu + j.gpu.frac / gp);
}

/** Highest clock the power supply allows. */
export function psuMaxClock(s: MachineStats): number {
  const spare = s.psuW - s.idleW - s.gpuW;
  if (spare <= 0) return 0;
  if (s.cpuW <= 0) return Infinity;
  return Math.pow(spare / s.cpuW, 1 / CLOCK_POWER_EXP);
}

/** The jobs that get a share of the machine, with normalised shares. Falls back to web hosting. */
export function runningShares(state: GameState): { id: (typeof JOBS)[number]['id']; share: number }[] {
  const w = JOBS.map((j) => ({ id: j.id, w: jobUnlocked(state, j) ? Math.max(0, state.jobs[j.id] ?? 0) : 0 }));
  let sum = w.reduce((a, x) => a + x.w, 0);
  if (sum <= 0) {
    return [{ id: 'web', share: 1 }];
  }
  sum = Math.max(sum, 1e-12);
  return w.filter((x) => x.w > 0).map((x) => ({ id: x.id, share: x.w / sum }));
}

export function evalJobs(state: GameState, m: Machine, effClock: number, down: boolean, fx: Effects, neutral = false): JobResult[] {
  const s = machineStats(m);
  if (!s.ready) return [];
  const base = demandOf(state, s);
  return runningShares(state).map(({ id, share }) => {
    const j = getJob(id);
    // Neutral (offline) time uses the average demand, not whatever phase the player left at.
    const spike = neutral ? 1 : 1 + j.spiky * Math.sin((2 * Math.PI * state.calendar) / 90);
    const demand = base * j.demandMul * fx.demandMul[id] * spike;
    const networkCap = (share * s.uplinkMbps * fx.uplinkMul) / (MB_PER_REQ * j.net);
    const memoryCap = (share * s.memoryGB) / (GB_PER_REQ_PER_SEC * j.mem);
    const computeCap = (share * computeSpeed(s, id, effClock)) / j.cpu;
    const diskCap = (share * s.diskMBs) / j.io;
    const throughput = down ? 0 : Math.min(demand, networkCap, memoryCap, computeCap, diskCap);
    const price = state.market.billingPerReq * j.price * state.market.priceMul[id] * fx.priceMul[id];
    return { id, share, demand, networkCap, memoryCap, computeCap, diskCap, throughput, price, income: throughput * price, repRate: throughput * j.repPerReq };
  });
}

/** Traffic actually sent, in Mbps. */
export function trafficOf(jobs: JobResult[]): number {
  return jobs.reduce((a, j) => a + j.throughput * MB_PER_REQ * getJob(j.id).net, 0);
}

export function billsFor(state: GameState, s: MachineStats, powerW: number, fx: Effects, trafficMbps = 0): Bills {
  // No computer, no bills: the closet is free until something is running in it.
  if (!s.ready) return { power: 0, space: 0, bandwidth: 0, staff: 0, total: 0 };
  const k = GEN_SCALE_OF(s.gen);
  const power = (powerW / 1000) * state.market.powerPrice * fx.powerPriceMul * HOURS_PER_SEC * POWER_BILL_SCALE;
  const space = (getRoom(state.room).rent * k) / SECONDS_PER_MONTH;
  const bandwidth = (Math.min(trafficMbps, s.uplinkMbps) * BW_PER_MBPS_MONTH) / SECONDS_PER_MONTH;
  const staff = (s.staffPerMonth * k) / SECONDS_PER_MONTH;
  return { power, space, bandwidth, staff, total: power + space + bandwidth + staff };
}

const STAGES: Exclude<Stage, 'heat'>[] = ['demand', 'network', 'memory', 'compute', 'disk'];
const capsOf = (j: JobResult) => [j.demand, j.networkCap, j.memoryCap, j.computeCap, j.diskCap];

export type Util = Record<Exclude<Stage, 'heat'>, number>;

/**
 * How full each stage is, 0 to 1, averaged over the running jobs and weighted by what they earn.
 * A job uses its stage at throughput / capacity, so a stage that stops a job is at 100%. The
 * bottleneck is the fullest stage, and the same numbers are shown in the schematic, so the
 * highlight and the boxes always agree. With one job this is simply its smallest capacity.
 */
export function stageUtilisation(jobs: JobResult[]): Util {
  const wsum = jobs.reduce((a, j) => a + j.income, 0);
  const tsum = jobs.reduce((a, j) => a + j.throughput, 0);
  const weight = (j: JobResult) => (wsum > 0 ? j.income / wsum : tsum > 0 ? j.throughput / tsum : 1 / jobs.length);
  const out: Util = { demand: 0, network: 0, memory: 0, compute: 0, disk: 0 };
  for (const j of jobs) {
    const caps = capsOf(j);
    STAGES.forEach((st, i) => {
      // A stage that offers nothing is, by definition, completely used.
      const u = caps[i] <= 1e-12 ? 1 : Math.min(1, j.throughput / caps[i]);
      out[st] += weight(j) * u;
    });
  }
  return out;
}

/** The fullest stage; ties go in the order demand, network, memory, compute, disk. */
export function pickBottleneck(jobs: JobResult[]): Exclude<Stage, 'heat'> {
  const u = stageUtilisation(jobs);
  let best = STAGES[0];
  for (const st of STAGES) if (u[st] > u[best] + 1e-9) best = st;
  return best;
}


const STAGE_TEXT: Record<Exclude<Stage, 'heat'>, string> = {
  demand: 'Customer demand',
  network: 'The uplink',
  memory: 'Memory',
  compute: 'The processors',
  disk: 'The drives',
};

function fmtReq(n: number): string {
  return n >= 100 ? n.toFixed(0) : n.toFixed(1);
}

/**
 * `neutral` is used for offline time: the calendar stands still while the player is away, so an
 * event that was active when they left must not run for hours, and spiky demand averages out.
 */
function deriveOne(state: GameState, m: Machine, neutral: boolean): Derived {
  const s = machineStats(m);
  const fx = activeEffects(neutral ? { ...state, events: { ...state.events, active: null } } : state);
  const ambient = AMBIENT + fx.ambientDelta;
  if (!s.ready) {
    const none = { demand: 0, networkCap: 0, memoryCap: 0, computeCap: 0, diskCap: 0, throughput: 0, income: 0 };
    const zero: Bills = { power: 0, space: 0, bandwidth: 0, staff: 0, total: 0 };
    return {
      ...none, bills: zero, net: 0, jobs: [], bottleneck: 'demand', utilisation: { demand: 0, network: 0, memory: 0, compute: 0, disk: 0 },
      effClock: 0, powerDraw: 0, load: 0, trafficMbps: 0, psuW: 0, cooling: 0, ambient, equilibriumTemp: ambient, heatFactor: 1, limiter: 'none', cores: 0,
      missing: s.missing, memoryGB: 0, uplinkMbps: 0, restartDelay: RESTART_DELAYS[Math.min(state.restart, RESTART_DELAYS.length - 1)],
      repRate: 0, year: yearOf(state), reason: s.missing ?? 'Needs parts.',
      own: { income: 0, bills: zero, net: 0 }, fleet: { machines: 1, running: 0 },
    };
  }
  const down = m.status === 'shutdown';
  const heatFactor = throttleFactor(m.temp);
  const pMax = psuMaxClock(s);
  const wanted = m.clock * heatFactor;
  const effClock = down ? 0 : Math.min(wanted, pMax);
  const limiter: Derived['limiter'] = effClock < m.clock - 1e-9 ? (wanted > pMax ? 'power' : 'heat') : 'none';
  const jobs = evalJobs(state, m, effClock, down, fx, neutral);
  const sum = (f: (j: JobResult) => number) => jobs.reduce((a, j) => a + f(j), 0);
  const throughput = sum((j) => j.throughput);
  const income = sum((j) => j.income);
  const load = loadOf(jobs);
  const trafficMbps = trafficOf(jobs);
  const powerDraw = down ? 0 : powerAt(s, effClock, load);
  const bills = billsFor(state, s, powerDraw, fx, trafficMbps);
  const utilisation = stageUtilisation(jobs);
  const stage = pickBottleneck(jobs);
  const demand = sum((j) => j.demand);

  let reason: string;
  let bottleneck: Stage = stage;
  if (down) {
    bottleneck = 'heat';
    reason = `Shut down: overheated. Restarting in ${Math.ceil(m.shutdownTimer)}s once it cools below 60°C.`;
  } else if (limiter === 'power') {
    reason = `Power limit: the ${s.psuW.toFixed(0)}W supply cannot feed this clock, so it is held at ${(effClock * 100).toFixed(0)}%.`;
  } else if (limiter === 'heat') {
    reason = `Throttled: ${m.temp.toFixed(0)}°C is too hot, so the clock is cut to ${(effClock * 100).toFixed(0)}%.`;
  } else if (stage === 'demand') {
    reason = `Customer demand is the limit: all ${fmtReq(demand)} req/s of work is being served.`;
  } else {
    reason = `${STAGE_TEXT[stage]} is the limit: serving ${fmtReq(throughput)} req/s, demand is ${fmtReq(demand)}.`;
  }

  return {
    demand, networkCap: sum((j) => j.networkCap), memoryCap: sum((j) => j.memoryCap), computeCap: sum((j) => j.computeCap), diskCap: sum((j) => j.diskCap),
    throughput, income, bills, net: income - bills.total, jobs, bottleneck, utilisation, effClock, powerDraw, load, trafficMbps, psuW: s.psuW,
    cooling: s.cooling, ambient, equilibriumTemp: ambient + powerDraw / s.cooling, heatFactor, limiter, cores: s.cores, missing: null,
    memoryGB: s.memoryGB, uplinkMbps: s.uplinkMbps, restartDelay: RESTART_DELAYS[Math.min(state.restart, RESTART_DELAYS.length - 1)], repRate: sum((j) => j.repRate),
    year: yearOf(state), reason,
    own: { income, bills, net: income - bills.total }, fleet: { machines: 1, running: 1 },
  };
}

/** Every machine worked out on its own; the first is the one you are looking at. */
export function deriveEach(state: GameState, neutral = false): Derived[] {
  return [state.machine, ...state.others].map((m) => deriveOne(state, m, neutral));
}

/** The machine you are looking at, with money totals for the whole fleet. */
export function derive(state: GameState, neutral = false): Derived {
  return fleetOf(deriveEach(state, neutral));
}

/** Combines the machines' own results into the fleet view. */
export function fleetOf(all: Derived[]): Derived {
  const a = all[0];
  if (all.length === 1) return a;
  const running = all.filter((d) => !d.missing);
  const sum = (f: (d: Derived) => number) => all.reduce((x, d) => x + f(d), 0);
  // The room is rented once, however many machines are in it.
  const space = Math.max(...all.map((d) => d.bills.space));
  const power = sum((d) => d.bills.power);
  const bandwidth = sum((d) => d.bills.bandwidth);
  const staff = sum((d) => d.bills.staff);
  const bills: Bills = { power, space, bandwidth, staff, total: power + space + bandwidth + staff };
  const income = sum((d) => d.income);
  return { ...a, income, bills, net: income - bills.total, repRate: sum((d) => d.repRate), fleet: { machines: all.length, running: running.length } };
}

export interface SteadyState {
  temp: number;
  power: number;
  effClock: number;
  throughput: number;
  income: number;
  net: number;
  bills: Bills;
  /** Per running job: price and the five capacities (demand, network, memory, compute, disk). */
  jobCaps: { price: number; caps: number[] }[];
  /** True if no stable temperature below shutdown exists: the machine will cycle. */
  shutdown: boolean;
  limiter: Derived['limiter'];
}

/** Where temperature settles if the player leaves things as they are. */
export function steadyState(state: GameState, m: Machine, clock: number): SteadyState {
  const s = machineStats(m);
  const fx = activeEffects(state);
  const ambient = AMBIENT + fx.ambientDelta;
  if (!s.ready) {
    return { temp: ambient, power: 0, effClock: 0, throughput: 0, income: 0, net: 0, bills: billsFor(state, s, 0, fx), jobCaps: [], shutdown: false, limiter: 'none' };
  }
  const pMax = psuMaxClock(s);
  // Power depends on how busy the CPUs are, which depends on the clock, which depends on heat: settle it in a few passes.
  let load = 1;
  let T = ambient;
  let eff = 0;
  let P = 0;
  let jobs: JobResult[] = [];
  for (let pass = 0; pass < 3; pass++) {
    const evalAt = (t: number) => {
      const e = Math.min(clock * throttleFactor(t), pMax);
      return { e, p: powerAt(s, e, load) };
    };
    const h = (t: number) => ambient + evalAt(t).p / s.cooling - t;
    let lo = ambient;
    let hi = ambient + powerAt(s, Math.max(clock, 0), load) / s.cooling + 1;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      if (h(mid) > 0) lo = mid; else hi = mid;
    }
    T = (lo + hi) / 2;
    eff = evalAt(T).e;
    jobs = evalJobs(state, m, eff, false, fx);
    load = loadOf(jobs);
  }
  P = powerAt(s, eff, load);
  T = ambient + P / s.cooling;
  const income = jobs.reduce((a, j) => a + j.income, 0);
  const bills = billsFor(state, s, P, fx, trafficOf(jobs));
  const limiter: SteadyState['limiter'] = eff < clock - 1e-9 ? (clock * throttleFactor(T) > pMax ? 'power' : 'heat') : 'none';
  return {
    temp: T, power: P, effClock: eff, throughput: jobs.reduce((a, j) => a + j.throughput, 0), income, net: income - bills.total, bills,
    jobCaps: jobs.map((j) => ({ price: j.price, caps: capsOf(j) })), shutdown: T >= SHUTDOWN_TEMP - 1e-6, limiter,
  };
}

