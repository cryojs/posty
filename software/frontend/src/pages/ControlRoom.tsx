import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { logOut, useAuth } from '../auth';
import { BRAND } from '../brand';
import { Launch } from '../components/Launch';
import { RobotDoodle } from '../components/doodles';
import { EventLog } from '../components/dashboard/EventLog';
import { CameraFeed } from '../components/dashboard/CameraFeed';
import { DemoTools } from '../components/dashboard/DemoTools';
import { DrivePanel } from '../components/dashboard/DrivePanel';
import { Landmarks } from '../components/dashboard/Landmarks';
import { MissionControls } from '../components/dashboard/MissionControls';
import { PanelFolder } from '../components/dashboard/PanelTabs';
import { MotionPanel } from '../components/dashboard/MotionPanel';
import { MotorsCard } from '../components/dashboard/MotorsCard';
import { StatsPanel } from '../components/dashboard/StatsPanel';
import { PointerHint, VoiceBanner, VoicePanel } from '../components/dashboard/Voice';
import { PlanLanding } from '../components/locate/PlanLanding';
import { MapScene } from '../components/map/MapScene';
import { rosbridgeUrl, useRobot } from '../robot/store';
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

const SHORTCUTS: [string, string][] = [
  ['1–0', 'pick a room'],
  ['enter', 'send'],
  ['space', 'stop'],
  ['esc', 'never mind'],
  ['h', 'go home'],
  ['f', 'follow'],
  ['hold v', `talk to ${BRAND.short}`],
  ['wasd', 'look around, or drive on the drive tab'],
];

function Shortcuts() {
  return (
    <details className="group text-ink-soft">
      <summary className="cr-label cursor-pointer list-none hover:text-ink">
        <span className="inline-block transition-transform group-open:rotate-90">▸</span> keyboard shortcuts
      </summary>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
        {SHORTCUTS.map(([k, what]) => (
          <div key={k} className="contents">
            <dt className="text-right"><kbd className="cr-kbd">{k}</kbd></dt>
            <dd>{what}</dd>
          </div>
        ))}
      </dl>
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
    <div className="control-room flex h-dvh flex-col">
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
      <header className="cr-top relative z-10 flex shrink-0 items-center justify-between gap-3 px-3 py-2.5 sm:px-4">
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
          <Link
            to="/"
            aria-label="Back to the home page"
            className="sticker sticker-sm relative inline-flex -rotate-2 items-center gap-1.5 py-0.5 pl-1.5 pr-3"
          >
            <RobotDoodle className="h-8 w-9 -scale-x-100" />
            <span className="landing-wordmark text-[1.55rem]">
              {BRAND.short}
              <span className="landing-logo-dot" aria-hidden>.</span>
            </span>
          </Link>
          <span className="hidden truncate font-paper text-xl font-semibold text-ink/75 sm:inline">
            control room
            {client?.isSimulated && (
              <span className="ml-1.5 text-base font-medium text-ink/55">({demo ? 'demo, pretend robot' : 'simulator'})</span>
            )}
          </span>
          {client && !client.isSimulated && (
            <span
              className={`sticker sticker-sm relative rotate-2 inline-flex items-center gap-1.5 whitespace-nowrap px-2.5 py-0.5 text-sm ${connected ? '!text-stamp-green' : '!text-mail-red'}`}
            >
              <span className={`h-2 w-2 rounded-full ${connected ? 'animate-pulse bg-stamp-green' : 'bg-mail-red'}`} />
              {connected ? 'live robot' : 'reconnecting…'}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-3">
          {plan?.planImage && (
            <button onClick={() => setShowPlan(true)} className="sticker sticker-sm relative hidden -rotate-1 px-3 py-1 text-sm sm:block">
              floor plan
            </button>
          )}
          {demo ? (
            <Link to={team ? '/control' : '/login'} className="sticker sticker-sm sticker-blue relative rotate-1 px-3 py-1 text-sm">
              {team ? 'control room' : 'team login'}
            </Link>
          ) : (
            <button onClick={logOut} className="sticker sticker-sm relative rotate-1 px-3 py-1 text-sm">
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
          <figure onClick={(e) => e.stopPropagation()} className="max-h-full max-w-6xl overflow-auto rounded-md bg-[#fffdf7] p-3 shadow-[0_26px_50px_#1f2a4466]">
            <img src={planPoster} alt="ENG lower ground floor plan with delivery destinations" className="w-full" />
            <figcaption className="flex items-center justify-between px-1 pt-2 font-paper text-base text-ink-soft">
              <span>the real floor {BRAND.name.toLowerCase()} drives on. tap outside to close.</span>
              <a href={planPoster} download="eng_lg_plan.png" className="font-semibold text-mail-blue underline underline-offset-4">
                download
              </a>
            </figcaption>
          </figure>
        </div>
      )}

      {error && <div className="bg-mail-red px-4 py-2 font-paper text-base font-semibold text-[#fffdf7]">uh oh: {error}</div>}

      {plan && (
        <main data-floor={floor} className="flex min-h-0 flex-1 flex-col lg:flex-row">
          <div ref={mapPanel} className="relative h-[55vh] min-h-0 shrink-0 lg:h-auto lg:flex-1">
            <MapScene plan={plan} />
            <VoiceBanner />
            <PointerHint />
          </div>
          <aside className="cr-side flex min-h-0 flex-col gap-4 overflow-y-auto p-4 lg:w-[380px] lg:shadow-[inset_1px_0_0_#1f2a4422] [&>*]:shrink-0">
            <CameraFeed plan={plan} streamUrl={client?.isSimulated ? undefined : cameraUrl()} />
            <StatsPanel />
            <MotionPanel />
            <VoicePanel title={<h3 className="cr-title">voice</h3>} />
            <MotorsCard />
            <PanelFolder>{panel === 'drive' ? <DrivePanel /> : <MissionControls building={client!.getBuilding()} />}</PanelFolder>
            <Landmarks />
            <DemoTools />
            <EventLog />
            <Shortcuts />
          </aside>
        </main>
      )}
    </div>
  );
}
