import { BRAND, STATUS_COPY } from '../../brand';
import { useRobot } from '../../robot/store';
import { fmtDuration, fmtMeters } from './format';

const TONE: Record<string, string> = {
  ink: 'border-ink text-ink',
  blue: 'border-mail-blue text-mail-blue',
  green: 'border-stamp-green text-stamp-green',
  amber: 'border-[#b8741a] text-[#b8741a]',
  red: 'border-mail-red text-mail-red',
};

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="sketch-soft bg-card px-3 py-1.5">
      <div className="font-hand text-lg leading-none text-ink-soft">{label}</div>
      <div className="mt-0.5 font-mono text-lg font-bold tabular-nums text-ink">{value}</div>
    </div>
  );
}

export function StatsPanel() {
  const s = useRobot((st) => st.snapshot);
  // ETAs come in sim seconds; show wall-clock time when the demo runs fast
  const speedUp = useRobot((st) => (st.demo ? st.simSpeed : 1));
  if (!s) return null;
  const st = STATUS_COPY[s.status];
  const batteryPct = Math.round((s.battery ?? 0) * 100);
  const moving = s.status === 'navigating';

  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        {/* status as a rubber stamp */}
        <span
          className={`-rotate-2 border-[2.5px] px-2 py-0.5 font-mono text-sm font-bold uppercase tracking-wider ${TONE[st.tone]} rounded-[4px_7px_5px_6px] opacity-90`}
        >
          {st.label}
        </span>
        <span className="truncate font-hand text-xl text-ink-soft">
          {s.goal ? `→ ${s.goal.label ?? 'that spot'}` : `${BRAND.name.toLowerCase()} is free`}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Stat label="arrives in" value={moving ? fmtDuration(s.eta == null ? null : s.eta / speedUp) : '—'} />
        <Stat label="distance left" value={moving ? fmtMeters(s.distanceRemaining) : '—'} />
        <Stat label="speed" value={`${s.speed.toFixed(2)} m/s`} />
        <Stat label="on the road for" value={s.goal ? fmtDuration(s.elapsed) : '—'} />
      </div>
      <div className="sketch-soft bg-card px-3 py-2">
        <div className="flex items-baseline justify-between">
          <span className="font-hand text-lg leading-none text-ink-soft">battery</span>
          <span className="font-mono text-sm font-bold">{batteryPct}%</span>
        </div>
        {/* battery as a little drawn cell */}
        <div className="mt-1 flex items-center">
          <div className="h-3.5 flex-1 rounded-[3px] border-2 border-ink p-[2px]">
            <div
              className={`h-full rounded-[1px] ${batteryPct > 30 ? 'bg-stamp-green' : batteryPct > 15 ? 'bg-[#e0a43a]' : 'bg-mail-red'}`}
              style={{ width: `${batteryPct}%` }}
            />
          </div>
          <div className="h-2 w-1 rounded-r-sm bg-ink" />
        </div>
        <div className="mt-1.5 flex justify-between font-mono text-[11px] text-ink-soft">
          <span>
            x {s.pose.x.toFixed(2)} y {s.pose.y.toFixed(2)} θ {((Math.round((s.pose.theta * 180) / Math.PI) % 360) + 360) % 360}°
          </span>
          <span>odo {fmtMeters(s.odometer)}</span>
        </div>
      </div>
    </section>
  );
}
