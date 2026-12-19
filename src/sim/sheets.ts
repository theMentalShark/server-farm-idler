import { getPart } from '../data/parts';
import { ROOMS, type RoomDef } from '../data/rooms';
import { availableRoom, ownedParts, partPrice, usedByOthers } from './apply';
import { bootReason, planBuild } from './build';
import { derive, steadyState } from './derive';
import type { Bills, Build, Derived, GameState, Machine, Sheet } from './types';

export interface SheetPreview {
  build: Build;
  /** Parts on the sheet that do not fit, with the reason. */
  problems: { def: string; why: string }[];
  /** What the computer still needs to boot, or null. */
  missing: string | null;
  ready: boolean;
  /** Price of every part at today's prices. */
  total: number;
  /** What you would actually pay: parts you already own (installed or in storage) are reused. */
  buyCost: number;
  reused: number;
  /** A bigger room is needed first, when the case is too big for the one you rent. */
  roomNeeded: RoomDef | null;
  income: number;
  bills: Bills;
  net: number;
  powerW: number;
  psuW: number;
  tempC: number;
  shutdown: boolean;
  bottleneck: Derived['bottleneck'];
  utilisation: Derived['utilisation'];
  reason: string;
}

/** Everything a build sheet shows, without buying a thing. Uses the current job mix, market and events. */
export function previewSheet(state: GameState, sheet: Sheet): SheetPreview {
  const { build, problems } = planBuild(state, sheet.parts);
  const missing = bootReason(build);
  const machine: Machine = { id: state.machine.id, build, clock: 1, temp: 25, status: 'running', shutdownTimer: 0 };
  let total = 0;
  let buyCost = 0;
  let reused = 0;
  const pool = new Map<string, number>();
  for (const p of ownedParts(state)) pool.set(p.def, (pool.get(p.def) ?? 0) + 1);
  for (const id of sheet.parts) {
    const price = partPrice(state, getPart(id));
    total += price;
    const have = pool.get(id) ?? 0;
    if (have > 0) { pool.set(id, have - 1); reused++; } else buyCost += price;
  }
  const kase = build.case ? getPart(build.case.def) : null;
  const roomNeeded = kase && kase.size! > availableRoom(state) ? ROOMS.filter((r) => r.capacity >= kase.size! + usedByOthers(state)).sort((a, b) => a.capacity - b.capacity)[0] ?? null : null;
  const base = { build, problems, missing, ready: missing === null, total, buyCost, reused, roomNeeded };
  if (missing) {
    const zero: Bills = { power: 0, space: 0, bandwidth: 0, staff: 0, total: 0 };
    return { ...base, income: 0, bills: zero, net: 0, powerW: 0, psuW: 0, tempC: 25, shutdown: false, bottleneck: 'demand', utilisation: { demand: 0, network: 0, memory: 0, compute: 0, disk: 0 }, reason: missing };
  }
  const ss = steadyState({ ...state, machine }, machine, 1);
  const d = derive({ ...state, machine: { ...machine, temp: Math.min(ss.temp, 89.9) } });
  return {
    ...base, income: d.income, bills: d.bills, net: d.net, powerW: d.powerDraw, psuW: d.psuW, tempC: ss.temp, shutdown: ss.shutdown,
    bottleneck: d.bottleneck, utilisation: d.utilisation, reason: d.reason,
  };
}
