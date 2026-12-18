import { getTier, nextTier, type TierDef } from '../data/tiers';
import { getJob } from '../data/jobs';
import { getUpgrade, UPGRADES } from '../data/upgrades';
import { activeEffects, jobLockReason, yearOf } from './effects';
import { newMachine, clampClock } from './state';
import type { Action, GameState, Result, SlotId, UpgradeId } from './types';

export function upgradeCost(state: GameState, id: UpgradeId): number {
  const t = getTier(state.machine.tierId);
  const u = getUpgrade(id);
  const mul = u.hardware ? activeEffects(state).costMul : 1;
  return u.baseCost * t.costScale * Math.pow(u.growth, state.machine.owned[id]) * mul;
}

export function slotCost(state: GameState, slot: SlotId): number {
  const t = getTier(state.machine.tierId);
  return t.slotCosts[slot] * t.costScale * activeEffects(state).costMul;
}

export function tierPrice(state: GameState, t: TierDef): number {
  return t.price * activeEffects(state).costMul;
}

export function tierLockReason(state: GameState, t: TierDef): string | null {
  return yearOf(state) < t.unlockYear ? `Available from ${t.unlockYear}.` : null;
}

export function upgradeMax(state: GameState, id: UpgradeId): number {
  return getUpgrade(id).max(getTier(state.machine.tierId));
}

export function isMaxed(state: GameState, id: UpgradeId): boolean {
  return state.machine.owned[id] >= upgradeMax(state, id);
}

export function isLocked(state: GameState, id: UpgradeId): boolean {
  const slot = getUpgrade(id).slot;
  return slot !== undefined && !state.machine.unlocked[slot];
}

function fail(state: GameState, reason: string): Result<GameState> {
  return { ok: false, reason, state };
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
    case 'unlockSlot': {
      if (m.unlocked[action.slot]) return fail(state, 'Already unlocked.');
      const cost = slotCost(state, action.slot);
      if (state.money < cost) return fail(state, 'Not enough money.');
      return {
        ok: true,
        state: {
          ...state,
          money: state.money - cost,
          machine: { ...m, unlocked: { ...m.unlocked, [action.slot]: true } },
          stats: { ...state.stats, purchases: state.stats.purchases + 1 },
        },
      };
    }
    case 'buyUpgrade': {
      if (!UPGRADES.some((u) => u.id === action.id)) return fail(state, 'Unknown upgrade.');
      if (isLocked(state, action.id)) return fail(state, 'Unlock its slot first.');
      if (isMaxed(state, action.id)) return fail(state, 'Fully upgraded.');
      const cost = upgradeCost(state, action.id);
      if (state.money < cost) return fail(state, 'Not enough money.');
      return {
        ok: true,
        state: {
          ...state,
          money: state.money - cost,
          machine: { ...m, owned: { ...m.owned, [action.id]: m.owned[action.id] + 1 } },
          stats: { ...state.stats, purchases: state.stats.purchases + 1 },
        },
      };
    }
    case 'buyTier': {
      const next = nextTier(m.tierId);
      if (!next) return fail(state, 'No higher tier available yet.');
      const lock = tierLockReason(state, next);
      if (lock) return fail(state, lock);
      const price = tierPrice(state, next);
      if (state.money < price) return fail(state, 'Not enough money.');
      const fresh = newMachine(next.id, m.owned.fastRestart);
      fresh.clock = m.clock;
      return {
        ok: true,
        state: {
          ...state,
          money: state.money - price,
          machine: fresh,
          stats: { ...state.stats, purchases: state.stats.purchases + 1, tierUps: state.stats.tierUps + 1 },
        },
      };
    }
  }
}
