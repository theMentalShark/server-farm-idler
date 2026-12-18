import { del, get, set } from 'idb-keyval';
import { deserialize, serialize } from './save';
import type { GameState } from '../sim/types';

const KEY = 'sfi-save';
const BACKUP = 'sfi-save-prev';

/** Writes the current save, keeping the previous one as a backup. */
export async function saveGame(state: GameState): Promise<void> {
  const prev = await get<string>(KEY);
  if (prev) await set(BACKUP, prev);
  await set(KEY, serialize(state));
}

/** Loads the save, falling back to the backup if the main one is damaged. */
export async function loadGame(): Promise<GameState | null> {
  for (const key of [KEY, BACKUP]) {
    const text = await get<string>(key);
    if (!text) continue;
    const r = deserialize(text);
    if (r.ok) return r.state;
  }
  return null;
}

export async function wipeGame(): Promise<void> {
  await del(KEY);
  await del(BACKUP);
}
