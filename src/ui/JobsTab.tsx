import { JOBS } from '../data/jobs';
import { jobLockReason } from '../sim';
import { fmt, fmtMoney } from '../util/format';
import { derived, dispatch, game } from './store';

export function JobsTab() {
  const g = game.value;
  const d = derived.value;
  return (
    <>
      <p class="dim">Split your machine between jobs. Each job needs a different mix of network, memory and CPU, so the best split depends on your hardware. Unused share is wasted.</p>
      {d.repRate > 0 && <p class="num">Reputation <b>{fmt(g.reputation)}</b> (+{d.repRate.toFixed(2)}/s)</p>}
      {JOBS.map((j) => {
        const lock = jobLockReason(g, j);
        const run = d.jobs.find((r) => r.id === j.id);
        const w = g.jobs[j.id] ?? 0;
        return (
          <div class="card jobcard" key={j.id} data-testid={`job-${j.id}`}>
            <div style="flex:1;min-width:0">
              <h3>{j.name} {run && <span class="num dim">{(run.share * 100).toFixed(0)}% of machine</span>}</h3>
              <p>{j.blurb}</p>
              <p class="num dim">
                needs: net ×{j.net} · mem ×{j.mem} · cpu ×{j.cpu} · pays ×{j.price}
                {j.spiky > 0 ? ' · spiky demand' : ''}
              </p>
              {lock ? (
                <p class="nogain" data-testid={`job-lock-${j.id}`}>Locked. {lock}</p>
              ) : (
                <>
                  <input
                    type="range" min="0" max="1" step="0.05" value={w} aria-label={`${j.name} share`}
                    data-testid={`job-slider-${j.id}`}
                    onInput={(e) => dispatch({ type: 'setJob', job: j.id, weight: Number((e.target as HTMLInputElement).value) })}
                    style="width:100%;height:44px;accent-color:var(--data)"
                  />
                  {run && (
                    <p class="num">
                      {fmt(run.throughput)} of {fmt(run.demand)} req/s · {fmtMoney(run.price)}/req ·{' '}
                      <span class="gain">{fmtMoney(run.income)}/s</span>
                      {run.repRate > 0 ? ` · +${run.repRate.toFixed(2)} rep/s` : ''}
                    </p>
                  )}
                </>
              )}
            </div>
          </div>
        );
      })}
    </>
  );
}
