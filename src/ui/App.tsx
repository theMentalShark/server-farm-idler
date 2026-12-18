import { useState } from 'preact/hooks';
import { fmtDuration, fmtMoney } from '../util/format';
import { DataTab } from './DataTab';
import { MachineTab } from './MachineTab';
import { UpgradesTab } from './UpgradesTab';
import { away, derived, game, ready, toast } from './store';

type Tab = 'machine' | 'upgrades' | 'data';
const TABS: { id: Tab; label: string }[] = [
  { id: 'machine', label: 'Machine' },
  { id: 'upgrades', label: 'Upgrades' },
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
          <small>{g.machine.tierId.replace(/-/g, ' ')}</small>
        </div>
        <div class="rate num" data-testid="income">{fmtMoney(d.income)}/s<small>{d.bottleneck === 'heat' ? 'down' : `limit: ${d.bottleneck}`}</small></div>
      </header>
      <main>
        {tab === 'machine' && <MachineTab />}
        {tab === 'upgrades' && <UpgradesTab />}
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
