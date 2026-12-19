export type JobId = 'web' | 'storage' | 'rendering' | 'ai' | 'volunteer' | 'security';

/**
 * Needs are multiples of the web baseline (MB_PER_REQ, GB_PER_REQ_PER_SEC, one core-unit).
 * price is a multiple of the base billing rate. Different mixes favour different hardware.
 */
export interface JobDef {
  id: JobId;
  name: string;
  blurb: string;
  net: number;
  mem: number;
  cpu: number;
  price: number;
  demandMul: number;
  unlockYear: number;
  unlockRep: number;
  repPerReq: number;
  /** Demand swings by +/- this fraction on a 90 s cycle (deterministic). */
  spiky: number;
  /** Share of the work that cannot be split across cores (0 splits perfectly). High values favour fast single cores. */
  serial: number;
  /** Megabytes of disk traffic per request. */
  io: number;
  /** If set, this share of the CPU work can run on a graphics card of that kind. */
  gpu?: { kind: 'raster' | 'tensor'; frac: number };
}

export const JOBS: JobDef[] = [
  { id: 'web', name: 'Web hosting', blurb: 'Steady and network-hungry. Low pay per request. Splits well across many cores.', net: 1, mem: 1, cpu: 1, price: 1, demandMul: 1, unlockYear: 2000, unlockRep: 0, repPerReq: 0, spiky: 0, serial: 0.03, io: 0.02 },
  { id: 'volunteer', name: 'Volunteer research', blurb: 'Almost no network, no cash. Earns reputation.', net: 0.1, mem: 0.25, cpu: 3, price: 0, demandMul: 0.5, unlockYear: 2000, unlockRep: 0, repPerReq: 0.05, spiky: 0, serial: 0.02, io: 0.05, gpu: { kind: 'tensor', frac: 0.3 } },
  { id: 'storage', name: 'Storage and backup', blurb: 'Light on CPU, heavy on network, memory and disk. Pays well per request. Wants fast drives and a fast core.', net: 3, mem: 2, cpu: 0.4, price: 2, demandMul: 0.5, unlockYear: 2002, unlockRep: 0, repPerReq: 0, spiky: 0, serial: 0.35, io: 0.6 },
  { id: 'rendering', name: 'GPU rendering', blurb: 'Pure compute, barely any network. Demand comes in waves. Loves many cores and a Prism graphics card.', net: 0.2, mem: 0.5, cpu: 8, price: 5, demandMul: 0.15, unlockYear: 2004, unlockRep: 0, repPerReq: 0, spiky: 0.5, serial: 0.02, io: 0.1, gpu: { kind: 'raster', frac: 0.85 } },
  { id: 'security', name: 'Security work', blurb: 'Needs reputation first. Pays well for CPU and memory. Hard to split across cores: favours fast single cores.', net: 0.5, mem: 1.5, cpu: 3, price: 2.5, demandMul: 0.2, unlockYear: 2005, unlockRep: 150, repPerReq: 0, spiky: 0, serial: 0.5, io: 0.15 },
  { id: 'ai', name: 'AI inference', blurb: 'Memory and compute hungry. Pays the most per request. Runs best on a Cortex graphics card.', net: 0.6, mem: 6, cpu: 6, price: 6, demandMul: 0.15, unlockYear: 2009, unlockRep: 0, repPerReq: 0, spiky: 0, serial: 0.12, io: 0.08, gpu: { kind: 'tensor', frac: 0.8 } },
];

export function getJob(id: JobId): JobDef {
  const j = JOBS.find((x) => x.id === id);
  if (!j) throw new Error(`unknown job ${id}`);
  return j;
}
