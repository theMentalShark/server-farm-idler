import { type PartDef } from '../data/parts';
import { apply, canInstall, partLockReason, partPrice, swapTarget } from './apply';
import { buildParts, resaleValue } from './build';
import { getPart } from '../data/parts';
import { steadyState } from './derive';
import type { GameState, Machine, Part } from './types';

export function settledNet(s: GameState, m: Machine = s.machine): number {
  const ss = steadyState(s, m, m.clock);
  return ss.shutdown ? -ss.bills.total : ss.net;
}

export interface PartPreview {
  def: PartDef;
  price: number;
  lock: string | null;
  /** Why it cannot go in now (null if it can). Evaluated after any replacement. */
  problem: string | null;
  /** Installed parts of this kind the player may sell to make room (one for single-slot kinds). */
  replaceOptions: Part[];
  /** The part that would be replaced if nothing is chosen (single-slot kinds go to storage). */
  displaced: Part | null;
  /** Net income change per second once settled, if installed in the default way. */
  incomeDelta: number;
  affordable: boolean;
}

const SINGLE = new Set(['case', 'board', 'psu', 'cooler']);

/** What the shop shows for a part: whether it fits, what it would replace and what it changes. */
export function previewPart(s: GameState, def: PartDef, replaceIid?: number): PartPreview {
  const lock = partLockReason(s, def);
  const price = partPrice(s, def);
  const installed = buildParts(s.machine.build).filter((p) => getPart(p.def).kind === def.kind);
  const direct = canInstall(s, def);
  const displaced = swapTarget(s, def);
  const replaceOptions = SINGLE.has(def.kind) ? installed : direct && installed.length > 0 ? installed : [];
  const target = replaceIid ?? (direct && installed.length > 0 && !SINGLE.has(def.kind) ? installed[0].iid : undefined);
  const rich = { ...s, money: 1e15 };
  const after = apply(rich, { type: 'buy', def: def.id, replace: target });
  const problem = after.ok ? null : (target === undefined ? direct : after.reason);
  const gain = target !== undefined ? (() => { const f = installed.find((p) => p.iid === target); return f ? resaleValue(s, f) : 0; })() : 0;
  return {
    def, price, lock, problem, replaceOptions, displaced,
    incomeDelta: after.ok ? settledNet(after.state) - settledNet(s) : 0,
    affordable: !lock && s.money + gain >= price,
  };
}
