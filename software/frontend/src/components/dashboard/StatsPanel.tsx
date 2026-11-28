import { BRAND, STATUS_COPY } from '../../brand';
import { useDistanceToYou } from '../../metrics-panel';
import { useRobot } from '../../robot/store';
import type { SafetyState } from '../../robot/types';
import { BlockedIcon, BoxIcon } from '../icons';
import { fmtDuration } from './format';

const TONE: Record<string, string> = {
  ink: 'border-ink text-ink',
  blue: 'border-mail-blue text-mail-blue',
  green: 'border-stamp-green text-stamp-green',
  amber: 'border-[#b8741a] text-[#b8741a]',
  red: 'border-mail-red text-mail-red',
};

/** One number with a small label above it; shows a dash when there's nothing to measure. */
function Stat({ label, value, unit, title }: { label: string; value: string | null; unit?: string; title?: string }) {
  return (
    <div className="min-w-0 px-2 first:pl-0 last:pr-0" title={title}>
      <dt className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">{label}</dt>
      <dd className={`truncate font-mono text-base leading-tight tabular-nums ${value == null ? 'text-ink-faint' : 'text-ink'}`}>
        {value ?? '—'}
        {value != null && unit && <span className="ml-0.5 text-xs text-ink-soft">{unit}</span>}
      </dd>
    </div>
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

/** One glance: what the robot is doing, where it's going, and how long, how far and how fast. */
export function StatsPanel() {
  const s = useRobot((st) => st.snapshot);
  // ETAs come in sim seconds; show wall-clock time when the demo runs fast
  const speedUp = useRobot((st) => (st.demo ? st.simSpeed : 1));
  const toYou = useDistanceToYou();
  if (!s) return null;
  const st = STATUS_COPY[s.status];
  const enRoute = s.status === 'navigating' || s.status === 'blocked';
  const name = BRAND.name.toLowerCase();
  const dist = s.distanceRemaining;

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <span
          className={`-rotate-2 shrink-0 rounded-[4px_7px_5px_6px] border-[2.5px] px-2 py-0.5 font-mono text-sm font-bold uppercase tracking-wider opacity-90 ${TONE[st.tone]}`}
        >
          {st.label}
        </span>
        <span className="truncate font-hand text-xl text-ink-soft">
          {s.goal ? `→ ${s.goal.label ?? 'that spot'}` : s.status === 'driving' ? `you're driving ${name}` : `${name} is free`}
        </span>
      </div>
      <dl className="grid grid-cols-4 divide-x divide-ink/15">
        <Stat label="eta" value={enRoute && s.eta != null ? fmtDuration(s.eta / speedUp) : null} />
        <Stat label="distance" value={enRoute && Number.isFinite(dist) ? dist.toFixed(dist >= 100 ? 0 : 1) : null} unit="m" />
        <Stat label="speed" value={s.speed.toFixed(2)} unit="m/s" />
        <Stat label="to you" value={toYou.value} unit={toYou.unit} title={toYou.note} />
      </dl>
      {s.safety && <SafetyLine safety={s.safety} />}
    </section>
  );
}
