import { steadyState } from '../sim';
import { nextTier } from '../data/tiers';
import { CLOCK_MAX, CLOCK_MIN } from '../data/constants';
import { fmtMoney } from '../util/format';
import { Schematic } from './Schematic';
import { derived, dispatch, game } from './store';

function Goal() {
  const g = game.value;
  const next = nextTier(g.machine.tierId);
  if (!next) return <div class="goal">Top tier reached. Keep upgrading this machine.</div>;
  const pct = Math.min(100, (g.money / next.price) * 100);
  return (
    <div class="goal" data-testid="goal">
      Next goal: <b>{next.name}</b> <span class="num">{fmtMoney(g.money)} / {fmtMoney(next.price)}</span>
      <div class="bar"><i style={`width:${pct}%`} /></div>
    </div>
  );
}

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

export function MachineTab() {
  const d = derived.value;
  const status = game.value.machine.status;
  const cls = status === 'shutdown' ? 'bad' : d.limiter !== 'none' ? 'warn' : '';
  return (
    <>
      <Goal />
      <Schematic />
      <div class={`reason ${cls}`} role="status" data-testid="reason">{d.reason}</div>
      <ClockControl />
    </>
  );
}
