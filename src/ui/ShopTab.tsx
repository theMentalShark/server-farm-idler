import { useState } from 'preact/hooks';
import { KIND_NAMES, KIND_ORDER, getPart, type PartKind } from '../data/parts';
import { canInstall, resaleValue } from '../sim';
import { fmtMoney } from '../util/format';
import { PartList } from './PartList';
import { dispatch, game } from './store';

export function ShopTab() {
  const g = game.value;
  const [kind, setKind] = useState<PartKind>('case');
  return (
    <>
      <h2 style="margin-top:0">Not installed</h2>
      {g.inventory.length === 0 && <p class="dim" data-testid="shop-nothing-stored">Nothing waiting. Parts you remove, or that stop fitting, wait here until you install or sell them.</p>}
      {g.inventory.map((p) => {
        const def = getPart(p.def);
        const why = canInstall(g, def);
        return (
          <div class="card part" key={p.iid} data-testid={`shop-stored-${p.iid}`}>
            <div style="flex:1;min-width:0">
              <h3>{def.name}</h3>
              <p class="dim">{KIND_NAMES[def.kind]} · for machine #{g.machine.id}{why ? ` · ${why}` : ''}</p>
            </div>
            <div class="col">
              <button class="btn" disabled={!!why} onClick={() => dispatch({ type: 'install', iid: p.iid })} data-testid={`shop-install-${p.iid}`}>Install</button>
              <button class="btn money" onClick={() => dispatch({ type: 'sell', iid: p.iid })} data-testid={`shop-sell-${p.iid}`}>Sell {fmtMoney(resaleValue(g, p))}</button>
            </div>
          </div>
        );
      })}
      <h2>For sale</h2>
      <div class="chips" role="tablist">
        {KIND_ORDER.map((k) => (
          <button key={k} class={`chip${k === kind ? ' on' : ''}`} onClick={() => setKind(k)} data-testid={`shop-kind-${k}`}>{KIND_NAMES[k]}</button>
        ))}
      </div>
      <PartList kind={kind} />
    </>
  );
}
