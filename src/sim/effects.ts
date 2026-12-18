import { START_YEAR, SECONDS_PER_YEAR } from '../data/constants';
import { getEvent } from '../data/events';
import { JOBS, type JobDef, type JobId } from '../data/jobs';
import type { GameState } from './types';

export interface Effects {
  priceMul: Record<JobId, number>;
  demandMul: Record<JobId, number>;
  powerPriceMul: number;
  ambientDelta: number;
  uplinkMul: number;
  costMul: number;
}

const ones = (): Record<JobId, number> => Object.fromEntries(JOBS.map((j) => [j.id, 1])) as Record<JobId, number>;

export function activeEffects(state: GameState): Effects {
  const fx: Effects = { priceMul: ones(), demandMul: ones(), powerPriceMul: 1, ambientDelta: 0, uplinkMul: 1, costMul: 1 };
  const a = state.events.active;
  if (!a) return fx;
  const e = getEvent(a.id);
  for (const j of JOBS) {
    fx.priceMul[j.id] = e.priceMul?.[j.id] ?? 1;
    fx.demandMul[j.id] = e.demandMul?.[j.id] ?? 1;
  }
  fx.powerPriceMul = e.powerPriceMul ?? 1;
  fx.ambientDelta = e.ambientDelta ?? 0;
  fx.uplinkMul = e.uplinkMul ?? 1;
  fx.costMul = e.costMul ?? 1;
  return fx;
}

export function yearOf(state: GameState): number {
  return START_YEAR + state.calendar / SECONDS_PER_YEAR;
}

export function jobUnlocked(state: GameState, job: JobDef): boolean {
  return yearOf(state) >= job.unlockYear && state.reputation >= job.unlockRep;
}

export function jobLockReason(state: GameState, job: JobDef): string | null {
  if (yearOf(state) < job.unlockYear) return `Available from ${job.unlockYear}.`;
  if (state.reputation < job.unlockRep) return `Needs ${job.unlockRep} reputation (volunteer research earns it).`;
  return null;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function dateLabel(state: GameState): string {
  const y = yearOf(state);
  const whole = Math.floor(y);
  return `${MONTHS[Math.min(11, Math.floor((y - whole) * 12))]} ${whole}`;
}
