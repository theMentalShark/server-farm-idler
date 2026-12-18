/**
 * Computer parts. Generation g (0 to 4) scales performance (S) and power (P) the way the old hardware
 * tiers did, so every generation is the same machine, bigger. A part is only compatible with parts of
 * its own generation where it matters (socket, memory type), so changing generation means replacing
 * the board, CPUs and memory together. Everything else (case, power supply, cooler, fans) is chosen
 * for size, heat and price. All numbers live here; the sim only reads them.
 */
export type PartKind = 'case' | 'board' | 'cpu' | 'ram' | 'nic' | 'psu' | 'cooler' | 'fan';
export type Form = 'itx' | 'atx' | 'server';
export const FORM_RANK: Record<Form, number> = { itx: 1, atx: 2, server: 3 };
export const FORM_NAME: Record<Form, string> = { itx: 'ITX', atx: 'ATX', server: 'Server' };

export interface PartDef {
  id: string;
  kind: PartKind;
  name: string;
  blurb: string;
  /** First game year it can be bought. */
  year: number;
  /** Generation the part belongs to (cases are generation-free: 0). */
  gen: number;
  price: number;
  // case
  form?: Form; // largest board it takes
  size?: number; // room units
  fanMounts?: number;
  airflow?: number;
  maxPsuClass?: number;
  maxCoolerClass?: number;
  staffPerMonth?: number;
  // board
  sockets?: number;
  ramSlots?: number;
  cardSlots?: number;
  idleW?: number;
  onboardMbps?: number;
  // cpu
  cores?: number;
  perCore?: number; // requests per core per second at clock 1
  coreW?: number;
  // ram
  gb?: number;
  // nic / psu / cooler / fan
  mbps?: number;
  watts?: number;
  partClass?: number;
  cool?: number; // W per kelvin
}

export const GEN_YEARS = [2000, 2001, 2003, 2005, 2007];
export const GEN_SCALE = [1, 4, 16, 64, 256]; // performance, demand, money
export const GEN_POWER = [1, 3, 12, 48, 192]; // watts and cooling
const SOCKETS = ['Socket 370', 'Socket 478', 'LGA 775', 'LGA 1156', 'LGA 2011'];
const RAM_TYPES = ['SDRAM', 'DDR', 'DDR2', 'DDR3', 'DDR4'];
/** Price multiplier per generation on top of the performance scale: newer parts cost a little more per unit. */
const priceMul = (g: number) => GEN_SCALE[g] * (1 + 0.15 * g);

const parts: PartDef[] = [];
const add = (p: PartDef) => parts.push(p);

// Cases: size is room units, and the main reason to pick a smaller or larger machine.
add({ id: 'case-itx', kind: 'case', name: 'ITX cube', blurb: 'Tiny and cheap. One fan, a low-profile cooler and a small power supply.', year: 2000, gen: 0, price: 60, form: 'itx', size: 1, fanMounts: 1, airflow: 0.9, maxPsuClass: 1, maxCoolerClass: 1, staffPerMonth: 0 });
add({ id: 'case-atx', kind: 'case', name: 'ATX tower', blurb: 'Room for a tower cooler, four fans and a mid-size power supply.', year: 2000, gen: 0, price: 90, form: 'atx', size: 2, fanMounts: 4, airflow: 1, maxPsuClass: 2, maxCoolerClass: 2, staffPerMonth: 0 });
add({ id: 'case-2u', kind: 'case', name: 'Server 2U', blurb: 'Forced airflow, six fans and any power supply. Needs a spare room and a part-time admin.', year: 2000.5, gen: 0, price: 250, form: 'server', size: 3, fanMounts: 6, airflow: 1.25, maxPsuClass: 3, maxCoolerClass: 3, staffPerMonth: 10 });
add({ id: 'case-rack', kind: 'case', name: 'Rack cabinet', blurb: 'Ten fans and the best airflow. Takes a whole garage and a full-time admin.', year: 2003, gen: 0, price: 900, form: 'server', size: 8, fanMounts: 10, airflow: 1.4, maxPsuClass: 3, maxCoolerClass: 3, staffPerMonth: 30 });

const FORMS: { form: Form; name: string; sockets: number; ram: number; cards: number; idle: number; price: number }[] = [
  { form: 'itx', name: 'ITX', sockets: 1, ram: 2, cards: 1, idle: 25, price: 70 },
  { form: 'atx', name: 'ATX', sockets: 1, ram: 4, cards: 3, idle: 40, price: 100 },
  { form: 'server', name: 'Server', sockets: 2, ram: 8, cards: 6, idle: 70, price: 300 },
];
const CPUS = [
  { key: 'lite', name: 'Lite', cores: 2, perCore: 32, coreW: 25, price: 50 },
  { key: 'std', name: 'Standard', cores: 4, perCore: 32, coreW: 30, price: 110 },
  { key: 'pro', name: 'Pro', cores: 8, perCore: 36, coreW: 35, price: 260 },
];
const RAMS = [
  { key: 's', gb: 0.5, price: 20, watts: 1 },
  { key: 'm', gb: 1, price: 36, watts: 1 },
  { key: 'l', gb: 2, price: 64, watts: 2 },
];
const NICS = [
  { key: 'a', mbps: 20, price: 30, watts: 2 },
  { key: 'b', mbps: 60, price: 75, watts: 4 },
  { key: 'c', mbps: 200, price: 190, watts: 8 },
];
const PSUS = [
  { key: 'small', watts: 200, cls: 1, price: 30 },
  { key: 'mid', watts: 400, cls: 2, price: 55 },
  { key: 'big', watts: 800, cls: 3, price: 120 },
];
const COOLERS = [
  { key: 'low', name: 'Low-profile cooler', cool: 1.8, cls: 1, price: 15 },
  { key: 'tower', name: 'Tower cooler', cool: 2.8, cls: 2, price: 32 },
  { key: 'server', name: 'Server heatsink', cool: 5, cls: 3, price: 60 },
];

