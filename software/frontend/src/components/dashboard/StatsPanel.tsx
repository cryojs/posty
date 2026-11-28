import { BRAND, STATUS_COPY } from '../../brand';
import { useRobot } from '../../robot/store';
import type { SafetyState } from '../../robot/types';
import { BlockedIcon, BoxIcon } from '../icons';
import { fmtDuration, fmtMeters } from './format';

const TONE: Record<string, string> = {
  ink: 'border-ink text-ink',
  blue: 'border-mail-blue text-mail-blue',
  green: 'border-stamp-green text-stamp-green',
  amber: 'border-[#b8741a] text-[#b8741a]',
  red: 'border-mail-red text-mail-red',
};

function Battery({ level }: { level: number }) {
  const pct = Math.round(level * 100);
  const color = pct > 30 ? 'bg-stamp-green' : pct > 15 ? 'bg-[#e0a43a]' : 'bg-mail-red';
  return (
    <span className="inline-flex items-center gap-1 font-mono text-xs text-ink-soft" title={`battery ${pct}%`}>
      <span className="flex items-center">
        <span className="h-2.5 w-6 rounded-[2px] border-[1.5px] border-ink p-px">
          <span className={`block h-full rounded-[1px] ${color}`} style={{ width: `${pct}%` }} />
        </span>
        <span className="h-1.5 w-0.5 rounded-r-sm bg-ink" />
      </span>
      {pct}%
    </span>
  );
}

/** The lidar collision check is holding the robot back: say why, so a stop reads as safety, not a freeze. */
function SafetyLine({ safety }: { safety: SafetyState }) {
  const stop = safety.action === 'stop';
  const Glyph = safety.cause === 'lidar' ? BlockedIcon : BoxIcon;
  return (
    <p
      role="status"
      title={safety.zone ? `collision check: ${safety.zone}` : 'collision check'}
      className={`flex items-center gap-1.5 rounded-[5px_7px_4px_6px] px-2 py-1 font-mono text-xs font-bold ${
        stop ? 'bg-mail-red/10 text-mail-red' : 'bg-[#e0a43a]/15 text-[#b8741a]'
      }`}
    >
      <Glyph className={`shrink-0 text-sm ${stop ? 'animate-pulse' : ''}`} />
      <span className="truncate">{safety.reason}</span>
    </p>
  );
}

/** One glance: what the robot is doing, where it's going, and the numbers that matter right now. */
export function StatsPanel() {
  const s = useRobot((st) => st.snapshot);
  // ETAs come in sim seconds; show wall-clock time when the demo runs fast
  const speedUp = useRobot((st) => (st.demo ? st.simSpeed : 1));
  if (!s) return null;
  const st = STATUS_COPY[s.status];
  const moving = s.status === 'navigating';
  const name = BRAND.name.toLowerCase();

  const details = moving
    ? [fmtMeters(s.distanceRemaining) + ' left', s.eta == null ? null : `~${fmtDuration(s.eta / speedUp)}`, `${s.speed.toFixed(2)} m/s`]
    : s.status === 'driving'
      ? [`${s.speed.toFixed(2)} m/s`]
      : [];

  return (
    <section className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <span
          className={`-rotate-2 shrink-0 rounded-[4px_7px_5px_6px] border-[2.5px] px-2 py-0.5 font-mono text-sm font-bold uppercase tracking-wider opacity-90 ${TONE[st.tone]}`}
        >
          {st.label}
        </span>
        {s.battery != null && <Battery level={s.battery} />}
      </div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="truncate font-hand text-xl text-ink-soft">
          {s.goal ? `→ ${s.goal.label ?? 'that spot'}` : s.status === 'driving' ? `you're driving ${name}` : `${name} is free`}
        </span>
        {details.length > 0 && (
          <span className="shrink-0 font-mono text-xs tabular-nums text-ink">{details.filter(Boolean).join(' · ')}</span>
        )}
      </div>
      {s.safety && <SafetyLine safety={s.safety} />}
    </section>
  );
}
