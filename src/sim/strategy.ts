import { CLOCK_MAX, CLOCK_MIN } from '../data/constants';
import { JOBS, getJob, type JobId } from '../data/jobs';
import { getTier, nextTier } from '../data/tiers';
import { UPGRADES } from '../data/upgrades';
import { apply, isLocked, isMaxed, slotCost, tierLockReason, tierPrice, upgradeCost } from './apply';
import { steadyState } from './derive';
import { jobUnlocked, yearOf } from './effects';
import { newMachine, perJob } from './state';
import type { Action, GameState, Machine } from './types';

const SOFT_P = 6;

/**
 * Settled net income using a soft minimum (p-norm) of each job's stage capacities.
 * Unlike a hard minimum it rewards raising a stage that is tied for the bottleneck,
 * so the greedy buyer never stalls on ties.
 */
export function softNet(s: GameState, m: Machine, clock: number): { value: number; shutdown: boolean; temp: number } {
  const ss = steadyState(s, m, clock);
  let gross = 0;
  for (const j of ss.jobCaps) {
    gross += j.price * Math.pow(j.caps.reduce((a, x) => a + Math.pow(x, -SOFT_P), 0), -1 / SOFT_P);
  }
  return { value: gross - ss.bills.total, shutdown: ss.shutdown, temp: ss.temp };
}

/** Best clock for the given machine: highest soft net income that stays below `safeTemp`. */
export function bestClock(s: GameState, m: Machine, safeTemp = 82): number {
  let best = CLOCK_MIN;
  let bestV = -Infinity;
  for (let c = CLOCK_MIN; c <= CLOCK_MAX + 1e-9; c += 0.05) {
    const r = softNet(s, m, c);
    if (r.shutdown || r.temp > safeTemp) continue;
    if (r.value > bestV + 1e-12) {
      bestV = r.value;
      best = c;
    }
  }
  return Math.round(best * 100) / 100;
}

export interface Plan {
  weights: Record<JobId, number>;
  clock: number;
  value: number;
}

function withJobs(s: GameState, weights: Record<JobId, number>, m: Machine): GameState {
  return { ...s, jobs: weights, machine: m };
}

/** Pick a job mix (a single job, or the best two blended) and a clock for it. */
export function bestPlan(s: GameState, m: Machine = s.machine): Plan {
  const unlocked = JOBS.filter((j) => jobUnlocked(s, j) && getJob(j.id).price > 0);
  const single = (id: JobId) => ({ ...perJob(0), [id]: 1 });
  const probe = (w: Record<JobId, number>) => softNet(withJobs(s, w, { ...m, clock: 1 }), { ...m, clock: 1 }, 1).value;
  const scored = unlocked.map((j) => ({ id: j.id, v: probe(single(j.id)) })).sort((a, b) => b.v - a.v);
  let weights = single(scored[0]?.id ?? 'web');
  if (scored.length > 1) {
    let bestV = scored[0].v;
    for (const f of [0.5, 0.7]) {
      const mix = { ...perJob(0), [scored[0].id]: f, [scored[1].id]: 1 - f };
      const v = probe(mix);
      if (v > bestV * 1.02) {
        bestV = v;
        weights = mix;
      }
    }
  }
  // Volunteer work earns the reputation that security work needs.
  const sec = getJob('security');
  if (yearOf(s) >= sec.unlockYear && s.reputation < sec.unlockRep) {
    const scale = 0.85;
    weights = Object.fromEntries(Object.entries(weights).map(([k, v]) => [k, v * scale])) as Record<JobId, number>;
    weights.volunteer = 0.15;
  }
  const st = withJobs(s, weights, m);
  const clock = bestClock(st, m);
  return { weights, clock, value: softNet(st, m, clock).value };
}

/** Value used to compare purchases. */
export function potentialIncome(s: GameState, m: Machine = s.machine): number {
  return bestPlan(s, m).value;
}

/** Share of the current upgrades a new tier is assumed to have when the greedy buyer values it. */
export const TIER_PROJECTION = 0.4;

