import { computed, signal } from '@preact/signals';
import { DT, OFFLINE_CAP_SEC, OFFLINE_CHUNK } from '../data/constants';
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
  game.value = { ...game.value, lastSavedAt: Date.now() };
  void saveGame(game.value);
}

function frame(ts: number): void {
  const dt = (ts - last) / 1000;
  last = ts;
  if (dt > 2) {
    // The tab was hidden or the device was busy: catch up in coarse chunks.
    const before = game.value;
    const counted = Math.min(dt, OFFLINE_CAP_SEC);
    const after = advance(before, counted, rng, OFFLINE_CHUNK);
    game.value = after;
    if (dt > 30) {
      away.value = {
        seconds: dt, counted, capped: dt > OFFLINE_CAP_SEC, earned: after.totalEarned - before.totalEarned,
        shutdowns: after.stats.shutdowns - before.stats.shutdowns, tierEnded: after.machine.status === 'shutdown',
      };
    }
  } else {
    acc += dt;
    let s = game.value;
    let n = 0;
    while (acc >= DT && n < 20) {
      s = step(s, DT, rng);
      acc -= DT;
      n++;
    }
    if (n > 0) game.value = s;
  }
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
  requestAnimationFrame(frame);
  setInterval(persist, 10_000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') persist();
    else last = performance.now() - (Date.now() - game.value.lastSavedAt);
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
    persist,
    /** Save as if the app was closed `sec` seconds ago, then stop saving. */
    async backdateSave(sec: number) {
      frozen = true;
      await saveGame({ ...game.value, lastSavedAt: Date.now() - sec * 1000 });
    },
  };
}
