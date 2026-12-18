import type { JobId } from '../data/jobs';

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

export interface ActiveEvent { id: string; endsAt: number }
export interface PendingEvent { id: string; startsAt: number }
export interface EventsState {
  active: ActiveEvent | null;
  pending: PendingEvent | null;
  nextAt: number;
  history: { id: string; at: number }[];
}

export interface Market {
  /** Base price per request; each job pays a multiple of it. */
  billingPerReq: number;
  /** Drifting price level per job, around 1. */
  priceMul: Record<JobId, number>;
  /** $/kWh before events. */
  powerPrice: number;
  nextDriftAt: number;
}

export interface GameState {
  version: number;
  seed: number;
  rngState: number;
  money: number;
  totalEarned: number;
  /** Seconds the game has been running (including catch-up). */
  gameTime: number;
  /** Seconds of calendar time. Advances only while the game is open. */
  calendar: number;
  reputation: number;
  /** Player-chosen share weights per job. */
  jobs: Record<JobId, number>;
  machine: Machine;
  market: Market;
  events: EventsState;
  stats: { shutdowns: number; purchases: number; tierUps: number };
  lastSavedAt: number;
}

export type Action =
  | { type: 'buyUpgrade'; id: UpgradeId }
  | { type: 'unlockSlot'; slot: SlotId }
  | { type: 'setClock'; clock: number }
  | { type: 'setJob'; job: JobId; weight: number }
  | { type: 'buyTier' };

export type Result<T> = { ok: true; state: T } | { ok: false; reason: string; state: T };

export interface JobResult {
  id: JobId;
  share: number;
  demand: number;
  networkCap: number;
  memoryCap: number;
  computeCap: number;
  throughput: number;
  price: number;
  income: number;
  repRate: number;
}

export interface Bills {
  power: number;
  space: number;
  bandwidth: number;
  staff: number;
  total: number;
}

export interface Derived {
  /** Sums over the running jobs, in requests per second. */
  demand: number;
  networkCap: number;
  memoryCap: number;
  computeCap: number;
  throughput: number;
  /** Gross income per second. */
  income: number;
  bills: Bills;
  net: number;
  jobs: JobResult[];
  bottleneck: Stage;
  /** How full each stage is (0 to 1), averaged over the running jobs by income. */
  utilisation: Record<Exclude<Stage, 'heat'>, number>;
  effClock: number;
  powerDraw: number;
  psuW: number;
  cooling: number;
  ambient: number;
  equilibriumTemp: number;
  heatFactor: number;
  limiter: 'none' | 'heat' | 'power';
  cores: number;
  memoryGB: number;
  uplinkMbps: number;
  restartDelay: number;
  repRate: number;
  year: number;
  reason: string;
}
