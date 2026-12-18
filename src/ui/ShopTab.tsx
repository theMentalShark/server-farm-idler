import { useState } from 'preact/hooks';
import { KIND_NAMES, KIND_ORDER, PARTS, getPart, type PartKind } from '../data/parts';
import { buildParts, canInstall, previewPart, resaleValue, yearOf } from '../sim';
import { fmtMoney } from '../util/format';
import { dispatch, game } from './store';

const SINGLE = new Set<PartKind>(['case', 'board', 'psu', 'cooler']);

export function ShopTab() {
  const g = game.value;
  const [kind, setKind] = useState<PartKind>('case');
  const maxGen = Math.max(0, ...PARTS.filter((p) => yearOf(g) >= p.year).map((p) => p.gen));
  const list = PARTS.filter((p) => p.kind === kind && p.gen <= maxGen + 1).sort((a, b) => a.gen - b.gen || a.price - b.price);
  const installed = buildParts(g.machine.build).filter((p) => getPart(p.def).kind === kind);
  return (
    <>
      <div class="chips" role="tablist">
        {KIND_ORDER.map((k) => (
          <button key={k} class={`chip${k === kind ? ' on' : ''}`} onClick={() => setKind(k)} data-testid={`shop-kind-${k}`}>{KIND_NAMES[k]}</button>
        ))}
      </div>
      {list.map((def) => {
        const pv = previewPart(g, def);
        const direct = canInstall(g, def);
        const single = SINGLE.has(kind);
        const full = !single && direct && /full|used/.test(direct);
        const afford = g.money >= pv.price;
        return (
          <div class="card part" key={def.id} data-testid={`part-${def.id}`}>
            <div style="flex:1;min-width:0">
              <h3>{def.name}</h3>
              <p>{def.blurb}</p>
              {pv.lock ? <p class="nogain">{pv.lock}</p> : direct && !full ? <p class="nogain" data-testid={`why-${def.id}`}>{direct}</p> : <p class="gain num">{pv.incomeDelta > 1e-9 ? `+${fmtMoney(pv.incomeDelta)}/s` : <span class="nogain">No gain right now</span>}</p>}
              {full && <p class="nogain">{direct} Sell one to make room.</p>}
            </div>
            <div class="col">
              {!pv.lock && !direct && <button class="btn money" disabled={!afford} onClick={() => dispatch({ type: 'buy', def: def.id })} data-testid={`buy-part-${def.id}`}>Buy {fmtMoney(pv.price)}</button>}
              {!pv.lock && single && direct === null && installed[0] && (
                <button class="btn" disabled={g.money + resaleValue(g, installed[0]) < pv.price} onClick={() => dispatch({ type: 'buy', def: def.id, replace: installed[0].iid })} data-testid={`swap-part-${def.id}`}>
                  Swap, sell old +{fmtMoney(resaleValue(g, installed[0]))}
                </button>
              )}
              {!pv.lock && full && installed.slice(0, 3).map((p) => (
                <button key={p.iid} class="btn" disabled={g.money + resaleValue(g, p) < pv.price} onClick={() => dispatch({ type: 'buy', def: def.id, replace: p.iid })} data-testid={`swap-part-${def.id}-${p.iid}`}>
                  Replace {getPart(p.def).name.slice(0, 18)} +{fmtMoney(resaleValue(g, p))}
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </>
  );
}
