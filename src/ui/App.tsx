import { useState } from 'preact/hooks';
import { fmtDuration, fmtMoney } from '../util/format';
import { getEvent } from '../data/events';
import { getRoom } from '../data/rooms';
import { dateLabel } from '../sim';
import { DataTab } from './DataTab';
import { EventsTab } from './EventsTab';
import { FinanceTab } from './FinanceTab';
import { JobsTab } from './JobsTab';
import { MachineTab } from './MachineTab';
import { BuildTab } from './BuildTab';
import { ShopTab } from './ShopTab';
import { PlanTab } from './PlanTab';
import { away, derived, game, ready, toast } from './store';

export type Tab = 'machine' | 'jobs' | 'build' | 'plan' | 'shop' | 'finance' | 'events' | 'data';
const TABS: { id: Tab; label: string }[] = [
  { id: 'machine', label: 'Machine' },
  { id: 'jobs', label: 'Jobs' },
  { id: 'build', label: 'Build' },
  { id: 'plan', label: 'Plan' },
  { id: 'shop', label: 'Shop' },
  { id: 'finance', label: 'Finance' },
  { id: 'events', label: 'Events' },
  { id: 'data', label: 'Data' },
];

function AwayModal() {
  const a = away.value;
  if (!a) return null;
  return (
    <div class="modal" role="dialog" aria-label="While you were away" data-testid="away">
      <div>
        <h2 style="margin-top:0">While you were away</h2>
        <p>{fmtDuration(a.seconds)} passed{a.capped ? ' (only the first 8 hours count)' : ''}.</p>
        <p class="num" style="color:var(--money)">Earned {fmtMoney(a.earned)}</p>
        <p>{a.shutdowns > 0 ? `The machine overheated ${a.shutdowns} time${a.shutdowns > 1 ? 's' : ''}. Lower the clock to avoid lost income.` : 'No shutdowns.'}</p>
        <button class="btn" onClick={() => (away.value = null)} data-testid="away-close">Continue</button>
      </div>
    </div>
  );
}

export function App() {
  const [tab, setTab] = useState<Tab>('machine');
  if (!ready.value) return <div class="app"><main>Loading…</main></div>;
  const g = game.value;
  const d = derived.value;
  return (
    <div class="app">
      <header class="top">
        <div>
          <span class="money num" data-testid="money">{fmtMoney(g.money)}</span>
          <small data-testid="date">{dateLabel(g)} · {getRoom(g.room).name.toLowerCase()}</small>
        </div>
        <div class="rate num" data-testid="income" style={d.net < 0 ? 'color:var(--danger)' : ''}>
          {d.net < 0 ? '-' : ''}{fmtMoney(Math.abs(d.net))}/s<small>{d.missing ? 'no computer' : d.bottleneck === 'heat' ? 'down' : `limit: ${d.bottleneck}`}</small>
        </div>
      </header>
      {(g.events.active || g.events.pending) && (
        <div class={`banner${g.events.active ? ' on' : ''}`} role="status" data-testid="event-banner">
          {g.events.active ? `Event: ${getEvent(g.events.active.id).name}` : `Incoming: ${getEvent(g.events.pending!.id).name}`}
        </div>
      )}
      <main>
        {tab === 'machine' && <MachineTab go={setTab} />}
        {tab === 'jobs' && <JobsTab />}
        {tab === 'build' && <BuildTab />}
        {tab === 'plan' && <PlanTab />}
        {tab === 'shop' && <ShopTab />}
        {tab === 'finance' && <FinanceTab />}
        {tab === 'events' && <EventsTab />}
        {tab === 'data' && <DataTab />}
      </main>
      <nav class="tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} data-testid={`tab-${t.id}`}>{t.label}</button>
        ))}
      </nav>
      <AwayModal />
      {toast.value && <div class="toast" role="alert" onClick={() => (toast.value = '')}>{toast.value}</div>}
    </div>
  );
}
