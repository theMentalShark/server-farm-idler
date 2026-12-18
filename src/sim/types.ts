export type UpgradeId = 'core' | 'memory' | 'uplink' | 'psu' | 'heatsink' | 'fan' | 'marketing' | 'fastRestart';
export type SlotId = 'memory' | 'uplink' | 'power';
export type Status = 'running' | 'throttled' | 'shutdown';
export type Stage = 'demand' | 'network' | 'memory' | 'compute' | 'heat';

export interface Machine {
  tierId: string;
  owned: Record<UpgradeId, number>;
  unlocked: Record<SlotId, boolean>;
  clock: number;
  temp: number;
  status: Status;
  shutdownTimer: number;
}

export interface GameState {
  version: number;
  seed: number;
  rngState: number;
  money: number;
  totalEarned: number;
  gameTime: number;
  machine: Machine;
  market: { billingPerReq: number };
  stats: { shutdowns: number; purchases: number; tierUps: number };
  lastSavedAt: number;
}

export type Action =
  | { type: 'buyUpgrade'; id: UpgradeId }
  | { type: 'unlockSlot'; slot: SlotId }
  | { type: 'setClock'; clock: number }
  | { type: 'buyTier' };

export type Result<T> = { ok: true; state: T } | { ok: false; reason: string; state: T };

export interface Derived {
  demand: number;
  networkCap: number;
  memoryCap: number;
  computeCap: number;
  throughput: number;
  income: number;
  bottleneck: Stage;
  effClock: number;
  powerDraw: number;
  psuW: number;
  cooling: number;
  equilibriumTemp: number;
  heatFactor: number;
  limiter: 'none' | 'heat' | 'power';
  cores: number;
  memoryGB: number;
  uplinkMbps: number;
  restartDelay: number;
  reason: string;
}
