import {
  AMBIENT, BASE_BILLING_PER_REQ, BASE_POWER_PRICE, CLOCK_MAX, CLOCK_MIN, DRIFT_INTERVAL,
  SAVE_VERSION, START_MONEY,
} from '../data/constants';
import { JOBS, type JobId } from '../data/jobs';
import type { GameState, Machine } from './types';

/** Bigger machines arrive with some parts already fitted, so a tier-up is never a step backwards. */
export const HEAD_START = { core: 2, memory: 3, uplink: 1 };

export function newMachine(tierId: string, carryRestart = 0): Machine {
  const upgraded = tierId !== 'old-pc';
  return {
    tierId,
    owned: {
      core: upgraded ? HEAD_START.core : 0, memory: upgraded ? HEAD_START.memory : 0, uplink: upgraded ? HEAD_START.uplink : 0,
      psu: 0, heatsink: 0, fan: 0, marketing: 0, fastRestart: carryRestart,
    },
    unlocked: { memory: upgraded, uplink: upgraded, power: false },
    clock: 1,
    temp: AMBIENT,
    status: 'running',
    shutdownTimer: 0,
  };
}

export const perJob = (v: number): Record<JobId, number> =>
  Object.fromEntries(JOBS.map((j) => [j.id, v])) as Record<JobId, number>;

export function newGame(seed = 1): GameState {
  return {
    version: SAVE_VERSION,
    seed,
    rngState: seed >>> 0,
    money: START_MONEY,
    totalEarned: 0,
    gameTime: 0,
    calendar: 0,
    reputation: 0,
    jobs: { ...perJob(0), web: 1 },
    machine: newMachine('old-pc'),
    market: { billingPerReq: BASE_BILLING_PER_REQ, priceMul: perJob(1), powerPrice: BASE_POWER_PRICE, nextDriftAt: DRIFT_INTERVAL },
    events: { active: null, pending: null, nextAt: 300, history: [] },
    stats: { shutdowns: 0, purchases: 0, tierUps: 0 },
    lastSavedAt: 0,
  };
}

export function clampClock(c: number): number {
  return Math.min(CLOCK_MAX, Math.max(CLOCK_MIN, c));
}
