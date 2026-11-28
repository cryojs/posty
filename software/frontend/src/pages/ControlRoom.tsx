import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { logOut, useAuth } from '../auth';
import { BRAND } from '../brand';
import { Launch } from '../components/Launch';
import { Logo } from '../components/doodles';
import { EventLog } from '../components/dashboard/EventLog';
import { CameraFeed } from '../components/dashboard/CameraFeed';
import { DemoTools } from '../components/dashboard/DemoTools';
import { DrivePanel } from '../components/dashboard/DrivePanel';
import { Landmarks } from '../components/dashboard/Landmarks';
import { MissionControls } from '../components/dashboard/MissionControls';
import { MotionPanel } from '../components/dashboard/MotionPanel';
import { MotorsCard } from '../components/dashboard/MotorsCard';
import { StatsPanel } from '../components/dashboard/StatsPanel';
import { PointerHint, VoiceBanner, VoicePanel } from '../components/dashboard/Voice';
import { PlanLanding } from '../components/locate/PlanLanding';
import { MapScene } from '../components/map/MapScene';
import { type Panel, rosbridgeUrl, useRobot } from '../robot/store';
import planPoster from '../assets/eng_lg_plan.png';

const LAUNCH_KEY = 'posty-control-launched';

/**
 * MJPEG stream for the camera tab: ?camera=<url> (or ?camera=off), VITE_CAMERA_URL, or else
 * web_video_server on port 8080 of the robot that rosbridge points at, which is
 * where robot.launch.py puts it.
 */
function cameraUrl(): string | undefined {
  const fromQuery = new URLSearchParams(location.search).get('camera');
  if (fromQuery === 'off') return undefined;
  if (fromQuery || import.meta.env.VITE_CAMERA_URL) return fromQuery || import.meta.env.VITE_CAMERA_URL;
  try {
    const host = new URL(rosbridgeUrl()).hostname;
    return `http://${host}:8080/stream?topic=/image_raw&type=mjpeg&quality=60`;
  } catch {
    return undefined;
  }
}

const PANELS: { id: Panel; label: string }[] = [
  { id: 'deliver', label: 'deliver' },
  { id: 'drive', label: 'drive' },
];

function PanelTabs() {
  const panel = useRobot((s) => s.panel);
  const setPanel = useRobot((s) => s.setPanel);
  const canDrive = useRobot((s) => !!s.client?.teleop);
  if (!canDrive) return null;
  return (
    <div className="flex overflow-hidden rounded-[9px_12px_8px_11px] border-2 border-ink bg-card shadow-[2px_2px_0_var(--color-ink)]" role="tablist">
      {PANELS.map((p) => (
        <button
          key={p.id}
          role="tab"
          aria-selected={panel === p.id}
          onClick={() => setPanel(p.id)}
          className={`flex-1 py-1 text-sm font-semibold ${panel === p.id ? 'bg-ink text-card' : 'text-ink hover:bg-marker'}`}
        >
          {p.id === 'deliver' ? 'deliver a parcel' : 'drive it yourself'}
        </button>
      ))}
    </div>
  );
}

function Shortcuts() {
  return (
    <details className="text-ink-faint">
      <summary className="cursor-pointer list-none font-mono text-[10px] uppercase tracking-widest hover:text-ink-soft">keyboard shortcuts</summary>
      <p className="mt-1 font-mono text-[10px] leading-relaxed">
        1–0 pick a room · ⏎ send · space stop · esc never mind · h home · f follow · hold v talk to {BRAND.short} · wasd look around (drives on the drive tab)
      </p>
    </details>
  );
}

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

/** Keyboard driving: 1–0 pick a room, Enter send, Space stop, Esc never mind, H go home. */
function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return;
      const st = useRobot.getState();
      if (!st.client) return;
      const status = st.snapshot?.status;
      if (/^[0-9]$/.test(e.key)) {
        const dests = st.client.getBuilding().floors.flatMap((f) => f.destinations);
        const d = dests[(Number(e.key) + 9) % 10];
        if (d && status !== 'riding') st.pickGoal({ position: d.position, floor: d.floor, label: d.name });
      } else if (e.key === 'Enter') {
        if (st.pendingGoal && st.previewPath) void st.sendPending();
        else return;
      } else if (e.key === ' ') {
        // don't let space also "click" a focused button
        if (status === 'navigating' || status === 'blocked' || status === 'awaiting_elevator') st.cancel();
      } else if (e.key === 'Escape') {
        st.clearPending();
        st.setClickMode('navigate');
      } else if (e.key === 'f' || e.key === 'F') {
        st.setFollow(true);
      } else if (e.key === 'h' || e.key === 'H') {
        if (status !== 'riding') void st.returnHome();
      } else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

