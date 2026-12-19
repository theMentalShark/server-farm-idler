import { PARTS, getPart, type PartKind } from '../data/parts';
import { buildParts, canInstall, previewPart, resaleValue, yearOf } from '../sim';
import { fmtMoney } from '../util/format';
import { dispatch, game } from './store';

const SINGLE = new Set<PartKind>(['case', 'board', 'psu', 'cooler']);

/** Every part of one kind that is on sale, with what it would do to the selected computer. Used by the Shop and by the slots on a computer's page. */
export function PartList(p: { kind: PartKind }) {
  const g = game.value;
  const kind = p.kind;
  const maxGen = Math.max(0, ...PARTS.filter((x) => yearOf(g) >= x.year).map((x) => x.gen));
  const list = PARTS.filter((x) => x.kind === kind && x.gen <= maxGen + 1).sort((a, b) => a.gen - b.gen || a.price - b.price);
  const installed = buildParts(g.machine.build).filter((x) => getPart(x.def).kind === kind);
  const single = SINGLE.has(kind);
  return (
    <>
      {list.map((def) => {
        const pv = previewPart(g, def);
        const direct = canInstall(g, def);
        const full = !single && direct && /full|used/.test(direct);
        const afford = g.money >= pv.price;
        const owned = g.inventory.filter((x) => x.def === def.id).length;
        return (
          <div class="card part" key={def.id} data-testid={`part-${def.id}`}>
            <div style="flex:1;min-width:0">
              <h3>{def.name}</h3>
              <p>{def.blurb}</p>
              {owned > 0 && <p class="dim">You have {owned} in storage, not installed.</p>}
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
              {!pv.lock && full && installed.slice(0, 3).map((x) => (
                <button key={x.iid} class="btn" disabled={g.money + resaleValue(g, x) < pv.price} onClick={() => dispatch({ type: 'buy', def: def.id, replace: x.iid })} data-testid={`swap-part-${def.id}-${x.iid}`}>
                  Replace {getPart(x.def).name.slice(0, 18)} +{fmtMoney(resaleValue(g, x))}
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </>
  );
}
