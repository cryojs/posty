import { useEffect } from 'react';
import { BRAND } from '../brand';
import { CameraFeed } from '../camera-feed';
import { MapScene } from '../components/map/MapScene';
import { MetricsPanel } from '../metrics-panel';
import { useRobot } from '../robot/store';

/** pretend robot / live robot / reconnecting */
function RobotBadge() {
  const client = useRobot((s) => s.client);
  const connected = useRobot((s) => s.snapshot?.connected ?? false);
  if (!client) return null;
  const [text, tone] = client.isSimulated
    ? ['pretend robot', 'border-mail-blue text-mail-blue']
    : connected
      ? ['live robot', 'border-stamp-green text-stamp-green']
      : ['reconnecting…', 'border-mail-red text-mail-red'];
  return (
    <span className={`rounded-[4px_6px_5px_7px] border-2 bg-card px-1.5 font-mono text-[11px] font-bold uppercase tracking-wider ${tone}`}>
      {text}
    </span>
  );
}

/**
 * The live page: the map fills the screen as the background, with the robot's camera
 * and the delivery metrics down the right-hand side and a "bring it to me" button at
 * the bottom. The map keeps its own controls in the top-left corner.
 *
 * It runs the pretend robot by default. Add ?robot=ws://<pi>:9090 to the address to
 * show the real robot instead (the camera then comes from that Pi too).
 */
export function MapView() {
  const attach = useRobot((s) => s.attach);
  const client = useRobot((s) => s.client);
  // re-render when the robot changes floor so we pick up the new floor's map
  const floor = useRobot((s) => s.snapshot?.floor);
  const error = useRobot((s) => s.error);
  const mode = new URLSearchParams(location.search).has('robot') ? 'ros' : 'sim';

  useEffect(() => attach(mode), [attach, mode]);

  const plan = client?.getFloorPlan();

  return (
    <div className="relative h-dvh overflow-hidden bg-paper">
      {plan && (
        <main data-floor={floor} className="absolute inset-0">
          <MapScene plan={plan} />
        </main>
      )}

      {/* right-hand side: who we're watching, what it sees, how the delivery is going */}
      <aside className="pointer-events-none absolute right-3 top-3 z-10 flex w-[clamp(200px,min(30vw,55vh),440px)] flex-col items-end gap-2 [&>*]:pointer-events-auto">
        <div className="flex items-center gap-2 rounded-[6px_9px_7px_8px] bg-card/90 px-2 py-0.5 shadow-[2px_2px_0_var(--color-ink)]">
          <span className="font-hand text-xl leading-tight text-ink">{BRAND.name.toLowerCase()}</span>
          <RobotBadge />
        </div>
        <CameraFeed className="w-full" />
        <MetricsPanel layout="grid" className="w-full" />
      </aside>

      {error && (
        <p className="absolute left-1/2 top-16 z-10 -translate-x-1/2 rounded-sm border-2 border-mail-red bg-card px-3 py-1 font-hand text-xl text-mail-red">
          uh oh: {error}
        </p>
      )}

      {/* PLACEHOLDER: does nothing yet. It will send the robot to the person who ordered. */}
      <button
        type="button"
        onClick={() => {}}
        className="absolute bottom-6 left-1/2 z-10 -translate-x-1/2 rounded-full border-[2.5px] border-ink bg-mail-red px-7 py-3 font-hand text-2xl text-card shadow-[3px_4px_0_var(--color-ink)] transition-transform hover:-translate-y-0.5 active:translate-y-0.5"
      >
        bring it to me
      </button>
    </div>
  );
}
