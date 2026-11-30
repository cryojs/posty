import { create } from 'zustand';
import { engLgWorld } from '../data/engLgWorld';
import { buildingFor, currentMap } from '../data/maps';
import { LidarMap } from '../lidar/LidarMap';
import { pathLength } from '../lib/grid';
import type { RobotClient } from './RobotClient';
import { createRosbridgeClient } from './RosbridgeRobotClient';
import { SimRobotClient } from './SimRobotClient';
import type { Goal, LogEntry, Point2D, RobotSnapshot } from './types';
import { buildContext, type Pointer } from './context';
import { heardText, runVoiceTool, type VoiceCommand, type VoiceOsPresence, type VoiceTool } from './voice';

/** what a click on the map does: plan a trip, drop a box (demo), or say where the robot is */
export type ClickMode = 'navigate' | 'obstacle' | 'pose';
/** the sidebar's two jobs: send deliveries, or drive by remote control */
export type Panel = 'deliver' | 'drive';

/** What the maps draw. */
export interface Layers {
  /** the architect's floor plan, printed on the floor */
  plan: boolean;
  /** what the lidar has mapped so far, plus the live sweep */
  lidar: boolean;
}

const MAX_LOG = 100;
const MAX_VOICE = 30;
/** the route preview is a full A* run; on the 134 m map that's ~50 ms, so don't redo it every tick */
const PREVIEW_REFRESH_MS = 1000;
/** /web/context: at least this often while the control room is open, and at most this often while the mouse moves */
const CONTEXT_EVERY_MS = 1000;
const CONTEXT_MIN_GAP_MS = 150;

const ROBOT_RADIUS = import.meta.env.VITE_MAP === 'placeholder' ? 0 : 0.2;

/** How far back (entries) and how long ago (ms) a repeat still folds into the earlier line. */
const FOLD_WITHIN = 3;
const FOLD_MS = 60_000;

/**
 * Add a log entry, newest first. Saying the same thing again soon after moves that line to the
 * top with a count, instead of stacking up copies.
 */
export function addLog(logs: LogEntry[], e: LogEntry): LogEntry[] {
  const i = logs
    .slice(0, FOLD_WITHIN)
    .findIndex((l) => l.message === e.message && l.kind === e.kind && l.level === e.level && e.time - l.time < FOLD_MS);
  if (i < 0) return [e, ...logs].slice(0, MAX_LOG);
  const old = logs[i];
  const folded: LogEntry = { ...old, time: e.time, at: e.at ?? old.at, floor: e.floor ?? old.floor, count: (old.count ?? 1) + 1 };
  return [folded, ...logs.slice(0, i), ...logs.slice(i + 1)];
}

/** ?robot=ws://pi:9090 in the address bar beats VITE_ROSBRIDGE_URL, so one build can reach any robot. */
export function rosbridgeUrl(): string {
  const fromQuery = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('robot') : null;
  return fromQuery || import.meta.env.VITE_ROSBRIDGE_URL || 'ws://localhost:9090';
}

interface RobotStore {
  client: RobotClient | null;
  snapshot: RobotSnapshot | null;
  logs: LogEntry[];
  /** voice commands (VoiceOS on the robot, the try-it buttons in /demo), newest first */
  voice: VoiceCommand[];
  /** Run a voice command from the control room's talk box or mic, the same tools VoiceOS has. */
  tryVoice(tool: VoiceTool, said?: string): Promise<VoiceCommand | null>;
  /** the mouse on the map, shared with the voice side so "go there" works */
  pointer: Pointer | null;
  setPointer(at: Point2D, place?: string): void;
  /** the last /web/voiceos heartbeat: VoiceOS is running software/voice */
  voiceos: VoiceOsPresence | null;
  /** read Posty's replies out loud (speechSynthesis) */
  speak: boolean;
  setSpeak(on: boolean): void;
  /** goal picked on the map but not sent yet */
  pendingGoal: Goal | null;
  previewPath: Point2D[] | null;
  clickMode: ClickMode;
  /** in 'pose' mode: where the robot is, waiting for a second click for the way it faces */
  poseAnchor: Point2D | null;
  panel: Panel;
  setPanel(panel: Panel): void;
  error: string | null;
  layers: Layers;
  simSpeed: number;
  /** the map view keeps the robot in frame; off once you pan away */
  follow: boolean;
  setFollow(on: boolean): void;
  /** a spot the map views should fly to (e.g. from the log); `seq` changes on every request */
  focus: { at: Point2D; seq: number } | null;
  focusOn(at: Point2D): void;
  clearLogs(): void;
  /** lidar-built map per floor */
  lidarMaps: Map<number, LidarMap>;

