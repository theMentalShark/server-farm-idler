import { apply, newGame, perJob, steadyState } from '../src/sim';
import type { GameState } from '../src/sim';
import { JOBS, type JobId } from '../src/data/jobs';

/** A state with the named parts bought and installed in order, set far enough in that every job is unlocked. */
export function withParts(ids: string[], over: Partial<GameState> = {}): GameState {
  const { money, calendar, ...rest } = over;
  const room = ids.includes('case-rack') ? 'garage' : ids.includes('case-2u') ? 'room' : 'closet';
  let s: GameState = { ...newGame(1), money: 1e12, calendar: calendar ?? 20 * 540, reputation: 1000, room: 'garage', ...rest };
  if (!over.room) s = { ...s, room: 'garage' };
  for (const id of ids) {
    const r = apply(s, { type: 'buy', def: id });
    if (!r.ok) throw new Error(`${id}: ${r.reason}`);
    s = r.state;
  }
  return { ...s, room: over.room ?? room, money: money ?? 1000, calendar: calendar ?? 20 * 540 };
}

const BASE = ['case-atx', 'board-atx-g0'];
export const atx = (extra: string[]) => [...BASE, ...extra];

/** A modest, working ATX web server with two fans. */
export const STOCK = atx(['cpu-std-g0', 'ram-m-g0', 'ram-m-g0', 'psu-mid-g0', 'cooler-tower-g0', 'fan-g0', 'fan-g0']);
/** The cheapest computer that boots. */
export const CHEAPEST = ['case-itx', 'board-itx-g0', 'cpu-lite-g0', 'ram-s-g0', 'psu-small-g0', 'cooler-low-g0'];

export function bestSingleJob(s: GameState): JobId {
  let best: JobId = 'web';
  let bestV = -Infinity;
  for (const j of JOBS) {
    if (j.price === 0) continue;
    const st = { ...s, jobs: { ...perJob(0), [j.id]: 1 } };
    const v = steadyState(st, st.machine, 1).income;
    if (v > bestV) { bestV = v; best = j.id; }
  }
  return best;
}

export const ranking = (s: GameState) =>
  JOBS.filter((j) => j.price > 0)
    .map((j) => [j.id, steadyState({ ...s, jobs: { ...perJob(0), [j.id]: 1 } }, s.machine, 1).income] as const)
    .sort((x, y) => y[1] - x[1])
    .map(([id]) => id)
    .join('>');

export const during = (s: GameState, id: string): GameState => ({ ...s, events: { ...s.events, active: { id, endsAt: 1e9 } } });

/** Settings that keep the CPUs busy all the time (heavy demand on a compute-bound job), so power and heat are at their worst. */
export const HOT = { marketing: 30, jobs: { ...perJob(0), security: 1 } } as Partial<GameState>;
