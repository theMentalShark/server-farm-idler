import {
  AMBIENT, BASE_BILLING_PER_REQ, BASE_POWER_PRICE, CLOCK_MAX, CLOCK_MIN, DRIFT_INTERVAL,
  SAVE_VERSION, START_MONEY,
} from '../data/constants';
import { STARTER_IDS, emptyBuild } from './build';
import { JOBS, type JobId } from '../data/jobs';
import type { GameState, Machine } from './types';

export function newMachine(id = 1): Machine {
  return { id, build: emptyBuild(), clock: 1, temp: AMBIENT, status: 'running', shutdownTimer: 0 };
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
    inventory: [],
    nextIid: 1,
    room: 'closet',
    marketing: 0,
    restart: 0,
    gen: 0,
    machine: newMachine(),
    others: [],
    nextMachine: 2,
    sheets: [{ id: 1, name: 'Starter build', parts: [...STARTER_IDS] }],
    nextSheet: 2,
    market: { billingPerReq: BASE_BILLING_PER_REQ, priceMul: perJob(1), powerPrice: BASE_POWER_PRICE, nextDriftAt: DRIFT_INTERVAL },
    events: { active: null, pending: null, nextAt: 300, history: [] },
    stats: { shutdowns: 0, purchases: 0, sales: 0, rescues: 0 },
    lastSavedAt: 0,
  };
}

export function clampClock(c: number): number {
  return Math.min(CLOCK_MAX, Math.max(CLOCK_MIN, c));
}