  /** `demo` turns on the simulator-only toys (speed control, dropping boxes) */
  attach(mode: 'sim' | 'ros', opts?: { demo?: boolean }): () => void;
  demo: boolean;
  pickGoal(goal: Goal): void;
  clearPending(): void;
  sendPending(): Promise<void>;
  cancel(): void;
  confirmElevator(): void;
  returnHome(): Promise<void>;
  setClickMode(mode: ClickMode): void;
  mapClick(p: Point2D): void;
  setLayer(layer: keyof Layers, on: boolean): void;
  setSimSpeed(speed: number): void;
  resetLidar(): void;
  /** lidar map for the robot's current floor (created on first use) */
  lidarMap(): LidarMap | null;
}

export const useRobot = create<RobotStore>((set, get) => {
  const lidarFor = (floor: number): LidarMap | null => {
    const { client, lidarMaps } = get();
    if (!client) return null;
    let m = lidarMaps.get(floor);
    if (!m) {
      const plan = client.getBuilding().floors.find((f) => f.floor === floor);
      if (!plan) return null;
      m = new LidarMap(plan.grid);
      lidarMaps.set(floor, m);
    }
    return m;
  };

  /** a voice command arrived: remember it, and write it in the logbook with a microphone */
  const heard = (c: VoiceCommand) => {
    const entry: LogEntry = {
      id: -c.id, // clients count their own entries up from 1
      time: c.time,
      level: c.ok ? 'info' : 'warn',
      message: `“${heardText(c)}” → ${c.reply}`,
      kind: 'voice',
    };
    set((s) => ({ voice: [c, ...s.voice].slice(0, MAX_VOICE), logs: [entry, ...s.logs].slice(0, MAX_LOG) }));
    // VoiceOS's "send it" sent the trip picked here: it isn't pending any more
    if (c.via === 'voiceos' && c.ok && c.pointed === 'picked') set({ pendingGoal: null, previewPath: null });
  };

  return {
    client: null,
    snapshot: null,
    logs: [],
    voice: [],
    pointer: null,
    voiceos: null,
    speak: true,
    pendingGoal: null,
    previewPath: null,
    clickMode: 'navigate',
    poseAnchor: null,
    panel: 'deliver',
    error: null,
    layers: { plan: true, lidar: true },
    demo: false,
    simSpeed: 1,
    follow: true,
    focus: null,
    lidarMaps: new Map(),

    attach(mode, opts = {}) {
      const demo = !!opts.demo;
      // read when connecting, not when the app loads: signing in changes the default map
      const map = currentMap();
      // /demo gets a cleaned copy of the lidar scan; the pretend robot on the TMU plan gets
      // the furniture and people the drawing leaves out
      const building = buildingFor(map, demo);
      let client: RobotClient;
      try {
        client =
          mode === 'ros'
            ? createRosbridgeClient(rosbridgeUrl(), building, { robotRadius: ROBOT_RADIUS || 0.25 })
            : new SimRobotClient(building, { robotRadius: ROBOT_RADIUS, world: map === 'plan' ? engLgWorld : undefined });
      } catch (e) {
        set({ error: (e as Error).message });
        return () => {};
      }
      let lastPreview = 0;
      let lastObstacles: unknown = null;
      let lastFloor: number | null = null;
      let lastMapVersion: number | undefined;

      const unsub = client.subscribe((snapshot) => {
        // the robot sent a new map: start the lidar layer again on its grid
        if (snapshot.mapVersion !== lastMapVersion) {
          lastMapVersion = snapshot.mapVersion;
          set({ lidarMaps: new Map() });
        }
        set({ snapshot });
        const { pendingGoal } = get();
        if (pendingGoal) {
          // keep the preview fresh while the robot moves or obstacles change, without
          // re-running A* twenty times a second
          const now = performance.now();
          if (
            snapshot.obstacles !== lastObstacles ||
            snapshot.floor !== lastFloor ||
            now - lastPreview > PREVIEW_REFRESH_MS
          ) {
            lastPreview = now;
            set({ previewPath: client.planPath(pendingGoal.position, pendingGoal.floor) });
          }
        }
        lastObstacles = snapshot.obstacles;
        lastFloor = snapshot.floor;
      });
      const unlog = client.onLog((e) => set((s) => ({ logs: addLog(s.logs, e) })));
      const unvoice = client.onVoice?.((c) => heard(c)) ?? (() => {});
      const unpresence = client.onVoiceOs?.((voiceos) => set({ voiceos })) ?? (() => {});
      // tell the voice side what's on screen: every second, and soon after the mouse moves
      let lastShared = 0;
      let shareTimer: ReturnType<typeof setTimeout> | undefined;
      const share = () => {
        shareTimer = undefined;
        lastShared = Date.now();
        const st = get();
        if (typeof document !== 'undefined' && document.hidden) return;
        client.shareContext?.(buildContext({ pointer: st.pointer, pendingGoal: st.pendingGoal, panel: st.panel, demo: st.demo, floor: st.snapshot?.floor }));
      };
      const heartbeat = client.shareContext ? setInterval(share, CONTEXT_EVERY_MS) : undefined;
      const unshare = client.shareContext
        ? useRobot.subscribe((st, prev) => {
            if (st.pointer === prev.pointer && st.pendingGoal === prev.pendingGoal && st.panel === prev.panel) return;
            if (!shareTimer) shareTimer = setTimeout(share, Math.max(0, CONTEXT_MIN_GAP_MS - (Date.now() - lastShared)));
          })
        : () => {};
      const unscan =
        client.onScan?.((scan) => {
          const floor = get().snapshot?.floor;
          if (floor !== undefined) lidarFor(floor)?.integrate(scan);
        }) ?? (() => {});
      set({
        client,
        snapshot: client.getSnapshot(),
        logs: [],
        voice: [],
        voiceos: null,
        pointer: null,
        error: null,
        pendingGoal: null,
        previewPath: null,
        lidarMaps: new Map(),
        demo,
        clickMode: 'navigate',
        poseAnchor: null,
        panel: 'deliver',
        // the team control room drives in real time, always
        simSpeed: demo ? get().simSpeed : 1,
      });
      client.setTimeScale?.(get().simSpeed);
      client.connect().catch((e: Error) => set({ error: e.message }));
      return () => {
        unsub();
        unlog();
        unvoice();
        unpresence();
        unshare();
        clearInterval(heartbeat);
        clearTimeout(shareTimer);
        unscan();
        client.dispose();
        set({ client: null, snapshot: null });
      };
    },

    async tryVoice(tool, said) {
      const { client, pointer, pendingGoal } = get();
      if (!client) return null;
      const c = await runVoiceTool(client, tool, said, { pointer, pendingGoal });
      heard(c);
      // "send it" sent the picked trip: it isn't pending any more
      if (c.ok && c.pointed === 'picked') set({ pendingGoal: null, previewPath: null });
      if (get().speak) sayAloud(c.reply);
      return c;
    },

    setPointer(at, place) {
      set({ pointer: { at, place, movedAt: Date.now() } });
    },

    setSpeak(speak) {
      if (!speak && typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
      set({ speak });
    },

    pickGoal(goal) {
      const client = get().client;
      if (!client) return;
      set({ pendingGoal: goal, previewPath: client.planPath(goal.position, goal.floor) });
    },

    clearPending() {
      set({ pendingGoal: null, previewPath: null });
    },

    async sendPending() {
      const { client, pendingGoal } = get();
      if (!client || !pendingGoal) return;
      const ok = await client.sendGoal(pendingGoal);
      if (ok) set({ pendingGoal: null, previewPath: null });
    },

    cancel() {
      get().client?.cancel();
    },

    confirmElevator() {
      get().client?.confirmElevator?.();
    },

    async returnHome() {
      const client = get().client;
      if (!client) return;
      set({ pendingGoal: null, previewPath: null });
      await client.returnHome();
    },

    setClickMode(clickMode) {
      set({ clickMode, poseAnchor: null });
    },

    setPanel(panel) {
      set({ panel });
    },

    mapClick(p) {
      const { clickMode, client, snapshot, demo, poseAnchor } = get();
      if (!client) return;
      if (clickMode === 'obstacle' && demo) client.addObstacle?.(p);
      else if (clickMode === 'pose') {
        // first click: where the robot stands; second click: a point it is facing
        if (!poseAnchor) set({ poseAnchor: p });
        else {
          const theta = Math.atan2(p.y - poseAnchor.y, p.x - poseAnchor.x);
          client.setPose?.({ ...poseAnchor, theta });
          set({ clickMode: 'navigate', poseAnchor: null });
        }
      } else get().pickGoal({ position: p, floor: snapshot?.floor });
    },

    setLayer(layer, on) {
      set((s) => ({ layers: { ...s.layers, [layer]: on } }));
    },

    focusOn(at) {
      set((s) => ({ follow: false, focus: { at, seq: (s.focus?.seq ?? 0) + 1 } }));
    },

    clearLogs() {
      set({ logs: [] });
    },

    setFollow(follow) {
      if (follow !== get().follow) set({ follow });
    },

    setSimSpeed(simSpeed) {
      get().client?.setTimeScale?.(simSpeed);
      set({ simSpeed });
    },


    resetLidar() {
      set({ lidarMaps: new Map() });
    },

    lidarMap() {
      const floor = get().snapshot?.floor;
      return floor === undefined ? null : lidarFor(floor);
    },
  };
});

/** Read a reply out loud in the browser, the robot's voice in the control room. */
export function sayAloud(text: string) {
  if (typeof speechSynthesis === 'undefined' || typeof SpeechSynthesisUtterance === 'undefined' || !text) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.rate = 1.05;
  u.pitch = 1.15;
  speechSynthesis.speak(u);
}

export function previewDistance(path: Point2D[] | null): number | null {
  return path ? pathLength(path) : null;
}
