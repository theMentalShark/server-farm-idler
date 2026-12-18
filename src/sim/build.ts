import { RESALE_DECAY, RESALE_FLOOR, RESALE_START, SECONDS_PER_YEAR } from '../data/constants';
import { FORM_NAME, FORM_RANK, GEN_SCALE, KIND_NAMES, PARTS, RAM_TYPE_NAMES, SOCKET_NAMES, getPart, type PartDef } from '../data/parts';
import type { Build, GameState, Machine, Part } from './types';

export function emptyBuild(): Build {
  return { case: null, board: null, cpus: [], ram: [], nics: [], psu: null, cooler: null, fans: [] };
}

export function buildParts(b: Build): Part[] {
  return [b.case, b.board, ...b.cpus, ...b.ram, ...b.nics, b.psu, b.cooler, ...b.fans].filter((p): p is Part => p !== null);
}

const CLASS_NAME = ['', 'small', 'mid-size', 'large'];
const COOLER_NAME = ['', 'low-profile', 'tower', 'server'];

export interface MachineStats {
  ready: boolean;
  /** The first thing a computer still needs, or null when it can boot. */
  missing: string | null;
  gen: number;
  cores: number;
  /** Requests per second the CPUs serve at clock 1, before the job's CPU cost. */
  reqPerSec: number;
  /** Watts the CPUs draw at clock 1. */
  cpuW: number;
  idleW: number;
  memoryGB: number;
  uplinkMbps: number;
  psuW: number;
  cooling: number;
  /** Room units used. */
  size: number;
  staffPerMonth: number;
}

const sum = (xs: Part[], f: (d: PartDef) => number) => xs.reduce((a, p) => a + f(getPart(p.def)), 0);

export function bootReason(b: Build): string | null {
  if (!b.case) return 'Needs a case.';
  if (!b.board) return 'Needs a motherboard.';
  if (b.cpus.length === 0) return 'Needs a CPU.';
  if (b.ram.length === 0) return 'Needs memory.';
  if (!b.psu) return 'Needs a power supply.';
  if (!b.cooler) return 'Needs a CPU cooler.';
  const idle = getPart(b.board.def).idleW! + sum(b.ram, (d) => d.watts ?? 0) + sum(b.nics, (d) => d.watts ?? 0);
  if (getPart(b.psu.def).watts! <= idle) return `The ${getPart(b.psu.def).watts} W power supply cannot even idle this board (${Math.round(idle)} W).`;
  return null;
}

export function machineStats(m: Machine): MachineStats {
  const b = m.build;
  const missing = bootReason(b);
  const board = b.board ? getPart(b.board.def) : null;
  const kase = b.case ? getPart(b.case.def) : null;
  if (missing || !board || !kase) {
    return { ready: false, missing, gen: board?.gen ?? 0, cores: 0, reqPerSec: 0, cpuW: 0, idleW: 0, memoryGB: 0, uplinkMbps: 0, psuW: 0, cooling: 0, size: kase?.size ?? 0, staffPerMonth: 0 };
  }
  const cooler = getPart(b.cooler!.def);
  return {
    ready: true,
    missing: null,
    gen: board.gen,
    cores: sum(b.cpus, (d) => d.cores!),
    reqPerSec: sum(b.cpus, (d) => d.cores! * d.perCore!),
    cpuW: sum(b.cpus, (d) => d.cores! * d.coreW!),
    idleW: board.idleW! + sum(b.ram, (d) => d.watts ?? 0) + sum(b.nics, (d) => d.watts ?? 0),
    memoryGB: sum(b.ram, (d) => d.gb!),
    uplinkMbps: board.onboardMbps! + sum(b.nics, (d) => d.mbps!),
    psuW: getPart(b.psu!.def).watts!,
    cooling: kase.airflow! * (cooler.cool! + sum(b.fans, (d) => d.cool!)),
    size: kase.size!,
    staffPerMonth: kase.staffPerMonth ?? 0,
  };
}

/** The sentence for why a part cannot go into this build right now, or null if it fits. */
export function installReason(b: Build, def: PartDef, roomCapacity: number): string | null {
  const kase = b.case ? getPart(b.case.def) : null;
  const board = b.board ? getPart(b.board.def) : null;
  switch (def.kind) {
    case 'case':
      return def.size! > roomCapacity ? `The ${def.name} needs ${def.size} units of room and yours holds ${roomCapacity}. Rent a bigger room first.` : null;
    case 'board':
      if (!kase) return 'Install a case first.';
      return FORM_RANK[def.form!] > FORM_RANK[kase.form!] ? `A ${FORM_NAME[def.form!]} board does not fit the ${kase.name}.` : null;
    case 'cpu':
      if (!board) return 'Install a motherboard first.';
      if (def.gen !== board.gen) return `This CPU needs a ${SOCKET_NAMES[def.gen]} board, and yours is ${SOCKET_NAMES[board.gen]}.`;
      return b.cpus.length >= board.sockets! ? `The board has ${board.sockets} CPU socket${board.sockets! > 1 ? 's' : ''} and ${board.sockets! > 1 ? 'all are' : 'it is'} used.` : null;
    case 'ram':
      if (!board) return 'Install a motherboard first.';
      if (def.gen !== board.gen) return `This memory is ${RAM_TYPE_NAMES[def.gen]}, and your board takes ${RAM_TYPE_NAMES[board.gen]}.`;
      return b.ram.length >= board.ramSlots! ? `All ${board.ramSlots} memory slots are full.` : null;
    case 'nic':
      if (!board) return 'Install a motherboard first.';
      return b.nics.length >= board.cardSlots! ? `All ${board.cardSlots} card slot${board.cardSlots! > 1 ? 's are' : ' is'} full.` : null;
    case 'psu':
      if (!kase) return 'Install a case first.';
      return def.partClass! > kase.maxPsuClass! ? `The ${kase.name} only takes a ${CLASS_NAME[kase.maxPsuClass!]} power supply.` : null;
    case 'cooler':
      if (!kase) return 'Install a case first.';
      return def.partClass! > kase.maxCoolerClass! ? `The ${kase.name} only clears a ${COOLER_NAME[kase.maxCoolerClass!]} cooler.` : null;
    case 'fan':
      if (!kase) return 'Install a case first.';
      return b.fans.length >= kase.fanMounts! ? `The ${kase.name} has ${kase.fanMounts} fan mount${kase.fanMounts! > 1 ? 's' : ''}, all used.` : null;
  }
}

