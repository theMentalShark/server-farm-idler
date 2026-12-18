import fs from 'node:fs';
let p = 'src/sim/derive.ts';
let s = fs.readFileSync(p, 'utf8');
const lines = s.split('\n');
const startIdx = lines.findIndex((l) => l.includes('The stage whose removal')) - 1; // the "/**" line
const endIdx = lines.findIndex((l) => l.startsWith('const STAGE_TEXT'));
if (startIdx < 0 || endIdx < 0) throw new Error('markers not found');
const block = `export type Util = Record<Exclude<Stage, 'heat'>, number>;

/**
 * How full each stage is, 0 to 1, averaged over the running jobs and weighted by what they earn.
 * A job uses its stage at throughput / capacity, so a stage that stops a job is at 100%. The
 * bottleneck is the fullest stage, and the same numbers are shown in the schematic, so the
 * highlight and the boxes always agree. With one job this is simply its smallest capacity.
 */
export function stageUtilisation(jobs: JobResult[]): Util {
  const wsum = jobs.reduce((a, j) => a + j.income, 0);
  const tsum = jobs.reduce((a, j) => a + j.throughput, 0);
  const weight = (j: JobResult) => (wsum > 0 ? j.income / wsum : tsum > 0 ? j.throughput / tsum : 1 / jobs.length);
  const out: Util = { demand: 0, network: 0, memory: 0, compute: 0 };
  for (const j of jobs) {
    const caps = capsOf(j);
    STAGES.forEach((st, i) => {
      // A stage that offers nothing is, by definition, completely used.
      const u = caps[i] <= 1e-12 ? 1 : Math.min(1, j.throughput / caps[i]);
      out[st] += weight(j) * u;
    });
  }
  return out;
}

/** The fullest stage; ties go in the order demand, network, memory, compute. */
export function pickBottleneck(jobs: JobResult[]): Exclude<Stage, 'heat'> {
  const u = stageUtilisation(jobs);
  let best = STAGES[0];
  for (const st of STAGES) if (u[st] > u[best] + 1e-9) best = st;
  return best;
}
`.split('\n');
lines.splice(startIdx, endIdx - startIdx, ...block, '');
s = lines.join('\n');
const rep = (a, b) => { if (!s.includes(a)) throw new Error('missing: ' + a); s = s.replace(a, () => b); };
rep("  const stage = pickBottleneck(jobs);", "  const utilisation = stageUtilisation(jobs);\n  const stage = pickBottleneck(jobs);");
rep("throughput, income, bills, net: income - bills.total, jobs, bottleneck,", "throughput, income, bills, net: income - bills.total, jobs, bottleneck, utilisation,");
fs.writeFileSync(p, s);

p = 'src/sim/types.ts';
s = fs.readFileSync(p, 'utf8');
rep("  bottleneck: Stage;\n  effClock", "  bottleneck: Stage;\n  /** How full each stage is (0 to 1), averaged over the running jobs by income. */\n  utilisation: Record<Exclude<Stage, 'heat'>, number>;\n  effClock");
fs.writeFileSync(p, s);

p = 'src/ui/Schematic.tsx';
s = fs.readFileSync(p, 'utf8');
rep("sub={`serves ${fmt(d.networkCap)} req/s`}", "sub={`${pct(d.utilisation.network)} used · serves ${fmt(d.networkCap)} req/s`}");
rep("sub={`serves ${fmt(d.memoryCap)} req/s`}", "sub={`${pct(d.utilisation.memory)} used · serves ${fmt(d.memoryCap)} req/s`}");
rep("sub={`marketing ${m.owned.marketing}`}", "sub={`${pct(d.utilisation.demand)} served · marketing ${m.owned.marketing}`}");
rep("serves {fmt(d.computeCap)} req/s</text>", "{pct(d.utilisation.compute)} used · serves {fmt(d.computeCap)} req/s</text>");
rep("function Link(", "const pct = (u: number) => `${Math.round(u * 100)}%`;\n\nfunction Link(");
fs.writeFileSync(p, s);
