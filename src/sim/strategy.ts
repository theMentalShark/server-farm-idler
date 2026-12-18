import { CLOCK_MAX, CLOCK_MIN } from '../data/constants';
import { getTier, nextTier } from '../data/tiers';
import { UPGRADES } from '../data/upgrades';
import { apply, isLocked, isMaxed, slotCost, upgradeCost } from './apply';
import { steadyState } from './derive';
import { newMachine } from './state';
import type { Action, GameState, Machine } from './types';

/** Highest-throughput clock that stays safely below shutdown. Ties go to the lowest clock. */
export function bestClock(m: Machine, safeTemp = 82): number {
  let best = CLOCK_MIN;
  let bestTp = -1;
  for (let c = CLOCK_MIN; c <= CLOCK_MAX + 1e-9; c += 0.05) {
    const ss = steadyState(m, c);
    if (ss.shutdown || ss.temp > safeTemp) continue;
    if (ss.throughput > bestTp + 1e-9) {
      bestTp = ss.throughput;
      best = c;
    }
  }
  return Math.round(best * 100) / 100;
}

/**
 * Soft minimum of the stage capacities (p-norm). Unlike a hard minimum it rewards
 * raising a stage that is tied for the bottleneck, so the greedy buyer never stalls on ties.
 */
export function potentialIncome(s: GameState, m: Machine = s.machine): number {
  const c = bestClock(m);
  const ss = steadyState({ ...m, clock: c }, c);
  const p = 6;
  const soft = Math.pow(ss.stageCaps.reduce((a, x) => a + Math.pow(x, -p), 0), -1 / p);
  return soft * s.market.billingPerReq;
}

/** Share of the current upgrades a new tier is assumed to have when the greedy buyer values it. */
export const TIER_PROJECTION = 0.4;

export interface Choice {
  action: Action;
  label: string;
  cost: number;
  delta: number;
  payback: number;
  /** Actions needed in order (a locked upgrade needs its slot first). */
  prerequisite?: Action;
}

/** Every purchase the greedy-ROI strategy would consider right now. */
export function candidates(s: GameState): Choice[] {
  const base = potentialIncome(s);
  const out: Choice[] = [];
  for (const u of UPGRADES) {
    if (isMaxed(s, u.id)) continue;
    const locked = isLocked(s, u.id);
    const slotC = locked && u.slot ? slotCost(s, u.slot) : 0;
    const cost = upgradeCost(s, u.id) + slotC;
    const hypo: GameState = {
      ...s,
      machine: { ...s.machine, owned: { ...s.machine.owned, [u.id]: s.machine.owned[u.id] + 1 }, unlocked: { ...s.machine.unlocked } },
    };
    if (u.slot) hypo.machine.unlocked[u.slot] = true;
    const delta = potentialIncome(hypo) - base;
    out.push({
      action: { type: 'buyUpgrade', id: u.id },
      prerequisite: locked && u.slot ? { type: 'unlockSlot', slot: u.slot } : undefined,
      label: `${u.name}${locked ? ' (+slot)' : ''}`,
      cost,
      delta,
      payback: delta > 1e-12 ? cost / delta : Infinity,
    });
  }
  const nt = nextTier(s.machine.tierId);
  if (nt) {
    // A new tier is judged by what it becomes once developed, not by its stock state.
    const fresh = newMachine(nt.id, s.machine.owned.fastRestart);
    const frac = TIER_PROJECTION;
    for (const u of UPGRADES) {
      if (u.id === 'fastRestart') continue;
      fresh.owned[u.id] = Math.min(Math.floor(s.machine.owned[u.id] * frac), u.max(getTier(nt.id)));
    }
    fresh.unlocked = { ...s.machine.unlocked };
    const delta = potentialIncome(s, fresh) - base;
    out.push({ action: { type: 'buyTier' }, label: `Tier: ${nt.name}`, cost: nt.price, delta, payback: delta > 1e-12 ? nt.price / delta : Infinity });
  }
  return out;
}

export interface Decision {
  clock: number;
  buy?: Choice;
}

/**
 * "Always buy best payback" among options reachable within `maxWaitSec` of income.
 * It waits for the best reachable one rather than buying a worse one now.
 */
export function greedyDecision(s: GameState, income: number, maxWaitSec = 40, maxSaveSec = 40): Decision {
  const clock = bestClock(s.machine);
  const list = candidates(s);
  const useful = list.filter((c) => Number.isFinite(c.payback)).sort((a, b) => a.payback - b.payback);
  const reachable = useful.filter((c) => c.cost <= s.money + income * maxWaitSec);
  const best = reachable[0];
  const top = useful[0];
  // Save up instead of nibbling when a far better deal is within `maxSaveSec` of income.
  const saving = top && top !== best && top.cost <= s.money + income * maxSaveSec && top.payback * 3 < (best ? best.payback : Infinity);
  let pick: Choice | undefined = !saving && best && best.cost <= s.money ? best : undefined;
  // Buy a needed slot first so a bundle purchase does not become one long wait.
  if (!pick && !saving && best?.prerequisite?.type === 'unlockSlot') {
    const slotC = slotCost(s, best.prerequisite.slot);
    if (slotC <= s.money) pick = { action: best.prerequisite, label: `Unlock ${best.prerequisite.slot} slot`, cost: slotC, delta: 0, payback: 0 };
  }
  return { clock, buy: pick };
}

/** Apply a decision's actions. Returns the new state, or the same one if nothing was bought. */
export function execute(s: GameState, d: Decision): GameState {
  let st = s;
  if (Math.abs(st.machine.clock - d.clock) > 1e-9) st = apply(st, { type: 'setClock', clock: d.clock }).state;
  if (d.buy) {
    if (d.buy.prerequisite && d.buy.action.type !== 'unlockSlot') {
      const r = apply(st, d.buy.prerequisite);
      if (r.ok) st = r.state;
    }
    const r = apply(st, d.buy.action);
    if (r.ok) st = r.state;
  }
  return st;
}
