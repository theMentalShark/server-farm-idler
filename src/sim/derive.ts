import {
  AMBIENT, CLOCK_POWER_EXP, GB_PER_REQ_PER_SEC, MARKETING_STEP, MB_PER_REQ,
  MIN_THROTTLE, SHUTDOWN_TEMP, THROTTLE_TEMP,
} from '../data/constants';
import { getTier, type TierDef } from '../data/tiers';
import { RESTART_DELAYS } from '../data/upgrades';
import type { Derived, GameState, Machine, Stage } from './types';

export interface MachineStats {
  tier: TierDef;
  cores: number;
  memoryGB: number;
  uplinkMbps: number;
  psuW: number;
  cooling: number;
  restartDelay: number;
  demand: number;
}

export function machineStats(m: Machine): MachineStats {
  const t = getTier(m.tierId);
  const o = m.owned;
  return {
    tier: t,
    cores: t.startCores + o.core,
    memoryGB: t.startMemGB + o.memory * t.memModuleGB,
    uplinkMbps: t.uplinkMbps[Math.min(o.uplink, t.uplinkMbps.length - 1)],
    psuW: t.psuBaseW + o.psu * t.psuStepW,
    cooling: (t.coolingBase + o.fan * t.fanCooling) * Math.pow(t.heatsinkBoost, o.heatsink),
    restartDelay: RESTART_DELAYS[Math.min(o.fastRestart, RESTART_DELAYS.length - 1)],
    demand: t.baseDemand * t.incomeScale * Math.pow(MARKETING_STEP, o.marketing),
  };
}

export function throttleFactor(temp: number): number {
  if (temp <= THROTTLE_TEMP) return 1;
  if (temp >= SHUTDOWN_TEMP) return MIN_THROTTLE;
  return 1 - (1 - MIN_THROTTLE) * ((temp - THROTTLE_TEMP) / (SHUTDOWN_TEMP - THROTTLE_TEMP));
}

export function powerAt(s: MachineStats, clock: number): number {
  return s.tier.idleW + s.cores * s.tier.coreW * Math.pow(clock, CLOCK_POWER_EXP);
}

/** Highest clock the power supply allows. */
export function psuMaxClock(s: MachineStats): number {
  const spare = s.psuW - s.tier.idleW;
  if (spare <= 0) return 0;
  if (s.cores === 0) return Infinity;
  return Math.pow(spare / (s.cores * s.tier.coreW), 1 / CLOCK_POWER_EXP);
}

function caps(s: MachineStats, effClock: number) {
  const k = s.tier.incomeScale;
  return {
    networkCap: s.uplinkMbps / MB_PER_REQ * k,
    memoryCap: s.memoryGB / GB_PER_REQ_PER_SEC * k,
    computeCap: s.cores * s.tier.reqPerCoreSec * k * effClock,
  };
}

function limitingStage(demand: number, c: { networkCap: number; memoryCap: number; computeCap: number }): { stage: Stage; value: number } {
  // Tie rule: demand, then network, memory, compute.
  let stage: Stage = 'demand';
  let value = demand;
  if (c.networkCap < value) { stage = 'network'; value = c.networkCap; }
  if (c.memoryCap < value) { stage = 'memory'; value = c.memoryCap; }
  if (c.computeCap < value) { stage = 'compute'; value = c.computeCap; }
  return { stage, value };
}

const STAGE_TEXT: Record<Exclude<Stage, 'heat'>, string> = {
  demand: 'Customer demand',
  network: 'The uplink',
  memory: 'Memory',
  compute: 'The CPU cores',
};

export function derive(state: GameState): Derived {
  const m = state.machine;
  const s = machineStats(m);
  const down = m.status === 'shutdown';
  const heatFactor = throttleFactor(m.temp);
  const pMax = psuMaxClock(s);
  const wanted = m.clock * heatFactor;
  const effClock = down ? 0 : Math.min(wanted, pMax);
  const limiter: Derived['limiter'] = effClock < m.clock - 1e-9 ? (wanted > pMax ? 'power' : 'heat') : 'none';
  const c = caps(s, effClock);
  const lim = limitingStage(s.demand, c);
  const throughput = down ? 0 : lim.value;
  const powerDraw = down ? 0 : powerAt(s, effClock);
  const eq = AMBIENT + powerDraw / s.cooling;

  let reason: string;
  let bottleneck: Stage = lim.stage;
  if (down) {
    bottleneck = 'heat';
    reason = `Shut down: overheated. Restarting in ${Math.ceil(m.shutdownTimer)}s once it cools below 60°C.`;
  } else if (limiter === 'power') {
    reason = `Power limit: the ${s.psuW.toFixed(0)}W supply cannot feed this clock, so it is held at ${(effClock * 100).toFixed(0)}%.`;
  } else if (limiter === 'heat') {
    reason = `Throttled: ${m.temp.toFixed(0)}°C is too hot, so the clock is cut to ${(effClock * 100).toFixed(0)}%.`;
  } else {
    const name = STAGE_TEXT[lim.stage as Exclude<Stage, 'heat'>];
    reason = `${name} is the limit: serving ${fmtReq(lim.value)} req/s${lim.stage === 'demand' ? '' : `, demand is ${fmtReq(s.demand)}`}.`;
  }

  return {
    demand: s.demand, ...c, throughput, income: throughput * state.market.billingPerReq,
    bottleneck, effClock, powerDraw, psuW: s.psuW, cooling: s.cooling, equilibriumTemp: eq,
    heatFactor, limiter, cores: s.cores, memoryGB: s.memoryGB, uplinkMbps: s.uplinkMbps,
    restartDelay: s.restartDelay, reason,
  };
}

function fmtReq(n: number): string {
  return n >= 100 ? n.toFixed(0) : n.toFixed(1);
}

export interface SteadyState {
  temp: number;
  power: number;
  effClock: number;
  throughput: number;
  /** Demand, network, memory and compute capacities at the settled clock. */
  stageCaps: number[];
  /** True if no stable temperature below shutdown exists: the machine will cycle. */
  shutdown: boolean;
  limiter: Derived['limiter'];
}

/** Where temperature settles if the player leaves things as they are. */
export function steadyState(m: Machine, clock: number): SteadyState {
  const s = machineStats(m);
  const pMax = psuMaxClock(s);
  const evalAt = (T: number) => {
    const eff = Math.min(clock * throttleFactor(T), pMax);
    return { eff, P: powerAt(s, eff) };
  };
  const h = (T: number) => AMBIENT + evalAt(T).P / s.cooling - T;
  let lo = AMBIENT;
  let hi = AMBIENT + powerAt(s, Math.max(clock, 0)) / s.cooling + 1;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (h(mid) > 0) lo = mid; else hi = mid;
  }
  const T = (lo + hi) / 2;
  const { eff, P } = evalAt(T);
  const c = caps(s, eff);
  const throughput = Math.min(s.demand, c.networkCap, c.memoryCap, c.computeCap);
  const limiter: SteadyState['limiter'] = eff < clock - 1e-9 ? (clock * throttleFactor(T) > pMax ? 'power' : 'heat') : 'none';
  return { temp: T, power: P, effClock: eff, throughput, stageCaps: [s.demand, c.networkCap, c.memoryCap, c.computeCap], shutdown: T >= SHUTDOWN_TEMP - 1e-6, limiter };
}
