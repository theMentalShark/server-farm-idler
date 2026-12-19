import { UPGRADES, getUpgrade } from '../data/upgrades';
import { PARTS, getPart, yearLabel, type PartDef } from '../data/parts';
import { ROOMS, getRoom } from '../data/rooms';
import { getJob } from '../data/jobs';
import { activeEffects, jobLockReason, yearOf } from './effects';
import { GEN_SCALE_OF, STARTER_COST, STARTER_IDS, buildParts, emptyBuild, installReason, place, planBuild, reconcile, replacedBy, resaleValue, take } from './build';
import { KIND_ORDER } from '../data/parts';
import { clampClock } from './state';
import type { Action, GameState, Part, Result, UpgradeId } from './types';

export const MAX_SHEETS = 12;
export const MAX_SHEET_PARTS = 40;

export const hardwareCostMul = (state: GameState) => activeEffects(state).costMul;

/** What a part costs right now (chip shortages and the like apply). */
export function partPrice(state: GameState, def: PartDef): number {
  return def.price * hardwareCostMul(state);
}

export function partLockReason(state: GameState, def: PartDef): string | null {
  return yearOf(state) < def.year ? `Available from ${yearLabel(def.year)}.` : null;
}

export function upgradeLevel(state: GameState, id: UpgradeId): number {
  return id === 'marketing' ? state.marketing : state.restart;
}

export function upgradeCost(state: GameState, id: UpgradeId): number {
  const u = getUpgrade(id);
  return u.baseCost * GEN_SCALE_OF(state.gen) * Math.pow(u.growth, upgradeLevel(state, id));
}

export function isMaxed(state: GameState, id: UpgradeId): boolean {
  return upgradeLevel(state, id) >= getUpgrade(id).max;
}

export function findPart(state: GameState, iid: number): { part: Part; installed: boolean } | null {
  const inst = buildParts(state.machine.build).find((p) => p.iid === iid);
  if (inst) return { part: inst, installed: true };
  const inv = state.inventory.find((p) => p.iid === iid);
  return inv ? { part: inv, installed: false } : null;
}

export const roomCapacity = (state: GameState) => getRoom(state.room).capacity;

/** Every part the player owns, installed or not. */
export const ownedParts = (state: GameState): Part[] => [...buildParts(state.machine.build), ...state.inventory];

/** Whether this part could be installed right now, and why not. */
export function canInstall(state: GameState, def: PartDef): string | null {
  return installReason(state.machine.build, def, roomCapacity(state));
}

function fail(state: GameState, reason: string): Result<GameState> {
  return { ok: false, reason, state };
}

/** Removes a part from wherever it is. Parts that no longer fit go to storage. */
function detach(state: GameState, iid: number): GameState {
  const m = state.machine;
  const built = reconcile(take(m.build, iid), roomCapacity(state));
  return coolIfDismantled(state, {
    ...state,
    inventory: [...state.inventory.filter((p) => p.iid !== iid), ...built.evicted],
    machine: { ...m, build: built.build },
  });
}

/** Installs a part into the build. The caller has already checked installReason. */
const powered = (s: GameState) => s.machine.build.case !== null && s.machine.build.board !== null && s.machine.build.cpus.length > 0 && s.machine.build.ram.length > 0 && s.machine.build.psu !== null && s.machine.build.cooler !== null;

/** A machine that is taken apart cools to room temperature and comes back up fresh. */
function coolIfDismantled(before: GameState, after: GameState): GameState {
  if (powered(before) && !powered(after)) return { ...after, machine: { ...after.machine, temp: 25, status: 'running', shutdownTimer: 0 } };
  return after;
}

function installPart(state: GameState, part: Part): GameState {
  const def = getPart(part.def);
  const placed = place(state.machine.build, part);
  const built = reconcile(placed.build, roomCapacity(state));
  let next: GameState = {
    ...state,
    inventory: [...state.inventory.filter((p) => p.iid !== part.iid), ...(placed.displaced ? [placed.displaced] : []), ...built.evicted],
    machine: { ...state.machine, build: built.build },
  };
  // Customers stay with you across generations; only the price of more marketing follows the new scale.
  if (def.kind === 'board' && def.gen !== state.gen) next = { ...next, gen: def.gen };
  return next;
}

