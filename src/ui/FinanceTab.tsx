import { SECONDS_PER_MONTH } from '../data/constants';
import { fmtMoney } from '../util/format';
import { derived, game } from './store';

function Row(p: { label: string; per: number; neg?: boolean; testid?: string }) {
  const sign = p.neg ? '-' : '';
  return (
    <tr data-testid={p.testid}>
      <td>{p.label}</td>
      <td class="num r">{sign}{fmtMoney(p.per)}/s</td>
      <td class="num r dim">{sign}{fmtMoney(p.per * SECONDS_PER_MONTH)}/mo</td>
    </tr>
  );
}

export function FinanceTab() {
  const d = derived.value;
  const g = game.value;
  const b = d.bills;
  const losing = d.net < -1e-9 && g.machine.status !== 'shutdown';
  return (
    <>
      <div class={`reason ${d.net < 0 ? 'bad' : ''}`} role="status" data-testid="finance-status">
        {d.net < 0
          ? `Losing ${fmtMoney(-d.net)} every second${g.money <= 0 ? ' with no cash left' : ''}.${losing ? ' This setup costs more than it earns: change the job mix or lower the clock.' : ''}`
          : `Making ${fmtMoney(d.net)} a second after bills.`}
      </div>
      <table class="fin">
        <tbody>
          <Row label="Income from jobs" per={d.income} testid="fin-income" />
          <Row label="Electricity" per={b.power} neg />
          <Row label="Space rent" per={b.space} neg />
          <Row label="Bandwidth" per={b.bandwidth} neg />
          <Row label="Staff" per={b.staff} neg />
          <tr class="total" data-testid="fin-net">
            <td>Net</td>
            <td class="num r" style={`color:${d.net < 0 ? 'var(--danger)' : 'var(--money)'}`}>{d.net < 0 ? '-' : ''}{fmtMoney(Math.abs(d.net))}/s</td>
            <td class="num r dim">{fmtMoney(d.net * SECONDS_PER_MONTH)}/mo</td>
          </tr>
        </tbody>
      </table>
      <p class="dim">A game month is {SECONDS_PER_MONTH} seconds. Electricity follows the market price ({(g.market.powerPrice * 100).toFixed(1)}¢/kWh before events). Money never drops below zero yet; loans arrive in a later update.</p>
      <h2>By job</h2>
      <table class="fin">
        <tbody>
          {d.jobs.map((j) => (
            <Row key={j.id} label={`${j.id} (${(j.share * 100).toFixed(0)}%)`} per={j.income} />
          ))}
        </tbody>
      </table>
    </>
  );
}
