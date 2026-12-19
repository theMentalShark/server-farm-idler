import { fmt, fmtMoney } from '../util/format';
import { derived, game } from './store';
import type { Stage } from '../sim';

function Box(p: { stage: Stage; y: number; h: number; title: string; value: string; sub?: string; hot: boolean; heat?: boolean }) {
  return (
    <g class={`stage${p.hot ? ' hot' : ''}${p.heat ? ' heat' : ''}`} data-stage={p.stage} data-hot={p.hot ? '1' : '0'}>
      <rect class="box" x="16" y={p.y} width="328" height={p.h} rx="8" />
      <text x="28" y={p.y + 18} font-size="11" class="dim">{p.title}</text>
      <text x="28" y={p.y + 36} font-size="15">{p.value}</text>
      {p.sub && <text x="332" y={p.y + 36} font-size="11" class="dim" text-anchor="end">{p.sub}</text>}
    </g>
  );
}

const pct = (u: number) => `${Math.round(u * 100)}%`;

function Link(p: { y: number; on: boolean }) {
  return <line class={`flow${p.on ? '' : ' off'}`} x1="180" y1={p.y} x2="180" y2={p.y + 8} />;
}

export function Schematic() {
  const g = game.value;
  const d = derived.value;
  const m = g.machine;
  const hot = d.bottleneck;
  const flowing = d.throughput > 0;
  const tempX = 20 + Math.max(0, Math.min(1, (m.temp - 20) / 80)) * 320;
  const slots = Array.from({ length: 8 }, (_, i) => i);
  const fanCount = Math.min(m.build.fans.length, 8);
  const heatColor = m.temp >= 90 ? 'var(--danger)' : m.temp >= 80 ? 'var(--heat)' : 'var(--data)';
  return (
    <svg class="schematic" viewBox="0 0 360 614" role="img" aria-label="Server schematic">
      <Box stage="demand" y={8} h={44} title="DEMAND" value={`${fmt(d.demand)} req/s`} sub={`${pct(d.utilisation.demand)} served · mkt ${g.marketing}`} hot={hot === 'demand'} />
      <Link y={52} on={flowing} />
      <Box stage="network" y={62} h={44} title="UPLINK" value={`${fmt(d.uplinkMbps)} Mbps`} sub={`${pct(d.utilisation.network)} used · ${fmt(d.networkCap)} req/s`} hot={hot === 'network'} />
      <Link y={106} on={flowing} />
      <Box stage="memory" y={116} h={44} title="MEMORY" value={`${d.memoryGB.toFixed(1)} GB`} sub={`${pct(d.utilisation.memory)} used · ${fmt(d.memoryCap)} req/s`} hot={hot === 'memory'} />
      <Link y={160} on={flowing} />
      <Box stage="disk" y={170} h={44} title="DRIVES" value={`${g.machine.build.drives.length} drive${g.machine.build.drives.length === 1 ? '' : 's'}${g.machine.build.gpus.length > 0 ? ` · ${g.machine.build.gpus.length} GPU` : ''}`} sub={`${pct(d.utilisation.disk)} used · ${fmt(d.diskCap)} req/s`} hot={hot === 'disk'} />
      <g transform="translate(0,54)">
      <Link y={160} on={flowing} />
      <g class={`stage${hot === 'compute' ? ' hot' : ''}`} data-stage="compute" data-hot={hot === 'compute' ? '1' : '0'}>
        <rect class="box" x="16" y="170" width="328" height="118" rx="8" />
        <text x="28" y="188" font-size="11" class="dim">CPU · {d.cores} cores · {(d.effClock * 100).toFixed(0)}%</text>
        <text x="332" y="188" font-size="11" class="dim" text-anchor="end">{pct(d.utilisation.compute)} used · {fmt(d.computeCap)} req/s</text>
        {slots.map((i) => {
          const x = 28 + (i % 4) * 78;
          const y = 198 + Math.floor(i / 4) * 40;
          const on = i < d.cores;
          return on ? (
            <rect key={i} x={x} y={y} width="68" height="32" rx="4" fill={heatColor} fill-opacity={0.15 + 0.5 * Math.min(1, Math.max(0, (m.temp - 25) / 65))} stroke={heatColor} />
          ) : (
            <g key={i}>
              <rect x={x} y={y} width="68" height="32" rx="4" fill="none" stroke="var(--line)" stroke-dasharray="4 3" />
              <text x={x + 34} y={y + 21} text-anchor="middle" class="dim" font-size="16">+</text>
            </g>
          );
        })}
      </g>
      <Link y={288} on={flowing} />
      <g class="stage" data-stage="billing">
        <rect class="box" x="16" y="298" width="328" height="44" rx="8" />
        <text x="28" y="316" font-size="11" class="dim">BILLING · {fmt(d.throughput)} req/s × ${g.market.billingPerReq.toFixed(3)}</text>
        <text x="28" y="334" font-size="15" fill="var(--money)" style="fill:var(--money)">{fmtMoney(d.income)}/s</text>
      </g>
      <g class="stage" data-stage="power">
        <rect class="box" x="16" y="356" width="160" height="64" rx="8" />
        <text x="26" y="374" font-size="11" class="dim">POWER SUPPLY</text>
        <text x="26" y="392" font-size="14">{fmt(d.powerDraw)}W / {fmt(d.psuW)}W</text>
        <rect x="26" y="400" width="140" height="6" rx="3" fill="#1b2733" />
        <rect x="26" y="400" width={140 * Math.min(1, d.powerDraw / d.psuW)} height="6" rx="3" fill="var(--heat)" />
      </g>
      <g class="stage" data-stage="cooling">
        <rect class="box" x="184" y="356" width="160" height="64" rx="8" />
        <text x="194" y="374" font-size="11" class="dim">COOLING {d.cooling.toFixed(1)} W/K</text>
        {Array.from({ length: Math.max(fanCount, 0) }, (_, i) => (
          <circle key={i} class="fan" cx={202 + i * 18} cy="400" r="7" fill="none" stroke="var(--data)" stroke-dasharray="6 4" />
        ))}
        {fanCount === 0 && <text x="194" y="402" font-size="11" class="dim">no extra fans</text>}
      </g>
      <g class="stage heat" data-stage="heat" data-hot={hot === 'heat' ? '1' : '0'}>
        <rect class="box" x="16" y="434" width="328" height="98" rx="8" />
        <text x="28" y="452" font-size="11" class="dim">TEMPERATURE</text>
        <text x="332" y="452" font-size="16" text-anchor="end" style={`fill:${heatColor}`}>{m.temp.toFixed(0)}°C</text>
        <rect x="20" y="466" width="320" height="14" rx="7" fill="#1b2733" />
        <rect x="20" y="466" width={Math.max(2, tempX - 20)} height="14" rx="7" style={`fill:${heatColor}`} />
        <line x1={20 + (60 / 80) * 320} y1="462" x2={20 + (60 / 80) * 320} y2="486" stroke="var(--heat)" />
        <line x1={20 + (70 / 80) * 320} y1="462" x2={20 + (70 / 80) * 320} y2="486" stroke="var(--danger)" />
        <text x={20 + (60 / 80) * 320} y="500" font-size="10" text-anchor="middle" class="dim">80</text>
        <text x={20 + (70 / 80) * 320} y="500" font-size="10" text-anchor="middle" class="dim">90</text>
        <text x="28" y="522" font-size="12" class="dim">status: {m.status} · 80° throttles, 90° shuts down</text>
      </g>
      {m.status === 'shutdown' && (
        <g data-testid="shutdown-overlay">
          <rect x="16" y="170" width="328" height="118" rx="8" fill="#000" fill-opacity="0.78" />
          <text x="180" y="222" text-anchor="middle" font-size="20" style="fill:var(--danger)">SHUTDOWN: OVERHEATED</text>
          <text x="180" y="248" text-anchor="middle" font-size="14">restart in {Math.ceil(m.shutdownTimer)}s</text>
          <text x="180" y="270" text-anchor="middle" font-size="11" class="dim">needs to cool below 60°C first</text>
        </g>
      )}
      </g>
    </svg>
  );
}
