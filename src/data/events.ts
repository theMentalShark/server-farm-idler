import type { JobId } from './jobs';

export interface EventDef {
  id: string;
  name: string;
  blurb: string;
  fromYear: number;
  duration: number; // seconds
  warning: boolean; // gets a 20 s heads-up
  /** Multiplies the price of these jobs. */
  priceMul?: Partial<Record<JobId, number>>;
  /** Multiplies customer demand for these jobs. */
  demandMul?: Partial<Record<JobId, number>>;
  powerPriceMul?: number;
  /** Added to the room temperature. */
  ambientDelta?: number;
  /** Multiplies available uplink bandwidth. */
  uplinkMul?: number;
  /** Multiplies the price of hardware and upgrades. */
  costMul?: number;
}

export const EVENTS: EventDef[] = [
  { id: 'crypto-boom', name: 'Crypto boom', blurb: 'Miners overpay for compute. Rendering prices double.', fromYear: 2003, duration: 120, warning: false, priceMul: { rendering: 2.2 }, powerPriceMul: 1.2 },
  { id: 'chip-shortage', name: 'Chip shortage', blurb: 'Hardware costs 50% more until supply recovers.', fromYear: 2002, duration: 150, warning: false, costMul: 1.5 },
  { id: 'energy-spike', name: 'Energy price spike', blurb: 'Electricity costs 2.5 times as much.', fromYear: 2000, duration: 100, warning: true, powerPriceMul: 2.5 },
  { id: 'heatwave', name: 'Heatwave', blurb: 'The room is 10°C hotter. Watch your clock.', fromYear: 2000, duration: 90, warning: true, ambientDelta: 10 },
  { id: 'ddos-wave', name: 'DDoS wave', blurb: 'Attack traffic eats half your uplink; security work pays 2.5x.', fromYear: 2004, duration: 80, warning: true, uplinkMul: 0.5, priceMul: { security: 2.5 } },
  { id: 'outage', name: 'ISP outage', blurb: 'Your uplink drops to 20% for a while.', fromYear: 2001, duration: 45, warning: false, uplinkMul: 0.2 },
  { id: 'gpu-generation', name: 'New GPU generation', blurb: 'AI inference demand and prices jump.', fromYear: 2009, duration: 150, warning: true, priceMul: { ai: 1.6, rendering: 1.3 }, demandMul: { ai: 2 } },
  { id: 'black-friday', name: 'Black Friday', blurb: 'Web hosting demand is 2.5 times normal.', fromYear: 2000, duration: 70, warning: true, demandMul: { web: 2.5, storage: 1.5 } },
];

export function getEvent(id: string): EventDef {
  const e = EVENTS.find((x) => x.id === id);
  if (!e) throw new Error(`unknown event ${id}`);
  return e;
}
