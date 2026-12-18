import { AMBIENT, DT, RESTART_TEMP, SHUTDOWN_TEMP, TAU } from '../data/constants';
import type { Rng } from '../util/rng';
import { derive } from './derive';
import type { GameState } from './types';

/** Pure: advances the game by dt seconds. Same state + dt + rng gives the same result. */
export function step(state: GameState, dt: number, rng: Rng): GameState {
  const m = state.machine;
  const d = derive(state);
  const k = 1 - Math.exp(-dt / TAU);
  let temp = m.temp + (d.equilibriumTemp - m.temp) * k;
  let status = m.status;
  let timer = m.shutdownTimer;
  let shutdowns = state.stats.shutdowns;

  if (m.status === 'shutdown') {
    timer = Math.max(0, timer - dt);
    if (timer <= 0 && temp < RESTART_TEMP) status = 'running';
  } else if (temp >= SHUTDOWN_TEMP) {
    status = 'shutdown';
    timer = d.restartDelay;
    shutdowns += 1;
  } else {
    status = d.heatFactor < 1 ? 'throttled' : 'running';
  }
  if (temp < AMBIENT) temp = AMBIENT;

  const earned = d.income * dt;
  return {
    ...state,
    rngState: rng.state,
    money: state.money + earned,
    totalEarned: state.totalEarned + earned,
    gameTime: state.gameTime + dt,
    machine: { ...m, temp, status, shutdownTimer: timer },
    stats: { ...state.stats, shutdowns },
  };
}

/** Run `seconds` of game time in chunks of `chunk` seconds. Used for offline catch-up and tests. */
export function advance(state: GameState, seconds: number, rng: Rng, chunk = DT): GameState {
  let s = state;
  let left = seconds;
  while (left > 1e-9) {
    const dt = Math.min(chunk, left);
    s = step(s, dt, rng);
    left -= dt;
  }
  return s;
}