export interface Choice {
  action: Action;
  label: string;
  cost: number;
  delta: number;
  payback: number;
  /** Action needed first (a locked upgrade needs its slot). */
  prerequisite?: Action;
}

/** Every purchase the greedy-ROI strategy would consider right now. */
export function candidates(s: GameState, plan: Plan): Choice[] {
  const base = plan.value;
  const out: Choice[] = [];
  const planned = { ...s, jobs: plan.weights };
  for (const u of UPGRADES) {
    if (isMaxed(s, u.id)) continue;
    const locked = isLocked(s, u.id);
    const slotC = locked && u.slot ? slotCost(s, u.slot) : 0;
    const cost = upgradeCost(s, u.id) + slotC;
    const hypo: Machine = {
      ...s.machine,
      owned: { ...s.machine.owned, [u.id]: s.machine.owned[u.id] + 1 },
      unlocked: { ...s.machine.unlocked },
    };
    if (u.slot) hypo.unlocked[u.slot] = true;
    const delta = potentialIncome(planned, hypo) - base;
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
  if (nt && !tierLockReason(s, nt)) {
    // A new tier is judged by what it becomes once developed, not by its stock state.
    const fresh = newMachine(nt.id, s.machine.owned.fastRestart);
    for (const u of UPGRADES) {
      if (u.id === 'fastRestart') continue;
      fresh.owned[u.id] = Math.max(fresh.owned[u.id], Math.min(Math.floor(s.machine.owned[u.id] * TIER_PROJECTION), u.max(getTier(nt.id))));
    }
    fresh.unlocked = {
      memory: fresh.unlocked.memory || s.machine.unlocked.memory,
      uplink: fresh.unlocked.uplink || s.machine.unlocked.uplink,
      power: fresh.unlocked.power || s.machine.unlocked.power,
    };
    const price = tierPrice(s, nt);
    const delta = potentialIncome(planned, fresh) - base;
    out.push({ action: { type: 'buyTier' }, label: `Tier: ${nt.name}`, cost: price, delta, payback: delta > 1e-12 ? price / delta : Infinity });
  }
  return out;
}

export interface Decision {
  plan: Plan;
  buy?: Choice;
}

/**
 * "Always buy best payback" among options reachable within `maxWaitSec` of income.
 * It waits for the best reachable one rather than buying a worse one now, and saves for a
 * much better deal (such as a new tier) when that is within `maxSaveSec`.
 */
export function greedyDecision(s: GameState, income: number, maxWaitSec = 40, maxSaveSec = 40): Decision {
  const plan = bestPlan(s);
  const list = candidates(s, plan);
  const useful = list.filter((c) => Number.isFinite(c.payback)).sort((a, b) => a.payback - b.payback);
  const reachable = useful.filter((c) => c.cost <= s.money + income * maxWaitSec);
  const best = reachable[0];
  const top = useful[0];
  const saving = top && top !== best && top.cost <= s.money + income * maxSaveSec && top.payback * 3 < (best ? best.payback : Infinity);
  let pick: Choice | undefined = !saving && best && best.cost <= s.money ? best : undefined;
  // Buy a needed slot first so a bundle purchase does not become one long wait.
  if (!pick && !saving && best?.prerequisite?.type === 'unlockSlot') {
    const slotC = slotCost(s, best.prerequisite.slot);
    if (slotC <= s.money) pick = { action: best.prerequisite, label: `Unlock ${best.prerequisite.slot} slot`, cost: slotC, delta: 0, payback: 0 };
  }
  return { plan, buy: pick };
}

/** Apply a decision's actions. Returns the new state. */
export function execute(s: GameState, d: Decision): GameState {
  let st = s;
  if (Math.abs(st.machine.clock - d.plan.clock) > 1e-9) st = apply(st, { type: 'setClock', clock: d.plan.clock }).state;
  for (const j of JOBS) {
    const w = d.plan.weights[j.id] ?? 0;
    if (Math.abs((st.jobs[j.id] ?? 0) - w) > 1e-9) {
      const r = apply(st, { type: 'setJob', job: j.id, weight: w });
      if (r.ok) st = r.state;
    }
  }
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
