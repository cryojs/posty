import { fmtDuration } from '../components/dashboard/format';
import { useRobot } from '../robot/store';
import { fmtDistance, robotToDevice } from './geo';
import { useDeviceLocation } from './useDeviceLocation';

/**
 * PLACEHOLDER: nothing on the robot measures the battery yet, so the panel shows a
 * fixed value. When something publishes /battery_state, use `snapshot.battery` instead
 * (the robot store already reads it).
 */
const BATTERY_PERCENT = 78;

function Metric({ label, value, unit, note }: { label: string; value: string | null; unit?: string; note?: string }) {
  return (
    <div className="min-w-0 px-3 py-2">
      <dt className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">{label}</dt>
      <dd className={`truncate font-mono text-2xl leading-tight tabular-nums ${value == null ? 'text-ink-faint' : 'text-ink'}`}>
        {value ?? '—'}
        {value != null && unit && <span className="ml-0.5 text-sm text-ink-soft">{unit}</span>}
      </dd>
      {note && <p className="truncate font-mono text-[10px] text-ink-faint">{note}</p>}
    </div>
  );
}

/**
 * Four numbers about the delivery: how far the robot is from you (the device you
 * ordered from), when it gets there, how fast it's going, and its battery.
 *
 * Reads the robot from the shared store, so the page must attach a robot first
 * (`useRobot.getState().attach('sim' | 'ros')`, as the control room does).
 * Size and place it with `className`. `layout="row"` (the default) is four across on wide
 * screens; `layout="grid"` is always 2 × 2, for a narrow side column.
 */
export function MetricsPanel({ className = '', layout = 'row' }: { className?: string; layout?: 'row' | 'grid' }) {
  const s = useRobot((st) => st.snapshot);
  // the demo can run the simulator fast; ETAs come in sim seconds
  const speedUp = useRobot((st) => (st.demo ? st.simSpeed : 1));
  const device = useDeviceLocation();

  const enRoute = s?.status === 'navigating' || s?.status === 'blocked';
  const eta = s && enRoute && s.eta != null ? fmtDuration(s.eta / speedUp) : null;

  let distance: { value: string; unit: string } | null = null;
  let distanceNote: string;
  if (device.kind === 'found' && s) {
    distance = fmtDistance(robotToDevice(s.pose, device.at));
    distanceNote = `your location ±${Math.round(device.accuracy)} m`;
  } else {
    distanceNote =
      device.kind === 'locating' ? 'finding you…' : device.kind === 'denied' ? 'location blocked' : 'location not available';
  }

  return (
    <section
      aria-label="Delivery metrics"
      className={`${className} rounded-[9px_12px_8px_11px] border-2 border-ink bg-card shadow-[3px_3px_0_var(--color-ink)]`}
    >
      <dl
        className={
          layout === 'grid'
            ? 'grid grid-cols-2 [&>*]:border-ink/15 [&>*:nth-child(-n+2)]:border-b [&>*:nth-child(odd)]:border-r'
            : 'grid grid-cols-2 divide-ink/15 sm:grid-cols-4 sm:divide-x'
        }
      >
        <Metric label="distance to you" value={distance?.value ?? null} unit={distance?.unit} note={distanceNote} />
        <Metric label="eta" value={eta} note={enRoute ? undefined : 'not on a delivery'} />
        <Metric label="velocity" value={s ? s.speed.toFixed(2) : null} unit="m/s" />
        <Metric label="battery" value={String(BATTERY_PERCENT)} unit="%" />
      </dl>
    </section>
  );
}
