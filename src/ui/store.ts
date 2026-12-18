import { computed, signal } from '@preact/signals';
import { DT, OFFLINE_CAP_SEC } from '../data/constants';
import { advance, apply, derive, newGame, step } from '../sim';
import type { Action, GameState } from '../sim';
import { catchUp, type AwaySummary } from '../save/offline';
import { exportString, importString } from '../save/save';
import { loadGame, saveGame, wipeGame } from '../save/store';
import { createRng } from '../util/rng';

export const game = signal<GameState>(newGame(1));
export const derived = computed(() => derive(game.value));
export const away = signal<AwaySummary | null>(null);
export const toast = signal('');
export const ready = signal(false);

let rng = createRng(1);
let acc = 0;
let last = 0;
let started = false;
let lastWall = Date.now(); // wall-clock time the state was last brought up to date

let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function showToast(text: string): void {
  toast.value = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toast.value = ''), 2500);
}

export function dispatch(action: Action): boolean {
  const r = apply(game.value, action);
  if (r.ok) game.value = r.state;
  else showToast(r.reason);
  return r.ok;
}

let frozen = false; // debug only: stops saves so tests can fake time away

function persist(): void {
  if (frozen) return;
  // The state is current as of the last frame, so that is the time to record. Stamping
  // "now" while the tab is hidden would throw away the hidden time.
  game.value = { ...game.value, lastSavedAt: lastWall };
  void saveGame(game.value);
}

/** Bring the game up to date after time passed without frames (hidden tab, sleep, busy device). */
function catchUpTo(now: number): void {
  const r = catchUp(game.value, now, OFFLINE_CAP_SEC, lastWall);
  game.value = { ...r.state, lastSavedAt: game.value.lastSavedAt };
  rng = createRng(game.value.rngState);
  if (r.summary.seconds > 30) away.value = r.summary;
  acc = 0;
}

function frame(ts: number): void {
  const dt = (ts - last) / 1000;
  last = ts;
  const wall = Date.now();
  if ((wall - lastWall) / 1000 > 2) {
    catchUpTo(wall);
  } else {
    acc += Math.min(dt, 2);
    let s = game.value;
    let n = 0;
    while (acc >= DT && n < 20) {
      s = step(s, DT, rng);
      acc -= DT;
      n++;
    }
    if (n > 0) game.value = s;
  }
  lastWall = wall;
  requestAnimationFrame(frame);
}

export async function init(): Promise<void> {
  if (started) return;
  started = true;
  let state = await loadGame();
  if (state) {
    const r = catchUp(state, Date.now());
    state = r.state;
    if (r.summary.counted >= 30) away.value = r.summary;
  } else {
    state = { ...newGame(Date.now() % 2147483647), lastSavedAt: Date.now() };
  }
  game.value = state;
  rng = createRng(state.rngState);
  ready.value = true;
  last = performance.now();
  lastWall = Date.now();
  requestAnimationFrame(frame);
  setInterval(persist, 10_000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') persist();
  });
  window.addEventListener('pagehide', persist);
  if (new URLSearchParams(location.search).has('debug')) installDebug();
}

export async function makeExport(): Promise<string> {
  return exportString(game.value);
}

export async function doImport(text: string): Promise<string | null> {
  const r = await importString(text);
  if (!r.ok) return r.error;
  game.value = { ...r.state, lastSavedAt: Date.now() };
  rng = createRng(game.value.rngState);
  await saveGame(game.value);
  return null;
}

export async function resetGame(): Promise<void> {
  await wipeGame();
  game.value = { ...newGame(Date.now() % 2147483647), lastSavedAt: Date.now() };
  rng = createRng(game.value.rngState);
  await saveGame(game.value);
}

/** Test hooks, only present with ?debug in the address. */
function installDebug(): void {
  (window as unknown as Record<string, unknown>).__sfi = {
    get state() { return game.value; },
    advance(sec: number) { game.value = advance(game.value, sec, rng, 0.1); },
    setMoney(n: number) { game.value = { ...game.value, money: n }; },
    act(a: Action) { const r = apply(game.value, a); if (r.ok) game.value = r.state; return r.ok ? null : r.reason; },
    persist,
    /** Save as if the app was closed `sec` seconds ago, then stop saving. */
    async backdateSave(sec: number) {
      frozen = true;
      await saveGame({ ...game.value, lastSavedAt: Date.now() - sec * 1000 });
    },
  };
}
