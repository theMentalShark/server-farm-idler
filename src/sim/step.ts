import {
  AMBIENT, BASE_POWER_PRICE, DRIFT_INTERVAL, DT, EVENT_GAP_MAX, EVENT_GAP_MIN, EVENT_WARNING, RESTART_TEMP,
  SHUTDOWN_TEMP, TAU,
} from '../data/constants';
import { EVENTS, getEvent } from '../data/events';
import { JOBS } from '../data/jobs';
import type { Rng } from '../util/rng';
import { rescue } from './apply';
import { deriveEach, fleetOf } from './derive';
import type { Derived, Machine } from './types';
import { yearOf } from './effects';
import type { GameState } from './types';

export interface StepOptions {
  /** Offline catch-up: money and reputation flow, but the calendar, market and events stand still. */
  offline?: boolean;
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** Pure: advances the game by dt seconds. Same state + dt + rng gives the same result. */
export function step(state: GameState, dt: number, rng: Rng, opts: StepOptions = {}): GameState {
  const each = deriveEach(state, opts.offline === true);
  const d = fleetOf(each);
  if (each.every((e) => e.missing)) {
    // With nothing runnable and nothing left to build one from, a salvaged starter set arrives.
    const saved = rescue(state);
    if (saved !== state) return step(saved, dt, rng, opts);
  }
  let shutdowns = state.stats.shutdowns;
  const k = 1 - Math.exp(-dt / TAU);
  const heat = (m: Machine, e: Derived): Machine => {
    let temp = m.temp + (e.equilibriumTemp - m.temp) * k;
    let status = m.status;
    let timer = m.shutdownTimer;
    if (m.status === 'shutdown') {
      timer = Math.max(0, timer - dt);
      if (timer <= 0 && temp < RESTART_TEMP) status = 'running';
    } else if (temp >= SHUTDOWN_TEMP) {
      status = 'shutdown';
      timer = e.restartDelay;
      shutdowns += 1;
    } else {
      status = e.heatFactor < 1 ? 'throttled' : 'running';
    }
    if (temp < AMBIENT) temp = AMBIENT;
    return { ...m, temp, status, shutdownTimer: timer };
  };
  const machine = heat(state.machine, each[0]);
  const others = state.others.map((m, i) => heat(m, each[i + 1]));

  let next: GameState = {
    ...state,
    rngState: rng.state,
    // Unpaid bills are not carried as debt yet; money bottoms out at zero.
    money: Math.max(0, state.money + (d.income - d.bills.total) * dt),
    totalEarned: state.totalEarned + d.income * dt,
    reputation: state.reputation + d.repRate * dt,
    gameTime: state.gameTime + dt,
    machine,
    others,
    stats: { ...state.stats, shutdowns },
  };
  if (!opts.offline) next = tickWorld(next, dt, rng);
  return next;
}

/** Calendar, market drift and events. Only runs while the game is open. */
function tickWorld(state: GameState, dt: number, rng: Rng): GameState {
  const calendar = state.calendar + dt;
  let market = state.market;
  let events = state.events;

  if (calendar >= market.nextDriftAt) {
    const priceMul = { ...market.priceMul };
    let powerPrice = market.powerPrice;
    let nextDriftAt = market.nextDriftAt;
    for (let n = 0; calendar >= nextDriftAt && n < 50; n++) {
      for (const j of JOBS) priceMul[j.id] = clamp(priceMul[j.id] + (1 - priceMul[j.id]) * 0.08 + (rng.next() - 0.5) * 0.12, 0.6, 1.6);
      powerPrice = clamp(powerPrice + (BASE_POWER_PRICE - powerPrice) * 0.08 + (rng.next() - 0.5) * 0.012, 0.08, 0.15);
      nextDriftAt += DRIFT_INTERVAL;
    }
    market = { ...market, priceMul, powerPrice, nextDriftAt };
  }

  const startEvent = (id: string, history: typeof events.history) => {
    const def = getEvent(id);
    events = { ...events, active: { id, endsAt: calendar + def.duration }, pending: null, history: [...history, { id, at: calendar }].slice(-12) };
  };

  if (events.active && calendar >= events.active.endsAt) {
    events = { ...events, active: null, nextAt: calendar + EVENT_GAP_MIN + rng.next() * (EVENT_GAP_MAX - EVENT_GAP_MIN) };
  }
  if (events.pending && calendar >= events.pending.startsAt) startEvent(events.pending.id, events.history);
  if (!events.active && !events.pending && calendar >= events.nextAt) {
    const year = yearOf({ ...state, calendar });
    const last = events.history[events.history.length - 1]?.id;
    const pool = EVENTS.filter((e) => year >= e.fromYear && e.id !== last);
    if (pool.length > 0) {
      const def = pool[Math.floor(rng.next() * pool.length)];
      if (def.warning) events = { ...events, pending: { id: def.id, startsAt: calendar + EVENT_WARNING } };
      else startEvent(def.id, events.history);
    }
  }
  return { ...state, calendar, market, events, rngState: rng.state };
}

/** Run `seconds` of game time in chunks of `chunk` seconds. Used for offline catch-up and tests. */
export function advance(state: GameState, seconds: number, rng: Rng, chunk = DT, opts: StepOptions = {}): GameState {
  let s = state;
  let left = seconds;
  while (left > 1e-9) {
    const dt = Math.min(chunk, left);
    s = step(s, dt, rng, opts);
    left -= dt;
  }
  return s;
}