/** The only way the player changes the game. Illegal actions leave state unchanged. */
export function apply(state: GameState, action: Action): Result<GameState> {
  const m = state.machine;
  switch (action.type) {
    case 'setClock':
      if (!Number.isFinite(action.clock)) return fail(state, 'Invalid clock.');
      return { ok: true, state: { ...state, machine: { ...m, clock: clampClock(action.clock) } } };
    case 'setJob': {
      if (!Number.isFinite(action.weight)) return fail(state, 'Invalid share.');
      const lock = jobLockReason(state, getJob(action.job));
      if (lock) return fail(state, lock);
      return { ok: true, state: { ...state, jobs: { ...state.jobs, [action.job]: Math.min(1, Math.max(0, action.weight)) } } };
    }
    case 'rentRoom': {
      const room = ROOMS.find((r) => r.id === action.room);
      if (!room) return fail(state, 'Unknown room.');
      if (room.id === state.room) return fail(state, 'You are already renting that.');
      if (yearOf(state) < room.year) return fail(state, `Available from ${yearLabel(room.year)}.`);
      const c = m.build.case ? getPart(m.build.case.def) : null;
      if (c && c.size! > room.capacity) return fail(state, `Your ${c.name} needs ${c.size} units and the ${room.name.toLowerCase()} holds ${room.capacity}.`);
      return { ok: true, state: reconcileState({ ...state, room: room.id }) };
    }
    case 'buyUpgrade': {
      if (!UPGRADES.some((u) => u.id === action.id)) return fail(state, 'Unknown upgrade.');
      if (isMaxed(state, action.id)) return fail(state, 'Fully upgraded.');
      const cost = upgradeCost(state, action.id);
      if (state.money < cost) return fail(state, 'Not enough money.');
      const next = { ...state, money: state.money - cost, stats: { ...state.stats, purchases: state.stats.purchases + 1 } };
      return { ok: true, state: action.id === 'marketing' ? { ...next, marketing: state.marketing + 1 } : { ...next, restart: state.restart + 1 } };
    }
    case 'install': {
      const f = state.inventory.find((p) => p.iid === action.iid);
      if (!f) return fail(state, 'That part is not in storage.');
      const why = canInstall(state, getPart(f.def));
      if (why) return fail(state, why);
      return { ok: true, state: installPart(state, f) };
    }
    case 'uninstall': {
      const f = findPart(state, action.iid);
      if (!f || !f.installed) return fail(state, 'That part is not installed.');
      return { ok: true, state: detach(state, action.iid) };
    }
    case 'sell': {
      const f = findPart(state, action.iid);
      if (!f) return fail(state, 'You do not own that part.');
      const gain = resaleValue(state, f.part);
      return { ok: true, state: { ...detach(state, action.iid), money: state.money + gain, stats: { ...state.stats, sales: state.stats.sales + 1 } } };
    }
    case 'buy': {
      const def = PARTS.find((p) => p.id === action.def);
      if (!def) return fail(state, 'Unknown part.');
      const lock = partLockReason(state, def);
      if (lock) return fail(state, lock);
      let s = state;
      let gain = 0;
      if (action.replace !== undefined) {
        const old = findPart(state, action.replace);
        if (!old) return fail(state, 'The part to replace is not yours.');
        gain = resaleValue(state, old.part);
        s = { ...detach(state, action.replace), stats: { ...state.stats, sales: state.stats.sales + 1 } };
      }
      const why = canInstall(s, def);
      if (why) return fail(state, why);
      const price = partPrice(state, def);
      if (state.money + gain < price) return fail(state, 'Not enough money.');
      const part: Part = { iid: s.nextIid, def: def.id, paid: price, at: s.calendar };
      s = { ...s, money: s.money + gain - price, nextIid: s.nextIid + 1, stats: { ...s.stats, purchases: s.stats.purchases + 1 } };
      return { ok: true, state: installPart(s, part) };
    }
    case 'sheetNew': {
      if (state.sheets.length >= MAX_SHEETS) return fail(state, `You can keep ${MAX_SHEETS} build sheets. Delete one first.`);
      const name = action.name.trim().slice(0, 30) || 'New build';
      const parts = action.parts ?? [];
      if (parts.length > MAX_SHEET_PARTS || parts.some((p) => !PARTS.some((d) => d.id === p))) return fail(state, 'That sheet has parts that do not exist.');
      return { ok: true, state: { ...state, sheets: [...state.sheets, { id: state.nextSheet, name, parts: [...parts] }], nextSheet: state.nextSheet + 1 } };
    }
    case 'sheetRename': {
      if (!state.sheets.some((x) => x.id === action.id)) return fail(state, 'No such sheet.');
      const name = action.name.trim().slice(0, 30);
      if (!name) return fail(state, 'A sheet needs a name.');
      return { ok: true, state: { ...state, sheets: state.sheets.map((x) => (x.id === action.id ? { ...x, name } : x)) } };
    }
    case 'sheetDelete':
      if (!state.sheets.some((x) => x.id === action.id)) return fail(state, 'No such sheet.');
      return { ok: true, state: { ...state, sheets: state.sheets.filter((x) => x.id !== action.id) } };
    case 'sheetAdd': {
      const sh = state.sheets.find((x) => x.id === action.id);
      if (!sh) return fail(state, 'No such sheet.');
      const def = PARTS.find((p) => p.id === action.def);
      if (!def) return fail(state, 'Unknown part.');
      if (sh.parts.length >= MAX_SHEET_PARTS) return fail(state, 'That sheet is full.');
      const lock = partLockReason(state, def);
      if (lock) return fail(state, lock);
      const plan = planBuild(state, [...sh.parts, def.id]);
      const problem = plan.problems.filter((p) => p.def === def.id).pop() ?? plan.problems[plan.problems.length - 1];
      if (plan.problems.length > planBuild(state, sh.parts).problems.length && problem) return fail(state, problem.why);
      return { ok: true, state: { ...state, sheets: state.sheets.map((x) => (x.id === action.id ? { ...x, parts: [...x.parts, def.id] } : x)) } };
    }
    case 'sheetRemove': {
      const sh = state.sheets.find((x) => x.id === action.id);
      if (!sh || action.index < 0 || action.index >= sh.parts.length) return fail(state, 'No such part on that sheet.');
      return { ok: true, state: { ...state, sheets: state.sheets.map((x) => (x.id === action.id ? { ...x, parts: x.parts.filter((_, i) => i !== action.index) } : x)) } };
    }
    case 'sheetBuild': {
      const sh = state.sheets.find((x) => x.id === action.id);
      if (!sh) return fail(state, 'No such sheet.');
      if (sh.parts.length === 0) return fail(state, 'That sheet is empty.');
      const plan = planBuild(state, sh.parts);
      if (plan.problems.length > 0) return fail(state, plan.problems[0].why);
      // Take the current machine apart (the parts go to storage and are reused first), then build the sheet.
      let s: GameState = coolIfDismantled(state, { ...state, inventory: [...state.inventory, ...buildParts(state.machine.build)], machine: { ...state.machine, build: emptyBuild() } });
      const order = (id: string) => KIND_ORDER.indexOf(getPart(id).kind);
      for (const id of [...sh.parts].sort((a, b) => order(a) - order(b))) {
        const def = getPart(id);
        const stored = s.inventory.find((p) => p.def === id);
        if (stored) {
          const why = canInstall(s, def);
          if (why) return fail(state, `${def.name}: ${why}`);
          s = installPart(s, stored);
        } else {
          const r = apply(s, { type: 'buy', def: id });
          if (!r.ok) return fail(state, `${def.name}: ${r.reason}`);
          s = r.state;
        }
      }
      return { ok: true, state: s };
    }
  }
}

