import { SAVE_VERSION } from '../data/constants';
import { UPGRADES } from '../data/upgrades';
import { TIERS } from '../data/tiers';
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
  if (typeof m.tierId !== 'string' || !TIERS.some((t) => t.id === m.tierId)) return bad('tier');
  if (!isNum(m.clock) || m.clock < 0.5 || m.clock > 1.5) return bad('clock');
  if (!isNum(m.temp) || m.temp < 0 || m.temp > 300) return bad('temperature');
  if (!isNum(m.shutdownTimer) || m.shutdownTimer < 0) return bad('shutdown timer');
  if (m.status !== 'running' && m.status !== 'throttled' && m.status !== 'shutdown') return bad('status');
  if (!isObj(m.owned) || !isObj(m.unlocked)) return bad('upgrades');
  for (const u of UPGRADES) {
    const n = (m.owned as Json)[u.id];
    if (!isNum(n) || !Number.isInteger(n) || n < 0) return bad(`upgrade ${u.id}`);
  }
  for (const s of ['memory', 'uplink', 'power']) if (typeof (m.unlocked as Json)[s] !== 'boolean') return bad(`slot ${s}`);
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
  for (const k of ['shutdowns', 'purchases', 'tierUps']) if (!isNum((raw.stats as Json)[k])) return bad(`stat ${k}`);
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
