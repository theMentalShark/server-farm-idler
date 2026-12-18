import { steadyState } from '../sim';
import { CLOCK_MAX, CLOCK_MIN } from '../data/constants';
import { fmtMoney } from '../util/format';
import { buildParts } from '../sim';
import { Schematic } from './Schematic';
import { derived, dispatch, game } from './store';

function ClockControl() {
  const g = game.value;
  const clock = g.machine.clock;
  const ss = steadyState(g, g.machine, clock);
  const income = ss.shutdown ? 0 : ss.throughput * g.market.billingPerReq;
  return (
    <div class="clock">
      <label for="clock">
        Clock speed <b class="num" data-testid="clock-value">{(clock * 100).toFixed(0)}%</b>
      </label>
      <input
        id="clock" type="range" min={CLOCK_MIN} max={CLOCK_MAX} step="0.05" value={clock}
        onInput={(e) => dispatch({ type: 'setClock', clock: Number((e.target as HTMLInputElement).value) })}
      />
      <div class={`pred num${ss.shutdown ? ' danger' : ''}`} data-testid="clock-prediction">
        {ss.shutdown
          ? `Will overheat: the machine would cycle through shutdowns (${ss.power.toFixed(0)}W draw).`
          : `Settles at ${ss.temp.toFixed(0)}°C, ${ss.power.toFixed(0)}W, ${fmtMoney(income)}/s${ss.limiter === 'power' ? ' (power-limited)' : ss.limiter === 'heat' ? ' (heat-throttled)' : ''}.`}
      </div>
    </div>
  );
}

export function MachineTab(p: { go: (t: 'build' | 'shop') => void }) {
  const d = derived.value;
  const g = game.value;
  const status = g.machine.status;
  const cls = status === 'shutdown' ? 'bad' : d.limiter !== 'none' ? 'warn' : '';
  if (d.missing) {
    const empty = buildParts(g.machine.build).length === 0 && g.inventory.length === 0;
    return (
      <div class="empty-state" data-testid="no-computer">
        <h2>{empty ? 'You have no computer yet' : 'Your computer is not finished'}</h2>
        <p data-testid="reason">{d.missing}</p>
        <p class="dim">Buy parts in the Shop and they install into the Build. Pick a case first, then a board that fits it, then a CPU, memory, a power supply and a cooler. Cheaper and smaller is fine to start: you can sell parts later to upgrade.</p>
        <div class="row">
          <button class="btn money" onClick={() => p.go('shop')} data-testid="go-shop">Open the Shop</button>
          <button class="btn" onClick={() => p.go('build')} data-testid="go-build">See your build</button>
        </div>
      </div>
    );
  }
  return (
    <>
      <Schematic />
      <div class={`reason ${cls}`} role="status" data-testid="reason">{d.reason}</div>
      <ClockControl />
    </>
  );
}
