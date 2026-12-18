import type { TierDef } from './tiers';
import type { SlotId, UpgradeId } from '../sim/types';

export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  /** Slot that must be unlocked first, if any. */
  slot?: SlotId;
  baseCost: number; // in old-PC dollars, multiplied by tier.costScale
  growth: number; // cost = base * costScale * growth^owned
  max: (t: TierDef) => number;
  blurb: string;
  /** Hardware prices follow chip shortages; marketing and fast restart do not. */
  hardware: boolean;
}

export const UPGRADES: UpgradeDef[] = [
  { id: 'core', name: 'CPU core', baseCost: 10, growth: 1.15, max: (t) => t.maxCores - t.startCores, blurb: 'More compute, more heat.', hardware: true },
  { id: 'memory', name: 'Memory module', slot: 'memory', baseCost: 8, growth: 1.09, max: (t) => t.maxModules, blurb: 'Serves more requests at once.', hardware: true },
  { id: 'uplink', name: 'Faster uplink', slot: 'uplink', baseCost: 10, growth: 1.15, max: (t) => t.uplinkMbps.length - 1, blurb: 'More network bandwidth.', hardware: true },
  { id: 'psu', name: 'Power supply', slot: 'power', baseCost: 10, growth: 1.12, max: () => 10, blurb: 'More watts available.', hardware: true },
  { id: 'heatsink', name: 'Copper heatsink', baseCost: 12, growth: 1.12, max: () => 8, blurb: '+15% cooling.', hardware: true },
  { id: 'fan', name: 'Case fan', baseCost: 6, growth: 1.1, max: () => 8, blurb: 'More cooling.', hardware: true },
  { id: 'marketing', name: 'Marketing', baseCost: 8, growth: 1.12, max: () => 40, blurb: '+25% customer demand.', hardware: false },
  { id: 'fastRestart', name: 'Fast restart', baseCost: 40, growth: 1.5, max: () => 3, blurb: 'Recover faster after a shutdown.', hardware: false },
];

export const RESTART_DELAYS = [15, 10, 6, 3];

export function getUpgrade(id: UpgradeId): UpgradeDef {
  const u = UPGRADES.find((x) => x.id === id);
  if (!u) throw new Error(`unknown upgrade ${id}`);
  return u;
}

export const SLOT_NAMES: Record<SlotId, string> = {
  memory: 'Memory slot',
  uplink: 'Uplink port',
  power: 'Power rail',
};