for (let g = 0; g < 5; g++) {
  const S = GEN_SCALE[g];
  const P = GEN_POWER[g];
  const y = GEN_YEARS[g];
  const pm = priceMul(g);
  const sock = SOCKETS[g];
  const mem = RAM_TYPES[g];
  for (const f of FORMS) {
    add({ id: `board-${f.form}-g${g}`, kind: 'board', name: `${sock} ${f.name} board`, blurb: `${f.sockets} CPU socket${f.sockets > 1 ? 's' : ''}, ${f.ram} ${mem} slots, ${f.cards} card slot${f.cards > 1 ? 's' : ''}. Idles at ${f.idle * P} W.`, year: y, gen: g, price: f.price * pm, form: f.form, sockets: f.sockets, ramSlots: f.ram, cardSlots: f.cards, idleW: f.idle * P, onboardMbps: 10 * S });
  }
  for (const c of CPUS) {
    add({ id: `cpu-${c.key}-g${g}`, kind: 'cpu', name: `${sock} ${c.name} CPU`, blurb: `${c.cores} cores, ${c.coreW * P} W each at full clock.`, year: y, gen: g, price: c.price * pm, cores: c.cores, perCore: c.perCore * S, coreW: c.coreW * P });
  }
  for (const r of RAMS) {
    add({ id: `ram-${r.key}-g${g}`, kind: 'ram', name: `${mem} ${r.gb * S >= 1 ? `${+(r.gb * S).toFixed(2)} GB` : `${r.gb * S * 1024} MB`} stick`, blurb: `${mem} memory.`, year: y, gen: g, price: r.price * pm, gb: r.gb * S, watts: r.watts * P });
  }
  for (const n of NICS) {
    add({ id: `nic-${n.key}-g${g}`, kind: 'nic', name: `${n.mbps * S} Mbps network card`, blurb: 'Adds to the built-in port. Bigger uplinks cost more bandwidth every month.', year: y, gen: g, price: n.price * pm, mbps: n.mbps * S, watts: n.watts * P });
  }
  for (const p of PSUS) {
    add({ id: `psu-${p.key}-g${g}`, kind: 'psu', name: `${p.watts * P} W power supply`, blurb: p.cls === 1 ? 'Small enough for an ITX case.' : p.cls === 2 ? 'Fits an ATX tower or bigger.' : 'Needs a server case.', year: y, gen: g, price: p.price * pm, watts: p.watts * P, partClass: p.cls });
  }
  for (const c of COOLERS) {
    add({ id: `cooler-${c.key}-g${g}`, kind: 'cooler', name: c.name + (g > 0 ? ` G${g + 1}` : ''), blurb: `${+(c.cool * P).toFixed(1)} W/K. ${c.cls === 1 ? 'Fits any case.' : c.cls === 2 ? 'Needs an ATX tower or bigger.' : 'Needs a server case.'}`, year: y, gen: g, price: c.price * pm, cool: c.cool * P, partClass: c.cls });
  }
  add({ id: `fan-g${g}`, kind: 'fan', name: `Case fan${g > 0 ? ` G${g + 1}` : ''}`, blurb: `${+(0.5 * P).toFixed(1)} W/K of extra cooling. One per fan mount.`, year: y, gen: g, price: 8 * pm, cool: 0.5 * P });
}

export const PARTS: readonly PartDef[] = parts;
export const KIND_NAMES: Record<PartKind, string> = { case: 'Case', board: 'Motherboard', cpu: 'CPU', ram: 'Memory', nic: 'Network card', psu: 'Power supply', cooler: 'CPU cooler', fan: 'Fan' };
export const KIND_ORDER: PartKind[] = ['case', 'board', 'cpu', 'ram', 'nic', 'psu', 'cooler', 'fan'];
export const SOCKET_NAMES = SOCKETS;
export const RAM_TYPE_NAMES = RAM_TYPES;

const byId = new Map(parts.map((p) => [p.id, p]));
export function getPart(id: string): PartDef {
  const p = byId.get(id);
  if (!p) throw new Error(`unknown part ${id}`);
  return p;
}
export const isPartId = (id: unknown): id is string => typeof id === 'string' && byId.has(id);

/** A game year for the player: 2003 stays "2003", 2000.5 becomes "mid-2000". */
export function yearLabel(y: number): string {
  return Number.isInteger(y) ? String(y) : `mid-${Math.floor(y)}`;
}
