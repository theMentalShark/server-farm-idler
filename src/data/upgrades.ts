import type { UpgradeId } from '../sim/types';

/** Business upgrades that are not parts. Cost is scaled by the machine's generation like all money. */
export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  baseCost: number;
  growth: number;
  max: number;
  blurb: string;
}

export const UPGRADES: UpgradeDef[] = [
  { id: 'marketing', name: 'Marketing', baseCost: 80, growth: 1.12, max: 40, blurb: '+25% customer demand. Customers stay with you when you change generation, but more marketing costs more.' },
  { id: 'fastRestart', name: 'Watchdog timer', baseCost: 400, growth: 1.5, max: 3, blurb: 'Recover faster after a shutdown.' },
];

export const RESTART_DELAYS = [15, 10, 6, 3];

export function getUpgrade(id: UpgradeId): UpgradeDef {
  const u = UPGRADES.find((x) => x.id === id);
  if (!u) throw new Error(`unknown upgrade ${id}`);
  return u;
}
