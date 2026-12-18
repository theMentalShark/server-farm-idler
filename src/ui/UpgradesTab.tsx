import { UPGRADES, SLOT_NAMES } from '../data/upgrades';
import { previewNextTier, previewUpgrade } from '../sim';
import { fmtMoney } from '../util/format';
import { dispatch, game } from './store';

function Gain(p: { delta: number; maxed: boolean }) {
  if (p.maxed) return <span class="nogain">Fully upgraded</span>;
  if (p.delta > 1e-9) return <span class="gain num">+{fmtMoney(p.delta)}/s</span>;
  return <span class="nogain">No gain right now: another stage is the limit</span>;
}

export function UpgradesTab() {
  const g = game.value;
  const tier = previewNextTier(g);
  return (
    <>
      {tier && (
        <div class="card" data-testid="tier-card">
          <div>
            <h3>New machine: {tier.tier.name}</h3>
            <p>Replaces this one; comes with a few parts fitted. Stock net income about <span class="num">{fmtMoney(tier.stockIncome)}/s</span>.</p>
            {tier.lockedReason && <p class="nogain" data-testid="tier-lock">{tier.lockedReason}</p>}
          </div>
          <button class="btn money" disabled={!tier.affordable} onClick={() => dispatch({ type: 'buyTier' })} data-testid="buy-tier">
            {fmtMoney(tier.price)}
          </button>
        </div>
      )}
      {UPGRADES.map((u) => {
        const p = previewUpgrade(g, u.id);
        const locked = p.locked && p.slot;
        return (
          <div class="card" key={u.id} data-testid={`upgrade-${u.id}`}>
            <div>
              <h3>{u.name} <span class="num dim">{p.owned}/{p.max}</span></h3>
              <p>{u.blurb} <Gain delta={p.incomeDelta} maxed={p.maxed} /></p>
              {locked && <p>Locked: needs the {SLOT_NAMES[p.slot!]}.</p>}
            </div>
            {locked ? (
              <button class="btn" disabled={g.money < p.slotCost} onClick={() => dispatch({ type: 'unlockSlot', slot: p.slot! })} data-testid={`unlock-${p.slot}`}>
                Unlock {fmtMoney(p.slotCost)}
              </button>
            ) : (
              <button class="btn money" disabled={p.maxed || !p.affordable} onClick={() => dispatch({ type: 'buyUpgrade', id: u.id })} data-testid={`buy-${u.id}`}>
                {p.maxed ? 'Max' : fmtMoney(p.cost)}
              </button>
            )}
          </div>
        );
      })}
    </>
  );
}
