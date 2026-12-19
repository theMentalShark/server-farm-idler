import { apply, roomCapacity, steadyState, usedByOthers } from '../sim';
import { getPart } from '../data/parts';
import { getRoom } from '../data/rooms';
import { CLOCK_MAX, CLOCK_MIN } from '../data/constants';
import { fmtMoney } from '../util/format';
import { buildParts } from '../sim';
import { Schematic } from './Schematic';
import { derived, dispatch, game } from './store';

/** The machines in the room: pick one to look at and change, or add another. */
function MachineBar() {
  const g = game.value;
  const all = [g.machine, ...g.others].sort((a, b) => a.id - b.id);
  const used = usedByOthers(g) + (g.machine.build.case ? getPart(g.machine.build.case.def).size! : 0);
  const add = apply(g, { type: 'addMachine' });
  if (all.length === 1 && !add.ok && !g.machine.build.case) return null;
  return (
    <div data-testid="machine-bar">
      <div class="chips">
        {all.map((m) => (
          <button key={m.id} class={`chip${m.id === g.machine.id ? ' on' : ''}`} onClick={() => dispatch({ type: 'selectMachine', id: m.id })} data-testid={`machine-${m.id}`}>
            #{m.id} {m.build.case ? getPart(m.build.case.def).name : 'empty'}{m.status === 'shutdown' ? ' ⚠' : ''}
          </button>
        ))}
        <button class="chip" disabled={!add.ok} onClick={() => dispatch({ type: 'addMachine' })} data-testid="add-machine">+ Machine</button>
      </div>
      <p class="dim num" data-testid="room-used">{getRoom(g.room).name}: {used}/{roomCapacity(g)} units used{!add.ok && g.machine.build.case ? ` · ${add.reason}` : ''}</p>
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

function MoneyCard() {
  const d = derived.value;
  const b = d.bills;
  const rows: [string, number, string][] = [
    ['Electricity', b.power, 'power'],
    ['Rent', b.space, 'space'],
    ['Bandwidth', b.bandwidth, 'bandwidth'],
    ['Admin staff', b.staff, 'staff'],
  ];
  const worst = [...rows].sort((a, c) => c[1] - a[1])[0];
  const advice: Record<string, string> = {
    power: 'Electricity is the biggest bill. The CPUs draw little when idle and a lot when busy, so more customers (marketing) or a lower clock speed help.',
    space: 'Rent is the biggest bill. A smaller room costs less, but your case has to fit in it.',
    bandwidth: 'Bandwidth is billed on the traffic you actually send, so it grows with income.',
    staff: 'The admin for this case costs more than the machine earns. A smaller case needs no admin.',
  };
  const losing = d.net < 0;
  return (
    <div class={`card moneycard${losing ? ' bad' : ''}`} data-testid="money-card">
      <div style="flex:1">
        <h3>Where the money goes</h3>
        <p class="num">Earning {fmtMoney(d.income)}/s · spending {fmtMoney(b.total)}/s · net <b>{fmtMoney(d.net)}/s</b></p>
        <p class="dim num">{rows.map(([n, v]) => `${n} ${fmtMoney(v)}`).join(' · ')}</p>
        {losing && (
          <p class="nogain" data-testid="losing-why">
            You are losing money. {d.income < 1e-9 ? 'Nothing is being earned right now. ' : d.demand < 1 ? '' : `Customers want ${d.demand.toFixed(0)} req/s and you serve ${d.throughput.toFixed(0)}. `}
            {worst[1] > 0 ? advice[worst[2]] : ''}
          </p>
        )}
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
      <>
      <MachineBar />
      <div class="empty-state" data-testid="no-computer">
        <h2>{empty ? 'You have no computer yet' : 'Your computer is not finished'}</h2>
        <p data-testid="reason">{d.missing}</p>
        <p class="dim">Buy parts in the Shop and they install into the Build. Pick a case first, then a board that fits it, then a CPU, memory, a power supply and a cooler. Cheaper and smaller is fine to start: you can sell parts later to upgrade.</p>
        <div class="row">
          <button class="btn money" onClick={() => p.go('shop')} data-testid="go-shop">Open the Shop</button>
          <button class="btn" onClick={() => p.go('build')} data-testid="go-build">See your build</button>
        </div>
      </div>
      </>
    );
  }
  return (
    <>
      <MachineBar />
      <Schematic />
      <div class={`reason ${cls}`} role="status" data-testid="reason">{d.reason}</div>
      <MoneyCard />
      <ClockControl />
    </>
  );
}
