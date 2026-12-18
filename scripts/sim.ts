/* Headless balance runner: npm run sim -- --hours 2 --strategy greedy-roi --seed 1 */
import { DT } from '../src/data/constants';
import { TIERS } from '../src/data/tiers';
import { derive, newGame, step, greedyDecision, execute } from '../src/sim';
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
const seed = Number(opt('seed', '1'));
const quiet = args.includes('--quiet');
if (strategy !== 'greedy-roi') {
  console.error(`unknown strategy ${strategy}`);
  process.exit(2);
}

interface Purchase {
  t: number;
  label: string;
  cost: number;
  income: number;
  bottleneck: Stage;
}
const rng = createRng(seed);
let s: GameState = newGame(seed);
const purchases: Purchase[] = [];
const samples: { t: number; income: number }[] = [];
const share: Record<string, number> = { demand: 0, network: 0, memory: 0, compute: 0, heat: 0 };
const tierAt: number[] = [0];
let lastDecision = -1;
const total = hours * 3600;

while (s.gameTime < total) {
  const d = derive(s);
  if (s.gameTime - lastDecision >= 1) {
    lastDecision = s.gameTime;
    const dec = greedyDecision(s, d.income);
    const before = s.stats.purchases;
    const moneyBefore = s.money;
    s = execute(s, dec);
    if (s.stats.purchases > before && dec.buy) {
      const nd = derive(s);
      purchases.push({ t: s.gameTime, label: dec.buy.label, cost: moneyBefore - s.money, income: nd.income, bottleneck: nd.bottleneck });
      if (dec.buy.action.type === 'buyTier') tierAt.push(s.gameTime);
    }
  }
  if (Math.floor(s.gameTime * 10) % 100 === 0) samples.push({ t: s.gameTime, income: d.income });
  share[d.bottleneck] += DT;
  s = step(s, DT, rng);
}

const failures: string[] = [];
const times = purchases.map((p) => p.t);
const gaps = times.map((t, i) => t - (i === 0 ? 0 : times[i - 1]));
const early = gaps.filter((_, i) => times[i] <= 900);
const longEarly = purchases.filter((_p, i) => times[i] <= 900 && gaps[i] > 60);
if (longEarly.length > 0) failures.push(`dead zone: gaps over 60 s in the first 15 minutes: ` + longEarly.map((p) => `${gaps[purchases.indexOf(p)].toFixed(0)} s before ${p.label} at ${fmtDuration(p.t)}`).join('; '));
if (early.length > 0) {
  const sorted = [...early].sort((a, b) => a - b);
  const med = sorted[Math.floor(sorted.length / 2)];
  if (med < 15 || med > 60) failures.push(`median early gap ${med.toFixed(1)} s is outside 15 to 60 s`);
}
const late = gaps.filter((_, i) => times[i] > 900);
if (late.some((g) => g > 600)) failures.push(`a gap over 10 minutes after minute 15 (max ${Math.max(...late).toFixed(0)} s)`);
for (let i = 0; i < samples.length; i++) {
  if (samples[i].t < 120 || samples[i].income <= 0) continue;
  const j = samples.findIndex((x) => x.t >= samples[i].t + 300);
  if (j < 0) break;
  if (samples[j].income > samples[i].income * 10) {
    failures.push(`runaway: income grew ${(samples[j].income / samples[i].income).toFixed(1)}x between ${fmtDuration(samples[i].t)} and ${fmtDuration(samples[j].t)}`);
    break;
  }
}
for (const st of ['demand', 'network', 'memory', 'compute']) {
  const frac = share[st] / total;
  if (frac > 0.7) failures.push(`${st} is the bottleneck ${(frac * 100).toFixed(0)}% of the run (limit 70%)`);
  if (frac === 0) failures.push(`${st} was never the bottleneck`);
}
if (tierAt.length !== TIERS.length) failures.push(`tier ${TIERS.length} not reached (got tier ${tierAt.length})`);
else if (tierAt[tierAt.length - 1] < 1800) failures.push(`tier ${TIERS.length} reached in ${fmtDuration(tierAt[tierAt.length - 1])}, under 30 minutes`);

if (!quiet) {
  console.log(`seed ${seed}, ${hours} h, strategy ${strategy}`);
  console.log('time      cost      income/s  bottleneck  purchase');
  const showAll = args.includes('--all');
  purchases.forEach((p, i) => {
    if (showAll || i < 12 || /Tier/.test(p.label) || i % 25 === 0)
      console.log(`${fmtDuration(p.t).padEnd(9)} ${('$' + fmt(p.cost)).padEnd(9)} ${('$' + fmt(p.income)).padEnd(9)} ${p.bottleneck.padEnd(11)} ${p.label}`);
  });
  console.log(`\npurchases ${purchases.length}, shutdowns ${s.stats.shutdowns}, final income $${fmt(derive(s).income)}/s, total earned $${fmt(s.totalEarned)}`);
  console.log('tier reached at: ' + tierAt.map((t, i) => `${TIERS[i].name} ${fmtDuration(t)}`).join(', '));
  console.log('bottleneck share: ' + Object.entries(share).map(([k, v]) => `${k} ${((v / total) * 100).toFixed(0)}%`).join(', '));
  const sorted = [...gaps].sort((a, b) => a - b);
  console.log(`gaps: median ${sorted[Math.floor(sorted.length / 2)]?.toFixed(0)} s, max ${Math.max(...gaps).toFixed(0)} s`);
}
if (failures.length > 0) {
  console.log('\nFAIL');
  for (const f of failures) console.log(' - ' + f);
  process.exit(1);
}
console.log('\nPASS');