/** The single-slot part a new one of this kind would replace, if any. */
export function replacedBy(b: Build, def: PartDef): Part | null {
  switch (def.kind) {
    case 'case': return b.case;
    case 'board': return b.board;
    case 'psu': return b.psu;
    case 'cooler': return b.cooler;
    default: return null;
  }
}

/** Moves anything that no longer fits into the returned `evicted` list (it goes to storage, not the bin). */
export function reconcile(b: Build, roomCapacity: number): { build: Build; evicted: Part[] } {
  const evicted: Part[] = [];
  const out: Build = { ...b, cpus: [...b.cpus], ram: [...b.ram], nics: [...b.nics], fans: [...b.fans] };
  const kick = (p: Part | null) => { if (p) evicted.push(p); };
  const kase = out.case ? getPart(out.case.def) : null;
  if (kase && kase.size! > roomCapacity) { kick(out.case); out.case = null; }
  const kase2 = out.case ? getPart(out.case.def) : null;
  if (out.board && (!kase2 || FORM_RANK[getPart(out.board.def).form!] > FORM_RANK[kase2.form!])) { kick(out.board); out.board = null; }
  const board = out.board ? getPart(out.board.def) : null;
  const fit = (list: Part[], ok: (d: PartDef) => boolean, max: number): Part[] => {
    const keep: Part[] = [];
    for (const p of list) (ok(getPart(p.def)) && keep.length < max ? keep : evicted).push(p);
    return keep;
  };
  out.cpus = board ? fit(out.cpus, (d) => d.gen === board.gen, board.sockets!) : (evicted.push(...out.cpus), []);
  out.ram = board ? fit(out.ram, (d) => d.gen === board.gen, board.ramSlots!) : (evicted.push(...out.ram), []);
  out.nics = board ? fit(out.nics, () => true, board.cardSlots!) : (evicted.push(...out.nics), []);
  if (!kase2) {
    kick(out.psu); out.psu = null; kick(out.cooler); out.cooler = null; evicted.push(...out.fans); out.fans = [];
  } else {
    if (out.psu && getPart(out.psu.def).partClass! > kase2.maxPsuClass!) { kick(out.psu); out.psu = null; }
    if (out.cooler && getPart(out.cooler.def).partClass! > kase2.maxCoolerClass!) { kick(out.cooler); out.cooler = null; }
    out.fans = fit(out.fans, () => true, kase2.fanMounts!);
  }
  return { build: out, evicted };
}

/** Puts a part into the build (a single-slot part replaces the old one, which is returned). Does not check fit. */
export function place(b: Build, part: Part): { build: Build; displaced: Part | null } {
  const def = getPart(part.def);
  const out: Build = { ...b, cpus: [...b.cpus], ram: [...b.ram], nics: [...b.nics], fans: [...b.fans] };
  let displaced: Part | null = null;
  switch (def.kind) {
    case 'case': displaced = out.case; out.case = part; break;
    case 'board': displaced = out.board; out.board = part; break;
    case 'psu': displaced = out.psu; out.psu = part; break;
    case 'cooler': displaced = out.cooler; out.cooler = part; break;
    case 'cpu': out.cpus.push(part); break;
    case 'ram': out.ram.push(part); break;
    case 'nic': out.nics.push(part); break;
    case 'fan': out.fans.push(part); break;
  }
  return { build: out, displaced };
}

/** Takes a part out of the build by id. Dependent parts that no longer fit are not handled here: call reconcile. */
export function take(b: Build, iid: number): Build {
  const not = (p: Part) => p.iid !== iid;
  const one = (p: Part | null) => (p && p.iid === iid ? null : p);
  return { case: one(b.case), board: one(b.board), cpus: b.cpus.filter(not), ram: b.ram.filter(not), nics: b.nics.filter(not), psu: one(b.psu), cooler: one(b.cooler), fans: b.fans.filter(not) };
}

export function ageYears(state: GameState, part: Part): number {
  return Math.max(0, (state.calendar - part.at) / SECONDS_PER_YEAR);
}

/** What a part sells for: a share of the price paid that falls with age, always below what was paid. */
export function resaleValue(state: GameState, part: Part): number {
  return part.paid * Math.min(RESALE_START, Math.max(RESALE_FLOOR, RESALE_START - RESALE_DECAY * ageYears(state, part)));
}

export function describeKind(def: PartDef): string {
  return KIND_NAMES[def.kind];
}

// A salvaged starter set, given free if the player is left with too little to ever build a computer.
export const STARTER_IDS = ['case-itx', 'board-itx-g0', 'cpu-lite-g0', 'ram-s-g0', 'psu-small-g0', 'cooler-low-g0'];
export const STARTER_COST = STARTER_IDS.reduce((a, id) => a + getPart(id).price, 0);
export const cheapestBootCost = () => STARTER_COST;

export const GEN_SCALE_OF = (gen: number) => GEN_SCALE[Math.min(gen, GEN_SCALE.length - 1)];
export const ALL_PARTS = PARTS;
