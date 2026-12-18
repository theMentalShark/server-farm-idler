import { CLOCK_MAX, CLOCK_MIN, AMBIENT, BASE_BILLING_PER_REQ, SAVE_VERSION, START_MONEY } from '../data/constants';
import type { GameState, Machine } from './types';

export function newMachine(tierId: string, carryRestart = 0): Machine {
  return {
    tierId,
    owned: { core: 0, memory: 0, uplink: 0, psu: 0, heatsink: 0, fan: 0, marketing: 0, fastRestart: carryRestart },
    unlocked: { memory: false, uplink: false, power: false },
    clock: 1,
    temp: AMBIENT,
    status: 'running',
    shutdownTimer: 0,
  };
}

export function newGame(seed = 1): GameState {
  return {
    version: SAVE_VERSION,
    seed,
    rngState: seed >>> 0,
    money: START_MONEY,
    totalEarned: 0,
    gameTime: 0,
    machine: newMachine('old-pc'),
    market: { billingPerReq: BASE_BILLING_PER_REQ },
    stats: { shutdowns: 0, purchases: 0, tierUps: 0 },
    lastSavedAt: 0,
  };
}

export function clampClock(c: number): number {
  return Math.min(CLOCK_MAX, Math.max(CLOCK_MIN, c));
}
