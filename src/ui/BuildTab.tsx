import { KIND_NAMES, getPart, yearLabel, type PartKind } from '../data/parts';
import { ROOMS, getRoom } from '../data/rooms';
import { UPGRADES } from '../data/upgrades';
import { buildParts, canInstall, usedByOthers, isMaxed, resaleValue, upgradeCost, upgradeLevel, yearOf, machineStats } from '../sim';
import type { Part } from '../sim';
import { fmtMoney } from '../util/format';
import { dispatch, game } from './store';

function Row(p: { kind: PartKind; part: Part; testid: string }) {
  const g = game.value;
  const def = getPart(p.part.def);
  const sell = resaleValue(g, p.part);
  return (
    <div class="card part" data-testid={p.testid}>
      <div style="flex:1;min-width:0">
        <h3>{def.name}</h3>
        <p class="dim">{KIND_NAMES[p.kind]} · paid {fmtMoney(p.part.paid)}</p>
      </div>
      <div class="col">
        <button class="btn" onClick={() => dispatch({ type: 'uninstall', iid: p.part.iid })} data-testid={`remove-${p.part.iid}`}>Remove</button>
        <button class="btn money" onClick={() => dispatch({ type: 'sell', iid: p.part.iid })} data-testid={`sell-${p.part.iid}`}>Sell {fmtMoney(sell)}</button>
      </div>
    </div>
  );
}

function Empty(p: { label: string }) {
  return <div class="card empty"><p class="dim">{p.label}</p></div>;
}

export function BuildTab() {
  const g = game.value;
  const b = g.machine.build;
  const room = getRoom(g.room);
  const stats = machineStats(g.machine);
  const board = b.board ? getPart(b.board.def) : null;
  const kase = b.case ? getPart(b.case.def) : null;
  return (
    <>
      <div class="reason" data-testid="build-status">
        {stats.missing ?? 'This computer boots and is serving customers.'}
      </div>
      <h2>Room</h2>
      <div class="card">
        <div style="flex:1">
          <h3>{room.name} <span class="num dim">{usedByOthers(g) + (kase ? kase.size! : 0)}/{room.capacity} units</span></h3>
          <p class="dim">{room.blurb} Rent {fmtMoney(room.rent)} a month at generation 1 prices.</p>
        </div>
      </div>
      {g.others.length > 0 && (
        <div class="card">
          <div style="flex:1">
            <h3>This is machine #{g.machine.id} of {g.others.length + 1}</h3>
            <p class="dim">Switch machines on the Machine tab. Scrapping one sends its parts to storage.</p>
          </div>
          <button class="btn" onClick={() => dispatch({ type: 'scrapMachine', id: g.machine.id })} data-testid="scrap-machine">Scrap this machine</button>
        </div>
      )}
      {ROOMS.filter((r) => r.id !== g.room).map((r) => {
        const locked = yearOf(g) < r.year;
        const small = kase && usedByOthers(g) + kase.size! > r.capacity;
        return (
          <div class="card" key={r.id}>
            <div style="flex:1">
              <h3>{r.name} <span class="num dim">{r.capacity} units</span></h3>
              <p class="dim">{r.blurb} Rent {fmtMoney(r.rent)} a month.</p>
              {locked && <p class="nogain">Available from {yearLabel(r.year)}.</p>}
              {!locked && small && <p class="nogain">Your {kase!.name} needs {kase!.size} units.</p>}
            </div>
            <button class="btn" disabled={locked || !!small} onClick={() => dispatch({ type: 'rentRoom', room: r.id })} data-testid={`room-${r.id}`}>Move here</button>
          </div>
        );
      })}

      <h2>Installed</h2>
      {b.case ? <Row kind="case" part={b.case} testid="slot-case" /> : <Empty label="No case. Buy one in the Shop." />}
      {b.board ? <Row kind="board" part={b.board} testid="slot-board" /> : <Empty label="No motherboard." />}
      {board && <p class="dim">CPUs {b.cpus.length}/{board.sockets} · memory {b.ram.length}/{board.ramSlots} · cards {b.nics.length + b.gpus.length}/{board.cardSlots}</p>}
      {b.cpus.map((p) => <Row key={p.iid} kind="cpu" part={p} testid="slot-cpu" />)}
      {b.ram.map((p) => <Row key={p.iid} kind="ram" part={p} testid="slot-ram" />)}
      {b.nics.map((p) => <Row key={p.iid} kind="nic" part={p} testid="slot-nic" />)}
      {b.gpus.map((p) => <Row key={p.iid} kind="gpu" part={p} testid="slot-gpu" />)}
      {kase && <p class="dim">Drives {b.drives.length}/{kase.driveBays}</p>}
      {b.drives.map((p) => <Row key={p.iid} kind="drive" part={p} testid="slot-drive" />)}
      {b.psu ? <Row kind="psu" part={b.psu} testid="slot-psu" /> : <Empty label="No power supply." />}
      {b.cooler ? <Row kind="cooler" part={b.cooler} testid="slot-cooler" /> : <Empty label="No CPU cooler." />}
      {kase && <p class="dim">Fans {b.fans.length}/{kase.fanMounts}</p>}
      {b.fans.map((p) => <Row key={p.iid} kind="fan" part={p} testid="slot-fan" />)}

      <h2>Storage</h2>
      {g.inventory.length === 0 && <p class="dim">Nothing in storage. Parts you remove, or that no longer fit, wait here and can be sold.</p>}
      {g.inventory.map((p) => {
        const def = getPart(p.def);
        const why = canInstall(g, def);
        return (
          <div class="card part" key={p.iid} data-testid={`stored-${p.iid}`}>
            <div style="flex:1;min-width:0">
              <h3>{def.name}</h3>
              <p class="dim">{KIND_NAMES[def.kind]}{why ? ` · ${why}` : ''}</p>
            </div>
            <div class="col">
              <button class="btn" disabled={!!why} onClick={() => dispatch({ type: 'install', iid: p.iid })} data-testid={`install-${p.iid}`}>Install</button>
              <button class="btn money" onClick={() => dispatch({ type: 'sell', iid: p.iid })} data-testid={`sell-${p.iid}`}>Sell {fmtMoney(resaleValue(g, p))}</button>
            </div>
          </div>
        );
      })}

      <h2>Business</h2>
      {UPGRADES.map((u) => {
        const maxed = isMaxed(g, u.id);
        const cost = upgradeCost(g, u.id);
        return (
          <div class="card" key={u.id} data-testid={`upgrade-${u.id}`}>
            <div style="flex:1">
              <h3>{u.name} <span class="num dim">{upgradeLevel(g, u.id)}/{u.max}</span></h3>
              <p>{u.blurb}</p>
            </div>
            <button class="btn money" disabled={maxed || g.money < cost} onClick={() => dispatch({ type: 'buyUpgrade', id: u.id })} data-testid={`buy-${u.id}`}>{maxed ? 'Max' : fmtMoney(cost)}</button>
          </div>
        );
      })}
      <p class="dim">Selling returns {Math.round(0.7 * 100)}% of what you paid at first, less each game year you hold it, never below 25%. Parts bought in a shortage resell for their price paid.</p>
      {buildParts(b).length === 0 && <p class="dim">Tip: start with a case, a board that fits it, a CPU, memory, a power supply and a cooler.</p>}
    </>
  );
}
