import { getUpgrade } from '../data/upgrades';
import { nextTier, getTier, type TierDef } from '../data/tiers';
import { isLocked, isMaxed, slotCost, tierLockReason, tierPrice, upgradeCost } from './apply';
import { steadyState } from './derive';
import { newMachine } from './state';
import type { GameState, Machine, SlotId, UpgradeId } from './types';

export interface UpgradePreview {
  id: UpgradeId;
  name: string;
  blurb: string;
  owned: number;
  max: number;
  cost: number;
  locked: boolean;
  slot?: SlotId;
  slotCost: number;
  maxed: boolean;
  /** Net income change per second once settled, at the current clock setting. */
  incomeDelta: number;
  affordable: boolean;
}

function settledNet(s: GameState, m: Machine = s.machine): number {
  const ss = steadyState(s, m, m.clock);
  return ss.shutdown ? -ss.bills.total : ss.net;
}

/** What the player sees before buying: cost, slot price and the settled income change. */
export function previewUpgrade(s: GameState, id: UpgradeId): UpgradePreview {
  const u = getUpgrade(id);
  const tier = getTier(s.machine.tierId);
  const locked = isLocked(s, id);
  const maxed = isMaxed(s, id);
  const hypo: Machine = {
    ...s.machine,
    owned: { ...s.machine.owned, [id]: s.machine.owned[id] + 1 },
    unlocked: { ...s.machine.unlocked, ...(u.slot ? { [u.slot]: true } : {}) },
  };
  const cost = upgradeCost(s, id);
  return {
    id, name: u.name, blurb: u.blurb, owned: s.machine.owned[id], max: u.max(tier), cost, locked, slot: u.slot,
    slotCost: u.slot ? slotCost(s, u.slot) : 0, maxed,
    incomeDelta: maxed ? 0 : settledNet(s, hypo) - settledNet(s),
    affordable: !maxed && !locked && s.money >= cost,
  };
}

export interface TierPreview {
  tier: TierDef;
  price: number;
  affordable: boolean;
  /** Settled net income of the new tier's stock machine at the current clock. */
  stockIncome: number;
  lockedReason: string | null;
}

export function previewNextTier(s: GameState): TierPreview | null {
  const t = nextTier(s.machine.tierId);
  if (!t) return null;
  const fresh = newMachine(t.id, s.machine.owned.fastRestart);
  fresh.clock = s.machine.clock;
  const price = tierPrice(s, t);
  const lockedReason = tierLockReason(s, t);
  return { tier: t, price, affordable: !lockedReason && s.money >= price, stockIncome: settledNet(s, fresh), lockedReason };
}
