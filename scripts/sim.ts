/* Headless balance runner:
 *   npm run sim -- --hours 2 --strategy greedy-roi --seed 1      one seed, full timeline
 *   npm run sim -- --hours 2 --strategy greedy-roi --seeds 3     seeds 1..3, summary only (default)
 */
import { DT } from '../src/data/constants';
import { JOBS } from '../src/data/jobs';
import { GEN_YEARS } from '../src/data/parts';
const GENS = GEN_YEARS.map((y, i) => ({ name: `Generation ${i + 1} (${y})` }));
import { derive, newGame, step, greedyDecision, execute, dateLabel } from '../src/sim';
import type { GameState, Stage } from '../src/sim';
import { createRng } from '../src/util/rng';
import { fmt, fmtDuration } from '../src/util/format';

const args = process.argv.slice(2);
const opt = (name: string, def: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};
const hours = Number(opt('hours', '2'));
const strategy = opt('strategy', 'greedy-roi');
const single = args.includes('--seed');
const seeds = single ? [Number(opt('seed', '1'))] : Array.from({ length: Number(opt('seeds', '3')) }, (_, i) => i + 1);
const showAll = args.includes('--all');
if (strategy !== 'greedy-roi') {
  console.error(`unknown strategy ${strategy}`);
  process.exit(2);
}
const DECIDE_EVERY = 2;

interface Purchase { t: number; label: string; cost: number; net: number; bottleneck: Stage }

