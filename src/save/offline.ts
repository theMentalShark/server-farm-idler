import { OFFLINE_CAP_SEC, OFFLINE_CHUNK } from '../data/constants';
import { advance } from '../sim/step';
import type { GameState } from '../sim/types';
import { createRng } from '../util/rng';

export interface AwaySummary {
  seconds: number;
  counted: number;
  capped: boolean;
  earned: number;
  shutdowns: number;
  tierEnded: boolean;
}

/** Run the game forward for the time the app was closed. `now` is passed in so the sim stays pure. */
export function catchUp(
  state: GameState,
  now: number,
  capSec = OFFLINE_CAP_SEC,
  since = state.lastSavedAt,
): { state: GameState; summary: AwaySummary } {
  const elapsed = since > 0 ? Math.max(0, (now - since) / 1000) : 0;
  const counted = Math.min(elapsed, capSec);
  const rng = createRng(state.rngState);
  const next = counted > 0 ? advance(state, counted, rng, OFFLINE_CHUNK, { offline: true }) : state;
  return {
    state: { ...next, lastSavedAt: now },
    summary: {
      seconds: elapsed,
      counted,
      capped: elapsed > capSec,
      earned: next.totalEarned - state.totalEarned,
      shutdowns: next.stats.shutdowns - state.stats.shutdowns,
      tierEnded: next.machine.status === 'shutdown',
    },
  };
}
