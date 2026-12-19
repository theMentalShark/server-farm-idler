import { useState } from 'preact/hooks';
import { KIND_NAMES, KIND_ORDER, PARTS, getPart, type PartKind } from '../data/parts';
import { apply, buildParts, previewSheet, yearOf } from '../sim';
import { fmt, fmtMoney } from '../util/format';
import { dispatch, game } from './store';

const STAGE_NAME: Record<string, string> = { demand: 'customers', network: 'the uplink', memory: 'memory', compute: 'the processors', disk: 'the drives', heat: 'heat' };

/** Build sheets: plan a whole computer and see what it would earn and cost before paying for anything. */
export function PlanTab() {
  const g = game.value;
  const [sel, setSel] = useState<number | null>(null);
  const [kind, setKind] = useState<PartKind>('case');
  const sheet = g.sheets.find((s) => s.id === sel) ?? g.sheets[0] ?? null;
  const maxGen = Math.max(0, ...PARTS.filter((p) => yearOf(g) >= p.year).map((p) => p.gen));

  const header = (
    <>
      <p class="dim">A build sheet is a plan for a computer. Add parts to see what it would earn, burn and cost. Nothing is bought until you press Build. Parts you already own are reused for free.</p>
      <div class="chips">
        {g.sheets.map((s) => (
          <button key={s.id} class={`chip${sheet && s.id === sheet.id ? ' on' : ''}`} onClick={() => setSel(s.id)} data-testid={`sheet-${s.id}`}>{s.name}</button>
        ))}
      </div>
      <div class="row">
        <button class="btn" onClick={() => { dispatch({ type: 'sheetNew', name: 'New build' }); setSel(g.nextSheet); }} data-testid="sheet-new">New blank sheet</button>
        <button class="btn" onClick={() => { dispatch({ type: 'sheetNew', name: 'Copy of my machine', parts: buildParts(g.machine.build).map((p) => p.def) }); setSel(g.nextSheet); }} data-testid="sheet-copy">Copy my machine</button>
      </div>
    </>
  );
  if (!sheet) return <>{header}<p class="dim">No sheets yet. Start a blank one.</p></>;

  const pv = previewSheet(g, sheet);
  const order = (id: string) => KIND_ORDER.indexOf(getPart(id).kind);
  const rows = sheet.parts.map((def, index) => ({ def, index })).sort((a, b) => order(a.def) - order(b.def) || a.index - b.index);
  const canBuild = pv.ready && pv.problems.length === 0 && !pv.roomNeeded && g.money >= pv.buyCost;
  const list = PARTS.filter((p) => p.kind === kind && p.gen <= maxGen + 1).sort((a, b) => a.gen - b.gen || a.price - b.price);
  const reason = pv.problems[0]?.why ?? (pv.roomNeeded ? `The case needs the ${pv.roomNeeded.name.toLowerCase()} (${fmtMoney(pv.roomNeeded.rent)} a month). Rent it in Build first.` : pv.missing) ?? (g.money < pv.buyCost ? `You need ${fmtMoney(pv.buyCost - g.money)} more.` : null);

  return (
    <>
      {header}
      <div class="card">
        <div style="flex:1">
          <input
            class="name" aria-label="Sheet name" value={sheet.name} maxLength={30} data-testid="sheet-name"
            onChange={(e) => dispatch({ type: 'sheetRename', id: sheet.id, name: (e.target as HTMLInputElement).value })}
          />
          <p class="dim">{sheet.parts.length} parts · {fmtMoney(pv.total)} at today's prices</p>
        </div>
        <button class="btn" onClick={() => dispatch({ type: 'sheetDelete', id: sheet.id })} data-testid="sheet-delete">Delete</button>
      </div>

      <div class={`reason ${pv.ready && !pv.shutdown ? (pv.net >= 0 ? '' : 'warn') : 'bad'}`} data-testid="sheet-summary">
        {!pv.ready
          ? pv.missing
          : pv.shutdown
            ? `It would overheat at full clock (${pv.tempC.toFixed(0)}°C). Add cooling or a bigger cooler.`
            : `Would earn ${fmtMoney(pv.income)}/s and spend ${fmtMoney(pv.bills.total)}/s: net ${fmtMoney(pv.net)}/s. Limit: ${STAGE_NAME[pv.bottleneck]}. ${fmt(pv.powerW)}W of ${fmt(pv.psuW)}W, settles at ${pv.tempC.toFixed(0)}°C.`}
      </div>
      {pv.ready && !pv.shutdown && (
        <p class="dim num" data-testid="sheet-bills">
          Bills per second: electricity {fmtMoney(pv.bills.power)}, rent {fmtMoney(pv.bills.space)}, bandwidth {fmtMoney(pv.bills.bandwidth)}, staff {fmtMoney(pv.bills.staff)}.
        </p>
      )}

      <h2>Parts on this sheet</h2>
      {rows.length === 0 && <p class="dim">Empty. Add a case first, then a board that fits it.</p>}
      {rows.map(({ def, index }) => {
        const d = getPart(def);
        const bad = pv.problems.find((p) => p.def === def);
        return (
          <div class="card part" key={index} data-testid="sheet-part">
            <div style="flex:1;min-width:0">
              <h3>{d.name}</h3>
              <p class="dim">{KIND_NAMES[d.kind]} · {fmtMoney(d.price)}</p>
              {bad && <p class="nogain">{bad.why}</p>}
            </div>
            <button class="btn" onClick={() => dispatch({ type: 'sheetRemove', id: sheet.id, index })} data-testid={`sheet-remove-${index}`}>Remove</button>
          </div>
        );
      })}

      <div class="card">
        <div style="flex:1">
          <h3>Build this now{g.others.length > 0 ? ` on machine #${g.machine.id}` : ''}</h3>
          <p class="dim">The machine you are looking at is taken apart (its parts go to storage and matching ones are reused). {pv.reused > 0 ? `${pv.reused} part${pv.reused > 1 ? 's' : ''} you own ${pv.reused > 1 ? 'are' : 'is'} reused. ` : ''}You pay {fmtMoney(pv.buyCost)}.</p>
          {reason && !canBuild && <p class="nogain" data-testid="sheet-why">{reason}</p>}
        </div>
        <button class="btn money" disabled={!canBuild} onClick={() => dispatch({ type: 'sheetBuild', id: sheet.id })} data-testid="sheet-build">Build {fmtMoney(pv.buyCost)}</button>
      </div>

      <h2>Add a part</h2>
      <div class="chips">
        {KIND_ORDER.map((k) => (
          <button key={k} class={`chip${k === kind ? ' on' : ''}`} onClick={() => setKind(k)} data-testid={`plan-kind-${k}`}>{KIND_NAMES[k]}</button>
        ))}
      </div>
      {list.map((def) => {
        const r = apply(g, { type: 'sheetAdd', id: sheet.id, def: def.id });
        return (
          <div class="card part" key={def.id} data-testid={`plan-part-${def.id}`}>
            <div style="flex:1;min-width:0">
              <h3>{def.name}</h3>
              <p>{def.blurb}</p>
              {!r.ok && <p class="nogain">{r.reason}</p>}
            </div>
            <button class="btn" disabled={!r.ok} onClick={() => dispatch({ type: 'sheetAdd', id: sheet.id, def: def.id })} data-testid={`plan-add-${def.id}`}>Add {fmtMoney(def.price)}</button>
          </div>
        );
      })}
    </>
  );
}
