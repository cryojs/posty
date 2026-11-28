import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { setLoggedIn } from '../auth';
import { BRAND } from '../brand';
import { Launch } from '../components/Launch';
import { Logo } from '../components/doodles';
import { CameraFeed } from '../components/dashboard/CameraFeed';
import { EventLog } from '../components/dashboard/EventLog';
import { MissionControls } from '../components/dashboard/MissionControls';
import { StatsPanel } from '../components/dashboard/StatsPanel';
import { MapScene } from '../components/map/MapScene';
import { useRobot } from '../robot/store';

const LAUNCH_KEY = 'pidge-control-launched';

function useOncePerSession(key: string): [boolean, () => void] {
  const [show, setShow] = useState(() => {
    try {
      return sessionStorage.getItem(key) !== '1';
    } catch {
      return true;
    }
  });
  const done = () => {
    setShow(false);
    try {
      sessionStorage.setItem(key, '1');
    } catch {
      /* ignore */
    }
  };
  return [show, done];
}

export function ControlRoom({ demo }: { demo: boolean }) {
  const attach = useRobot((s) => s.attach);
  const client = useRobot((s) => s.client);
  const connected = useRobot((s) => s.snapshot?.connected ?? false);
  // re-render when the robot changes floor so we pick up the new floor's map
  const floor = useRobot((s) => s.snapshot?.floor);
  const error = useRobot((s) => s.error);
  const navigate = useNavigate();
  const mode = demo ? 'sim' : (import.meta.env.VITE_ROBOT_MODE ?? 'sim');
  const [launching, launchDone] = useOncePerSession(LAUNCH_KEY);

  useEffect(() => attach(mode), [attach, mode]);

  const plan = client?.getFloorPlan();

  return (
    <div className="flex h-dvh flex-col">
      {launching && (
        <Launch
          ready={connected || !!error}
          waitingText={`calling ${BRAND.name.toLowerCase()}…`}
          onDone={launchDone}
        />
      )}
      <div className="airmail h-1.5 w-full shrink-0" />
      <header className="flex shrink-0 items-center justify-between gap-3 border-b-2 border-ink/80 px-4 py-2">
        <div className="flex min-w-0 items-center gap-3">
          <Link to="/" aria-label="Back to the home page">
            <Logo />
          </Link>
          <span className="hidden font-hand text-2xl text-ink-soft sm:inline">/ control room</span>
          {client?.isSimulated && (
            <span className="rotate-[-3deg] rounded-[4px_6px_5px_7px] border-2 border-mail-blue px-1.5 font-mono text-[11px] font-bold uppercase tracking-wider text-mail-blue">
              {demo ? 'demo · pretend robot' : 'simulated'}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-4">
          {plan && <span className="hidden font-hand text-xl text-ink-faint lg:inline">map: {plan.name}</span>}
          {demo ? (
            <Link to="/login" className="font-hand text-xl text-ink-soft hover:text-ink">
              team login
            </Link>
          ) : (
            <button
              onClick={() => {
                setLoggedIn(false);
                navigate('/');
              }}
              className="font-hand text-xl text-ink-soft hover:text-ink"
            >
              log out
            </button>
          )}
        </div>
      </header>

      {error && <div className="border-b-2 border-mail-red bg-mail-red/10 px-4 py-2 font-hand text-xl text-mail-red">uh oh: {error}</div>}

      {plan && (
        <main data-floor={floor} className="flex min-h-0 flex-1 flex-col lg:flex-row">
          <div className="h-[55vh] min-h-0 shrink-0 lg:h-auto lg:flex-1">
            <MapScene plan={plan} />
          </div>
          <aside className="flex min-h-0 flex-col gap-5 overflow-y-auto border-ink/80 bg-paper-2/50 p-4 pt-6 lg:w-[380px] lg:border-l-2">
            <CameraFeed plan={plan} />
            <StatsPanel />
            <MissionControls building={client!.getBuilding()} />
            <EventLog />
          </aside>
        </main>
      )}
    </div>
  );
}