function runSeed(seed: number, verbose: boolean): string[] {
  const rng = createRng(seed);
  let s: GameState = newGame(seed);
  const purchases: Purchase[] = [];
  const samples: { t: number; net: number }[] = [];
  const share: Record<string, number> = { demand: 0, network: 0, memory: 0, compute: 0, disk: 0, heat: 0 };
  const jobTime: Record<string, number> = {};
  const powerShare: { inc: number; pow: number }[] = GENS.map(() => ({ inc: 0, pow: 0 }));
  const tierAt: number[] = [];
  const eventsSeen = new Set<string>();
  let lastDecision = -DECIDE_EVERY;
  let brokeFor = 0;
  let worstBroke = 0;
  let lossTime = 0;
  const total = hours * 3600;

  while (s.gameTime < total) {
    const d = derive(s);
    if (s.gameTime - lastDecision >= DECIDE_EVERY) {
      lastDecision = s.gameTime;
      const dec = greedyDecision(s, Math.max(d.net, d.income * 0.5, 1e-6));
      const before = s.stats.purchases;
      s = execute(s, dec);
      if (s.stats.purchases > before && dec.buy) {
        const nd = derive(s);
        purchases.push({ t: s.gameTime, label: dec.buy.label, cost: dec.buy.cost, net: nd.net, bottleneck: nd.bottleneck });
        if (!nd.missing && tierAt.length === s.gen) tierAt.push(s.gameTime);
        while (!nd.missing && tierAt.length <= s.gen) tierAt.push(s.gameTime);
      }
    }
    if (Math.floor(s.gameTime * 10) % 100 === 0) samples.push({ t: s.gameTime, net: d.net });
    share[d.bottleneck] += DT;
    for (const j of d.jobs) jobTime[j.id] = (jobTime[j.id] ?? 0) + DT * j.share;
    const ti = s.gen;
    if (d.income > 0) {
      powerShare[ti].inc += d.income * DT;
      powerShare[ti].pow += d.bills.power * DT;
    }
    if (d.net < 0) lossTime += DT;
    if (s.money < 0.5 && d.net < 0) {
      brokeFor += DT;
      worstBroke = Math.max(worstBroke, brokeFor);
    } else brokeFor = 0;
    if (s.events.active) eventsSeen.add(s.events.active.id);
    s = step(s, DT, rng);
  }

  const failures: string[] = [];
  // A platform change or a first build is several purchases in one go. Purchases within 6 s of each other are one shopping trip,
  // so the pacing checks measure the time between decisions, not between parts.
  const trips: Purchase[] = [];
  for (const p of purchases) {
    const last = trips[trips.length - 1];
    if (last && p.t - (last as Purchase & { end?: number }).end! <= 6) (last as Purchase & { end?: number }).end = p.t;
    else trips.push({ ...p, end: p.t } as Purchase & { end?: number });
  }
  const times = trips.map((p) => p.t);
  const gaps = times.map((t, i) => t - (i === 0 ? 0 : (trips[i - 1] as Purchase & { end?: number }).end!));
  // The opening build (the first two minutes) spends the starting cash in a burst, so it is not part of the pacing checks.
  const OPENING = 120;
  const longEarly = trips.filter((_p, i) => times[i] > OPENING && times[i] <= 900 && gaps[i] > 60);
  if (longEarly.length > 0) failures.push(`dead zone: gaps over 60 s in the first 15 minutes: ` + longEarly.map((p) => `${gaps[trips.indexOf(p)].toFixed(0)} s before ${p.label} at ${fmtDuration(p.t)}`).join('; '));
  const early = gaps.filter((_, i) => times[i] > OPENING && times[i] <= 900).sort((a, b) => a - b);
  if (early.length > 0) {
    const med = early[Math.floor(early.length / 2)];
    if (med < 15 || med > 60) failures.push(`median early gap ${med.toFixed(1)} s is outside 15 to 60 s`);
  }
  // Once the last tier has been developed for 20 minutes the content is used up (later phases add more), so stop counting.
  const contentEnd = (tierAt.length === GENS.length ? tierAt[tierAt.length - 1] : total) + 1200;
  const longLate = trips.filter((_p, i) => times[i] > 900 && times[i] <= contentEnd && gaps[i] > 600);
  if (longLate.length > 0) failures.push(`gaps over 10 minutes after minute 15: ` + longLate.map((p) => `${gaps[trips.indexOf(p)].toFixed(0)} s before ${p.label} at ${fmtDuration(p.t)}`).join('; '));
  // Compare 150 s averages (longer than any event but the longest), so a brief outage does not look like growth.
  const avg = (from: number) => {
    const w = samples.filter((x) => x.t >= from && x.t < from + 150);
    return w.length > 0 ? w.reduce((a, x) => a + x.net, 0) / w.length : 0;
  };
  for (let t = 120; t + 450 <= total; t += 30) {
    const a = avg(t);
    const b = avg(t + 300);
    if (a > 0 && b > a * 10) {
      failures.push(`runaway: net income grew ${(b / a).toFixed(1)}x between ${fmtDuration(t)} and ${fmtDuration(t + 300)}`);
      break;
    }
  }
  for (const st of ['demand', 'network', 'memory', 'compute', 'disk']) {
    const frac = share[st] / total;
    if (frac > 0.7) failures.push(`${st} is the bottleneck ${(frac * 100).toFixed(0)}% of the run (limit 70%)`);
    if (frac === 0) failures.push(`${st} was never the bottleneck`);
  }
  if (tierAt.length !== GENS.length) failures.push(`generation ${GENS.length} not reached (got generation ${tierAt.length})`);
  else if (tierAt[tierAt.length - 1] < 1800) failures.push(`generation ${GENS.length} reached in ${fmtDuration(tierAt[tierAt.length - 1])}, under 30 minutes`);
  if (purchases.length === 0 || purchases[0].t > 10) failures.push(`the first computer was not built within 10 s (${purchases[0] ? fmtDuration(purchases[0].t) : 'never'})`);
  powerShare.forEach((p, i) => {
    if (p.inc > 0 && p.pow / p.inc > 0.4) failures.push(`power is ${((p.pow / p.inc) * 100).toFixed(0)}% of income in generation ${i + 1} (limit 40%)`);
  });
  if (worstBroke > 120) failures.push(`broke for ${worstBroke.toFixed(0)} s with negative net income`);
  const usedJobs = Object.entries(jobTime).filter(([, t]) => t > total * 0.03).map(([k]) => k);
  if (usedJobs.length < 3) failures.push(`only ${usedJobs.length} job types used for more than 3% of the run (${usedJobs.join(', ')})`);
  if (eventsSeen.size < 3) failures.push(`only ${eventsSeen.size} different events happened`);

  if (verbose) {
    console.log(`seed ${seed}, ${hours} h, strategy ${strategy}`);
    console.log('time      cost      net/s     bottleneck  purchase');
    purchases.forEach((p, i) => {
      if (showAll || i < 12 || /Platform|First/.test(p.label) || i % 25 === 0)
        console.log(`${fmtDuration(p.t).padEnd(9)} ${('$' + fmt(p.cost)).padEnd(9)} ${('$' + fmt(p.net)).padEnd(9)} ${p.bottleneck.padEnd(11)} ${p.label}`);
    });
  }
  const sortedGaps = [...gaps].sort((a, b) => a - b);
  console.log(
    `seed ${seed}: purchases ${purchases.length}, shutdowns ${s.stats.shutdowns}, final net $${fmt(derive(s).net)}/s, earned $${fmt(s.totalEarned)}, date ${dateLabel(s)}, reputation ${fmt(s.reputation)}`,
  );
  console.log('  generations: ' + tierAt.map((t, i) => `${GENS[i].name} ${fmtDuration(t)}`).join(', '));
  console.log('  bottleneck: ' + Object.entries(share).map(([k, v]) => `${k} ${((v / total) * 100).toFixed(0)}%`).join(', ') + ` | losing money ${((lossTime / total) * 100).toFixed(0)}% of the time`);
  console.log('  jobs: ' + JOBS.map((j) => `${j.id} ${(((jobTime[j.id] ?? 0) / total) * 100).toFixed(0)}%`).join(', ') + ` | events: ${[...eventsSeen].join(', ')}`);
  console.log(`  gaps: median ${sortedGaps[Math.floor(sortedGaps.length / 2)]?.toFixed(0)} s, max ${Math.max(...gaps).toFixed(0)} s`);
  return failures.map((f) => `seed ${seed}: ${f}`);
}

const all: string[] = [];
for (const seed of seeds) all.push(...runSeed(seed, single));
if (all.length > 0) {
  console.log('\nFAIL');
  for (const f of all) console.log(' - ' + f);
  process.exit(1);
}
console.log('\nPASS');