export function ControlRoom({ demo }: { demo: boolean }) {
  const attach = useRobot((s) => s.attach);
  const client = useRobot((s) => s.client);
  const connected = useRobot((s) => s.snapshot?.connected ?? false);
  // re-render when the robot changes floor so we pick up the new floor's map
  const floor = useRobot((s) => s.snapshot?.floor);
  // and when the robot sends a new map or landmarks
  useRobot((s) => s.snapshot?.mapVersion);
  const error = useRobot((s) => s.error);
  const navigate = useNavigate();
  const team = useAuth().status === 'in';
  // ?robot=ws://<pi>:9090 links the live robot without a rebuild
  const mode = demo ? 'sim' : new URLSearchParams(location.search).has('robot') ? 'ros' : (import.meta.env.VITE_ROBOT_MODE ?? 'sim');
  const [launching, launchDone] = useOncePerSession(LAUNCH_KEY);
  const [showPlan, setShowPlan] = useState(false);
  // arriving from the home page's Order button: finish its globe zoom on the floor plan
  const routeLocation = useLocation();
  const [order, setOrder] = useState(() => (routeLocation.state as { order?: { inStart: number } } | null)?.order);
  const mapPanel = useRef<HTMLDivElement>(null);

  useEffect(() => attach(mode, { demo }), [attach, mode, demo]);
  useShortcuts();

  const plan = client?.getFloorPlan();
  const panel = useRobot((s) => s.panel);

  return (
    <div className="flex h-dvh flex-col">
      {order && (
        <PlanLanding
          inStart={order.inStart}
          plan={plan}
          target={mapPanel}
          onDone={() => {
            setOrder(undefined);
            launchDone();
            // so a reload doesn't replay it
            navigate(routeLocation, { replace: true, state: null });
          }}
        />
      )}
      {launching && !order && (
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
              {demo ? 'demo · pretend robot' : 'simulator'}
            </span>
          )}
          {client && !client.isSimulated && (
            <span
              className={`rotate-[-3deg] rounded-[4px_6px_5px_7px] border-2 px-1.5 font-mono text-[11px] font-bold uppercase tracking-wider ${
                connected ? 'border-stamp-green text-stamp-green' : 'border-mail-red text-mail-red'
              }`}
            >
              {connected ? 'live robot' : 'reconnecting…'}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-4">
          {plan?.planImage && (
            <button onClick={() => setShowPlan(true)} className="font-hand text-xl text-ink-soft hover:text-ink">
              floor plan
            </button>
          )}
          {demo ? (
            <Link to={team ? '/control' : '/login'} className="font-hand text-xl text-ink-soft hover:text-ink">
              {team ? 'control room' : 'team login'}
            </Link>
          ) : (
            <button
              onClick={logOut}
              className="font-hand text-xl text-ink-soft hover:text-ink"
            >
              log out
            </button>
          )}
        </div>
      </header>

      {showPlan && (
        // the poster version of the map, for showing people where things are
        <div
          role="dialog"
          aria-label="Floor plan"
          onClick={() => setShowPlan(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/60 p-4"
        >
          <figure onClick={(e) => e.stopPropagation()} className="max-h-full max-w-6xl overflow-auto bg-card p-2 shadow-[4px_5px_0_var(--color-ink)]">
            <img src={planPoster} alt="ENG lower ground floor plan with delivery destinations" className="w-full" />
            <figcaption className="flex items-center justify-between px-1 pt-1 font-hand text-xl text-ink-soft">
              <span>the real floor {BRAND.name.toLowerCase()} drives on. tap outside to close.</span>
              <a href={planPoster} download="eng_lg_plan.png" className="text-mail-blue underline decoration-wavy underline-offset-4">
                download
              </a>
            </figcaption>
          </figure>
        </div>
      )}

      {error && <div className="border-b-2 border-mail-red bg-mail-red/10 px-4 py-2 font-hand text-xl text-mail-red">uh oh: {error}</div>}

      {plan && (
        <main data-floor={floor} className="flex min-h-0 flex-1 flex-col lg:flex-row">
          <div ref={mapPanel} className="relative h-[55vh] min-h-0 shrink-0 lg:h-auto lg:flex-1">
            <MapScene plan={plan} />
            <VoiceBanner />
            <PointerHint />
          </div>
          <aside className="flex min-h-0 flex-col gap-4 overflow-y-auto border-ink/80 bg-paper-2/50 p-4 lg:w-[380px] lg:border-l-2 [&>*]:shrink-0">
            <CameraFeed plan={plan} streamUrl={client?.isSimulated ? undefined : cameraUrl()} />
            <StatsPanel />
            <MotionPanel />
            <VoicePanel title={<h3 className="font-hand text-2xl leading-none text-ink">voice</h3>} />
            <MotorsCard />
            {panel === 'drive' ? <DrivePanel /> : <MissionControls building={client!.getBuilding()} />}
            <Landmarks />
            <DemoTools />
            <EventLog />
            <Shortcuts />
            <PanelTabs />
          </aside>
        </main>
      )}
    </div>
  );
}
