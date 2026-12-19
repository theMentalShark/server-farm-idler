import { AMBIENT, BASE_BILLING_PER_REQ, SAVE_VERSION, START_MONEY } from '../data/constants';
import { STARTER_IDS } from '../sim/build';
import { RESTART_DELAYS } from '../data/upgrades';
import { isPartId } from '../data/parts';
import { ROOMS } from '../data/rooms';
import { EVENTS } from '../data/events';
import { JOBS } from '../data/jobs';
import { newGame } from '../sim/state';
import type { GameState } from '../sim/types';

export const EXPORT_PREFIX = 'SFI1:';

type Json = Record<string, unknown>;

/** One migration per version bump: takes version N, returns version N+1. */
export const MIGRATIONS: Record<number, (raw: Json) => Json> = {
  // v1 -> v2: calendar, reputation, job mix, market drift and events (Phase 2).
  1: (raw) => {
    const market = (raw.market ?? {}) as Json;
    const fresh = newGame(1);
    return {
      ...raw,
      version: 2,
      calendar: 0,
      reputation: 0,
      jobs: fresh.jobs,
      market: { ...fresh.market, billingPerReq: isNum(market.billingPerReq) ? market.billingPerReq : fresh.market.billingPerReq },
      events: fresh.events,
    };
  },
};

// v2 -> v3: hardware tiers and upgrade levels became parts you buy and sell (Phase 5 pulled forward).
// The old machine is sold into cash at 60% of its tier price, and the player starts with no computer.
const OLD_TIER_PRICES: Record<string, number> = { 'old-pc': 0, 'mini-cluster': 85, 'rack-1u': 1800, 'gpu-server': 9000, 'rack-42u': 60000 };
MIGRATIONS[2] = (raw) => {
  const m = (raw.machine ?? {}) as Json;
  const owned = (m.owned ?? {}) as Json;
  const stats = (raw.stats ?? {}) as Json;
  const tierPrice = typeof m.tierId === 'string' ? (OLD_TIER_PRICES[m.tierId] ?? 0) : 0;
  const money = isNum(raw.money) ? raw.money : 0;
  const level = isNum(owned.fastRestart) ? Math.min(RESTART_DELAYS.length - 1, Math.max(0, Math.floor(owned.fastRestart))) : 0;
  return {
    ...raw,
    version: 3,
    money: Math.max(START_MONEY, money + tierPrice * 0.6),
    inventory: [],
    nextIid: 1,
    room: 'closet',
    marketing: 0,
    restart: level,
    gen: 0,
    machine: { build: { case: null, board: null, cpus: [], ram: [], nics: [], psu: null, cooler: null, fans: [] }, clock: isNum(m.clock) ? m.clock : 1, temp: AMBIENT, status: 'running', shutdownTimer: 0 },
    stats: { shutdowns: isNum(stats.shutdowns) ? stats.shutdowns : 0, purchases: isNum(stats.purchases) ? stats.purchases : 0, sales: 0, rescues: 0 },
  };
};

// v3 -> v4: graphics cards, drives, build sheets. Saves that came through the old tier migration kept a request price
// ten times too low, so the base price is reset to the current one (the market drift is kept).
MIGRATIONS[3] = (raw) => {
  const bd = ((raw.machine ?? {}) as Json).build as Json | undefined;
  const mk = (raw.market ?? {}) as Json;
  return {
    ...raw,
    version: 4,
    machine: { ...(raw.machine as Json), build: { ...(bd ?? {}), gpus: [], drives: [] } },
    market: { ...mk, billingPerReq: BASE_BILLING_PER_REQ },
    sheets: [{ id: 1, name: 'Starter build', parts: [...STARTER_IDS] }],
    nextSheet: 2,
  };
};

// v4 -> v5: a room can hold several machines. The one machine becomes machine 1 and the rest of the fleet starts empty.
MIGRATIONS[4] = (raw) => ({
  ...raw,
  version: 5,
  machine: { ...(raw.machine as Json), id: 1 },
  others: [],
  nextMachine: 2,
});

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isObj = (x: unknown): x is Json => typeof x === 'object' && x !== null && !Array.isArray(x);

