import { useEffect } from 'react';
import { BRAND } from '../brand';
import { MapScene } from '../components/map/MapScene';
import { useRobot } from '../robot/store';

/**
 * The live map on its own: the 3D overhead view and the 2D floor plan, full screen,
 * with nothing else around it.
 *
 * It runs the pretend robot by default. Add ?robot=ws://<pi>:9090 to the address to
 * show the real robot instead.
 */
export function MapView() {
  const attach = useRobot((s) => s.attach);
  const client = useRobot((s) => s.client);
  const connected = useRobot((s) => s.snapshot?.connected ?? false);
  // re-render when the robot changes floor so we pick up the new floor's map
  const floor = useRobot((s) => s.snapshot?.floor);
  const error = useRobot((s) => s.error);
  const mode = new URLSearchParams(location.search).has('robot') ? 'ros' : 'sim';

  useEffect(() => attach(mode), [attach, mode]);

  const plan = client?.getFloorPlan();

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex shrink-0 items-center justify-between gap-3 border-b-2 border-ink/80 px-4 py-2">
        <span className="font-hand text-2xl text-ink">{BRAND.name.toLowerCase()} / map</span>
        {client && (
          <span
            className={`rounded-[4px_6px_5px_7px] border-2 px-1.5 font-mono text-[11px] font-bold uppercase tracking-wider ${
              client.isSimulated
                ? 'border-mail-blue text-mail-blue'
                : connected
                  ? 'border-stamp-green text-stamp-green'
                  : 'border-mail-red text-mail-red'
            }`}
          >
            {client.isSimulated ? 'pretend robot' : connected ? 'live robot' : 'reconnecting…'}
          </span>
        )}
      </header>

      {error && <div className="border-b-2 border-mail-red bg-mail-red/10 px-4 py-2 font-hand text-xl text-mail-red">uh oh: {error}</div>}

      {plan && (
        <main data-floor={floor} className="min-h-0 flex-1">
          <MapScene plan={plan} />
        </main>
      )}
    </div>
  );
}
