import type { JobId } from '../data/jobs';

export type UpgradeId = 'marketing' | 'fastRestart';
export type Status = 'running' | 'throttled' | 'shutdown';
export type Stage = 'demand' | 'network' | 'memory' | 'compute' | 'disk' | 'heat';

/** One bought part. `paid` is what it cost, which is what resale is based on; `at` is the calendar time bought. */
export interface Part {
  iid: number;
  def: string;
  paid: number;
  at: number;
}

export interface Build {
  case: Part | null;
  board: Part | null;
  cpus: Part[];
  ram: Part[];
  nics: Part[];
  gpus: Part[];
  drives: Part[];
  psu: Part | null;
  cooler: Part | null;
  fans: Part[];
}

export interface Machine {
  /** Stays the same when you switch between machines. */
  id: number;
  build: Build;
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

/** A plan for a computer: a list of part kinds to buy later. Costs nothing until you build it. */
export interface Sheet {
  id: number;
  name: string;
  parts: string[];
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
  /** Parts you own that are not installed. */
  inventory: Part[];
  nextIid: number;
  room: string;
  /** Marketing and fast-restart levels belong to the business, not to a machine. */
  marketing: number;
  restart: number;
  /** Generation of the last board installed; marketing starts over when it changes. */
  gen: number;
  /** The machine you are looking at and changing. */
  machine: Machine;
  /** The rest of the fleet. All machines share the room, the job mix, the parts storage and the customers. */
  others: Machine[];
  nextMachine: number;
  sheets: Sheet[];
  nextSheet: number;
  market: Market;
  events: EventsState;
  stats: { shutdowns: number; purchases: number; sales: number; rescues: number };
  lastSavedAt: number;
}

export type Action =
  | { type: 'buy'; def: string; /** Sell this part (by iid) first and put the new one in its place. */ replace?: number }
  | { type: 'install'; iid: number }
  | { type: 'uninstall'; iid: number }
  | { type: 'sell'; iid: number }
  | { type: 'rentRoom'; room: string }
  | { type: 'buyUpgrade'; id: UpgradeId }
  | { type: 'setClock'; clock: number }
  | { type: 'setJob'; job: JobId; weight: number }
  | { type: 'addMachine' }
  | { type: 'selectMachine'; id: number }
  | { type: 'scrapMachine'; id: number }
  | { type: 'sheetNew'; name: string; parts?: string[] }
  | { type: 'sheetRename'; id: number; name: string }
  | { type: 'sheetDelete'; id: number }
  | { type: 'sheetAdd'; id: number; def: string }
  | { type: 'sheetRemove'; id: number; index: number }
  | { type: 'sheetBuild'; id: number };

export type Result<T> = { ok: true; state: T } | { ok: false; reason: string; state: T };

export interface JobResult {
  id: JobId;
  share: number;
  demand: number;
  networkCap: number;
  memoryCap: number;
  computeCap: number;
  diskCap: number;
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
  diskCap: number;
  throughput: number;
  /** Gross income per second. */
  income: number;
  /** Fleet totals: the money that actually moves. For one machine they equal `own`. */
  bills: Bills;
  net: number;
  /** The machine you are looking at, on its own (its share of the room rent included). */
  own: { income: number; bills: Bills; net: number };
  /** How many machines are running. */
  fleet: { machines: number; running: number };
  jobs: JobResult[];
  bottleneck: Stage;
  /** How full each stage is (0 to 1), averaged over the running jobs by income. */
  utilisation: Record<Exclude<Stage, 'heat'>, number>;
  effClock: number;
  powerDraw: number;
  /** How busy the CPUs are, 0 to 1: power draw follows it. */
  load: number;
  /** Network traffic actually sent, in Mbps: bandwidth is billed on it. */
  trafficMbps: number;
  psuW: number;
  cooling: number;
  ambient: number;
  equilibriumTemp: number;
  heatFactor: number;
  limiter: 'none' | 'heat' | 'power';
  cores: number;
  /** Why there is no working computer yet, or null. */
  missing: string | null;
  memoryGB: number;
  uplinkMbps: number;
  restartDelay: number;
  repRate: number;
  year: number;
  reason: string;
}