export function migrate(raw: unknown): { ok: true; state: GameState } | { ok: false; error: string } {
  if (!isObj(raw)) return { ok: false, error: 'Save is not an object.' };
  let cur: Json = raw;
  let v: number = cur.version as number;
  if (!isNum(cur.version) || !Number.isInteger(v) || v < 1) return { ok: false, error: 'Save has no valid version.' };
  if (v > SAVE_VERSION) return { ok: false, error: `Save is from a newer version (${v}).` };
  while (v < SAVE_VERSION) {
    const fn = MIGRATIONS[v];
    if (!fn) return { ok: false, error: `No migration from version ${v}.` };
    cur = fn(cur);
    v = cur.version as number;
  }
  return validate(cur);
}

export function validate(raw: Json): { ok: true; state: GameState } | { ok: false; error: string } {
  const bad = (what: string) => ({ ok: false as const, error: `Invalid save: ${what}.` });
  for (const k of ['seed', 'rngState', 'money', 'totalEarned', 'gameTime', 'lastSavedAt']) if (!isNum(raw[k])) return bad(k);
  if ((raw.money as number) < 0) return bad('money');
  const m = raw.machine;
  if (!isObj(m)) return bad('machine');
  if (!Number.isInteger(m.id) || (m.id as number) < 1) return bad('machine id');
  if (!isNum(m.clock) || m.clock < 0.5 || m.clock > 1.5) return bad('clock');
  if (!isNum(m.temp) || m.temp < 0 || m.temp > 300) return bad('temperature');
  if (!isNum(m.shutdownTimer) || m.shutdownTimer < 0) return bad('shutdown timer');
  if (m.status !== 'running' && m.status !== 'throttled' && m.status !== 'shutdown') return bad('status');
  const checkMachine = (mm: unknown): string | null => {
    if (!isObj(mm) || !Number.isInteger(mm.id) || (mm.id as number) < 1) return 'machine id';
    if (!isNum(mm.clock) || mm.clock < 0.5 || mm.clock > 1.5) return 'clock';
    if (!isNum(mm.temp) || mm.temp < 0 || mm.temp > 300) return 'temperature';
    if (!isNum(mm.shutdownTimer) || mm.shutdownTimer < 0) return 'shutdown timer';
    if (mm.status !== 'running' && mm.status !== 'throttled' && mm.status !== 'shutdown') return 'status';
    const bb = mm.build;
    if (!isObj(bb)) return 'build';
    for (const k of ['case', 'board', 'psu', 'cooler']) if (bb[k] !== null && !goodPart(bb[k])) return `part ${k}`;
    for (const k of ['cpus', 'ram', 'nics', 'gpus', 'drives', 'fans']) if (!Array.isArray(bb[k]) || !(bb[k] as unknown[]).every(goodPart)) return `parts ${k}`;
    return null;
  };
  const goodPart = (p: unknown) => isObj(p) && isPartId(p.def) && Number.isInteger(p.iid) && isNum(p.paid) && p.paid >= 0 && isNum(p.at);
  const bd = m.build;
  if (!isObj(bd)) return bad('build');
  for (const k of ['case', 'board', 'psu', 'cooler']) if (bd[k] !== null && !goodPart(bd[k])) return bad(`part ${k}`);
  for (const k of ['cpus', 'ram', 'nics', 'gpus', 'drives', 'fans']) if (!Array.isArray(bd[k]) || !(bd[k] as unknown[]).every(goodPart)) return bad(`parts ${k}`);
  if (!Array.isArray(raw.others) || raw.others.length > 11 || !isNum(raw.nextMachine)) return bad('fleet');
  const ids = new Set<number>([m.id as number]);
  for (const o of raw.others as unknown[]) {
    const why = checkMachine(o);
    if (why) return bad(`fleet ${why}`);
    const id = (o as Json).id as number;
    if (ids.has(id) || id >= (raw.nextMachine as number)) return bad('fleet ids');
    ids.add(id);
  }
  if ((m.id as number) >= (raw.nextMachine as number)) return bad('machine id');
  if (!Array.isArray(raw.sheets) || raw.sheets.length > 12 || !isNum(raw.nextSheet)) return bad('sheets');
  for (const sh of raw.sheets as unknown[]) {
    if (!isObj(sh) || !isNum(sh.id) || typeof sh.name !== 'string' || sh.name.length > 30 || !Array.isArray(sh.parts) || sh.parts.length > 40 || !sh.parts.every(isPartId)) return bad('sheet');
  }
  if (!Array.isArray(raw.inventory) || !(raw.inventory as unknown[]).every(goodPart)) return bad('inventory');
  if (!isNum(raw.nextIid) || !Number.isInteger(raw.nextIid) || raw.nextIid < 1) return bad('part counter');
  if (typeof raw.room !== 'string' || !ROOMS.some((r) => r.id === raw.room)) return bad('room');
  for (const k of ['marketing', 'restart', 'gen']) if (!isNum(raw[k]) || !Number.isInteger(raw[k]) || (raw[k] as number) < 0) return bad(k);
  if ((raw.restart as number) >= RESTART_DELAYS.length || (raw.marketing as number) > 40 || (raw.gen as number) > 4) return bad('business levels');
  if (!isNum(raw.calendar) || raw.calendar < 0) return bad('calendar');
  if (!isNum(raw.reputation) || raw.reputation < 0) return bad('reputation');
  if (!isObj(raw.jobs)) return bad('jobs');
  for (const j of JOBS) {
    const w = (raw.jobs as Json)[j.id];
    if (!isNum(w) || w < 0 || w > 1) return bad(`job ${j.id}`);
  }
  if (!isObj(raw.market) || !isNum(raw.market.billingPerReq) || raw.market.billingPerReq <= 0) return bad('market');
  if (!isNum(raw.market.powerPrice) || !isNum(raw.market.nextDriftAt) || !isObj(raw.market.priceMul)) return bad('market prices');
  for (const j of JOBS) if (!isNum((raw.market.priceMul as Json)[j.id])) return bad(`price ${j.id}`);
  if (!isObj(raw.events) || !isNum(raw.events.nextAt) || !Array.isArray(raw.events.history)) return bad('events');
  const known = (id: unknown) => typeof id === 'string' && EVENTS.some((e) => e.id === id);
  const ev = raw.events as Json;
  if (ev.active !== null && (!isObj(ev.active) || !known(ev.active.id) || !isNum(ev.active.endsAt))) return bad('active event');
  if (ev.pending !== null && (!isObj(ev.pending) || !known(ev.pending.id) || !isNum(ev.pending.startsAt))) return bad('pending event');
  for (const h of ev.history as unknown[]) if (!isObj(h) || !known(h.id) || !isNum(h.at)) return bad('event history');
  if (!isObj(raw.stats)) return bad('stats');
  for (const k of ['shutdowns', 'purchases', 'sales', 'rescues']) if (!isNum((raw.stats as Json)[k])) return bad(`stat ${k}`);
  return { ok: true, state: raw as unknown as GameState };
}

