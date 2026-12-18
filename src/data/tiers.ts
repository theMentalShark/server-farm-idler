/**
 * Hardware tiers. Every tier is the same machine blueprint scaled up
 * (see DECISIONS.md): incomeScale multiplies request capacities and demand,
 * powerScale multiplies watts and cooling, costScale multiplies upgrade prices.
 * Thermal behaviour is identical in every tier, so heat rules stay learnable.
 */
export interface TierDef {
  id: string;
  name: string;
  price: number; // cost to buy this tier (0 = starting machine)
  incomeScale: number;
  powerScale: number;
  costScale: number;
  startCores: number;
  maxCores: number;
  reqPerCoreSec: number;
  coreW: number;
  idleW: number;
  baseDemand: number;
  startMemGB: number;
  memModuleGB: number;
  maxModules: number;
  uplinkMbps: number[]; // steps; index 0 is the stock uplink
  psuBaseW: number;
  psuStepW: number;
  coolingBase: number; // W per kelvin
  fanCooling: number; // W per kelvin per fan
  heatsinkBoost: number; // multiplier per heatsink
  slotCosts: { memory: number; uplink: number; power: number };
  /** First game year this tier can be bought. */
  unlockYear: number;
  rentPerMonth: number;
  staffPerMonth: number;
}

const OLD_PC = {
  startCores: 2,
  maxCores: 8,
  reqPerCoreSec: 32,
  coreW: 30,
  idleW: 40,
  baseDemand: 30,
  startMemGB: 0.5,
  memModuleGB: 0.3,
  maxModules: 18,
  uplinkMbps: [10, 15, 22, 32, 46, 66, 95, 135, 190],
  psuBaseW: 250,
  psuStepW: 40,
  coolingBase: 2.22,
  fanCooling: 0.4,
  heatsinkBoost: 1.15,
  slotCosts: { memory: 6, uplink: 8, power: 5 },
};

function tier(
  id: string,
  name: string,
  price: number,
  incomeScale: number,
  powerScale: number,
  unlockYear: number,
  staffPerMonth: number,
  costFactor: number,
): TierDef {
  const b = OLD_PC;
  return {
    id,
    name,
    price,
    incomeScale,
    powerScale,
    costScale: incomeScale * costFactor,
    ...b,
    coreW: b.coreW * powerScale,
    idleW: b.idleW * powerScale,
    psuBaseW: b.psuBaseW * powerScale,
    psuStepW: b.psuStepW * powerScale,
    coolingBase: b.coolingBase * powerScale,
    fanCooling: b.fanCooling * powerScale,
    slotCosts: { ...b.slotCosts },
    unlockYear,
    rentPerMonth: 1 * incomeScale,
    staffPerMonth: staffPerMonth * incomeScale,
  };
}

export const TIERS: TierDef[] = [
  tier('old-pc', 'Old desktop PC', 0, 1, 1, 2000, 0, 1.1),
  tier('mini-cluster', 'Mini PC cluster', 85, 6, 3, 2001, 0, 1.1),
  tier('rack-1u', '1U rack server', 1800, 30, 15, 2003, 1, 1.6),
  tier('gpu-server', 'GPU server', 9000, 150, 75, 2005, 1.5, 1.6),
  tier('rack-42u', 'Full 42U rack', 60000, 750, 375, 2007, 2, 1.6),
];

export function getTier(id: string): TierDef {
  const t = TIERS.find((x) => x.id === id);
  if (!t) throw new Error(`unknown tier ${id}`);
  return t;
}

export function nextTier(id: string): TierDef | null {
  const i = TIERS.findIndex((x) => x.id === id);
  return i >= 0 && i + 1 < TIERS.length ? TIERS[i + 1] : null;
}
