import { getUpgrade } from '../data/upgrades';
import { nextTier, getTier, type TierDef } from '../data/tiers';
import { isLocked, isMaxed, slotCost, upgradeCost } from './apply';
import { steadyState } from './derive';
import { newMachine } from './state';
import type { GameState, SlotId, UpgradeId } from './types';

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
  /** Income change per second once settled, at the current clock setting. */
  incomeDelta: number;
  affordable: boolean;
}

function settledIncome(s: GameState, m = s.machine): number {
  const ss = steadyState(m, m.clock);
  return ss.shutdown ? 0 : ss.throughput * s.market.billingPerReq;
}

/** What the player sees before buying: cost, slot price and the settled income change. */
export function previewUpgrade(s: GameState, id: UpgradeId): UpgradePreview {
  const u = getUpgrade(id);
  const tier = getTier(s.machine.tierId);
  const locked = isLocked(s, id);
  const maxed = isMaxed(s, id);
  const hypo = {
    ...s.machine,
    owned: { ...s.machine.owned, [id]: s.machine.owned[id] + 1 },
    unlocked: { ...s.machine.unlocked, ...(u.slot ? { [u.slot]: true } : {}) },
  };
  const cost = upgradeCost(s, id);
  return {
    id,
    name: u.name,
    blurb: u.blurb,
    owned: s.machine.owned[id],
    max: u.max(tier),
    cost,
    locked,
    slot: u.slot,
    slotCost: u.slot ? slotCost(s, u.slot) : 0,
    maxed,
    incomeDelta: maxed ? 0 : settledIncome(s, hypo) - settledIncome(s),
    affordable: !maxed && !locked && s.money >= cost,
  };
}

export interface TierPreview {
  tier: TierDef;
  price: number;
  affordable: boolean;
  /** Settled income of the new tier's stock machine at the current clock. */
  stockIncome: number;
}

export function previewNextTier(s: GameState): TierPreview | null {
  const t = nextTier(s.machine.tierId);
  if (!t) return null;
  const fresh = newMachine(t.id, s.machine.owned.fastRestart);
  fresh.clock = s.machine.clock;
  return { tier: t, price: t.price, affordable: s.money >= t.price, stockIncome: settledIncome(s, fresh) };
}
