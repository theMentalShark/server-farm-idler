import { KIND_NAMES, getPart, yearLabel, type PartKind } from '../data/parts';
import { ROOMS, getRoom } from '../data/rooms';
import { UPGRADES } from '../data/upgrades';
import { useState } from 'preact/hooks';
import { PartList } from './PartList';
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

/** One kind of part on a computer: what is installed, free space, and a picker that opens right below. */
function Slot(p: { kind: PartKind; parts: Part[]; max: number | null; empty: string; open: PartKind | null; setOpen: (k: PartKind | null) => void }) {
  const isOpen = p.open === p.kind;
  const free = p.max === null ? 0 : p.max - p.parts.length;
  const label = p.max !== null && p.max > 1 ? `${KIND_NAMES[p.kind]} ${p.parts.length}/${p.max}` : KIND_NAMES[p.kind];
  return (
    <section data-testid={`slot-section-${p.kind}`}>
      <div class="slothead">
        <h3>{label}</h3>
        <button class="btn" onClick={() => p.setOpen(isOpen ? null : p.kind)} data-testid={`pick-${p.kind}`}>
          {isOpen ? 'Close' : p.parts.length === 0 ? 'Pick one' : p.max === 1 ? 'Change' : free > 0 ? 'Add' : 'Replace'}
        </button>
      </div>
      {p.parts.length === 0 && <div class="card empty"><p class="dim">{p.empty}</p></div>}
      {p.parts.map((x) => <Row key={x.iid} kind={p.kind} part={x} testid={`slot-${p.kind}`} />)}
      {isOpen && <div class="picker" data-testid={`picker-${p.kind}`}><PartList kind={p.kind} /></div>}
    </section>
  );
}

export function BuildTab() {
  const g = game.value;
  const [open, setOpen] = useState<PartKind | null>(null);
  const all = [g.machine, ...g.others].sort((a, b) => a.id - b.id);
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
      <div class="chips" data-testid="build-machines">
        {all.map((m) => (
          <button key={m.id} class={`chip${m.id === g.machine.id ? ' on' : ''}`} onClick={() => { setOpen(null); dispatch({ type: 'selectMachine', id: m.id }); }} data-testid={`build-machine-${m.id}`}>
            #{m.id} {m.build.case ? getPart(m.build.case.def).name : 'empty'}
          </button>
        ))}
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

      <h2>Parts in machine #{g.machine.id}</h2>
      <p class="dim">Tap Pick, Add or Change on a part to see what fits, what it costs and what it would do. Nothing is bought until you press Buy.</p>
      <Slot kind="case" parts={b.case ? [b.case] : []} max={1} empty="No case yet." open={open} setOpen={setOpen} />
      <Slot kind="board" parts={b.board ? [b.board] : []} max={1} empty="No motherboard yet." open={open} setOpen={setOpen} />
      <Slot kind="cpu" parts={b.cpus} max={board ? board.sockets! : null} empty="No processor." open={open} setOpen={setOpen} />
      <Slot kind="ram" parts={b.ram} max={board ? board.ramSlots! : null} empty="No memory." open={open} setOpen={setOpen} />
      <Slot kind="nic" parts={b.nics} max={board ? board.cardSlots! - b.gpus.length : null} empty="No network card." open={open} setOpen={setOpen} />
      <Slot kind="gpu" parts={b.gpus} max={board ? board.cardSlots! - b.nics.length : null} empty="No graphics card." open={open} setOpen={setOpen} />
      <Slot kind="drive" parts={b.drives} max={kase ? kase.driveBays! : null} empty="No extra drives (the board has built-in storage)." open={open} setOpen={setOpen} />
      <Slot kind="psu" parts={b.psu ? [b.psu] : []} max={1} empty="No power supply yet." open={open} setOpen={setOpen} />
      <Slot kind="cooler" parts={b.cooler ? [b.cooler] : []} max={1} empty="No CPU cooler yet." open={open} setOpen={setOpen} />
      <Slot kind="fan" parts={b.fans} max={kase ? kase.fanMounts! : null} empty="No case fans." open={open} setOpen={setOpen} />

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