export function serialize(state: GameState): string {
  return JSON.stringify(state);
}

export function deserialize(text: string): { ok: true; state: GameState } | { ok: false; error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: 'Save is not valid JSON.' };
  }
  return migrate(raw);
}

async function pipeThrough(data: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([data as BlobPart]).stream().pipeThrough(stream as unknown as ReadableWritablePair<Uint8Array, Uint8Array>);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function fromBase64(text: string): Uint8Array {
  const bin = atob(text);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Compressed text for backups: SFI1: + base64(gzip(json)). */
export async function exportString(state: GameState): Promise<string> {
  const gz = await pipeThrough(new TextEncoder().encode(serialize(state)), new CompressionStream('gzip'));
  return EXPORT_PREFIX + toBase64(gz);
}

export async function importString(text: string): Promise<{ ok: true; state: GameState } | { ok: false; error: string }> {
  const t = text.trim();
  if (!t.startsWith(EXPORT_PREFIX)) return { ok: false, error: 'Not a Server Farm Idler save (missing SFI1: prefix).' };
  try {
    const gz = fromBase64(t.slice(EXPORT_PREFIX.length));
    const json = new TextDecoder().decode(await pipeThrough(gz, new DecompressionStream('gzip')));
    return deserialize(json);
  } catch {
    return { ok: false, error: 'Save text is damaged and could not be read.' };
  }
}