function reconcileState(state: GameState): GameState {
  const built = reconcile(state.machine.build, roomCapacity(state));
  return { ...state, inventory: [...state.inventory, ...built.evicted], machine: { ...state.machine, build: built.build } };
}

/** What the replaced part (if any) would sell for, so the UI can show the net cost of a swap. */
export function swapTarget(state: GameState, def: PartDef): Part | null {
  return replacedBy(state.machine.build, def);
}

/**
 * Safety net against a dead end: if there is no working computer and everything the player owns,
 * sold, could not pay for the cheapest one, a salvaged starter set arrives free (worth nothing at resale).
 */
export function rescue(state: GameState): GameState {
  const total = state.money + ownedParts(state).reduce((a, p) => a + resaleValue(state, p), 0);
  if (total >= STARTER_COST) return state;
  const parts: Part[] = STARTER_IDS.map((id, i) => ({ iid: state.nextIid + i, def: id, paid: 0, at: state.calendar }));
  let s: GameState = { ...state, nextIid: state.nextIid + parts.length, room: 'closet', inventory: [], machine: { ...state.machine, build: emptyBuild() } };
  for (const p of parts) s = installPart(s, p);
  return { ...s, gen: 0, marketing: 0, stats: { ...s.stats, rescues: s.stats.rescues + 1 } };
}
