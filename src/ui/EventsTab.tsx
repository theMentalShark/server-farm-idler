import { ERAS, eraAt } from '../data/eras';
import { getEvent } from '../data/events';
import { JOBS } from '../data/jobs';
import { GEN_YEARS, SOCKET_NAMES } from '../data/parts';
import { dateLabel, yearOf } from '../sim';
import { fmtDuration } from '../util/format';
import { game } from './store';

export function EventsTab() {
  const g = game.value;
  const era = eraAt(yearOf(g));
  const a = g.events.active;
  const p = g.events.pending;
  return (
    <>
      <div class="card" data-testid="era">
        <div>
          <h3>{dateLabel(g)} · {era.name} era</h3>
          <p>{era.blurb} The calendar only runs while the game is open.</p>
        </div>
      </div>
      {a && (
        <div class="reason warn" data-testid="event-active">
          <b>{getEvent(a.id).name}</b>: {getEvent(a.id).blurb} {fmtDuration(Math.max(0, a.endsAt - g.calendar))} left.
        </div>
      )}
      {p && (
        <div class="reason" data-testid="event-pending">
          Incoming: <b>{getEvent(p.id).name}</b> in {fmtDuration(Math.max(0, p.startsAt - g.calendar))}. {getEvent(p.id).blurb}
        </div>
      )}
      {!a && !p && <p class="dim">No event right now.</p>}
      <h2>Market prices</h2>
      <table class="fin">
        <tbody>
          {JOBS.filter((j) => j.price > 0).map((j) => (
            <tr key={j.id}>
              <td>{j.name}</td>
              <td class="num r">{(g.market.priceMul[j.id] * 100).toFixed(0)}%</td>
            </tr>
          ))}
          <tr>
            <td>Electricity</td>
            <td class="num r">{(g.market.powerPrice * 100).toFixed(1)}¢/kWh</td>
          </tr>
        </tbody>
      </table>
      <h2>Hardware by era</h2>
      <table class="fin">
        <tbody>
          {GEN_YEARS.map((y, i) => (
            <tr key={y}>
              <td>Generation {i + 1} ({SOCKET_NAMES[i]})</td>
              <td class="num r">{yearOf(g) >= y ? 'available' : `from ${y}`}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h2>Eras</h2>
      <p class="dim">{ERAS.map((e) => `${e.startYear}: ${e.name}`).join(' · ')}</p>
      <h2>Recent events</h2>
      {g.events.history.length === 0 ? <p class="dim">Nothing yet.</p> : (
        <ul class="hist">
          {[...g.events.history].reverse().map((h, i) => (
            <li key={i}>{getEvent(h.id).name} <span class="dim">({fmtDuration(g.calendar - h.at)} ago)</span></li>
          ))}
        </ul>
      )}
    </>
  );
}
