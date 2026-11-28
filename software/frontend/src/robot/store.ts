import { create } from 'zustand';
import { engBuilding } from '../data/engLg';
import { building as placeholderBuilding } from '../data/floorplan';
import { LidarMap } from '../lidar/LidarMap';
import { pathLength } from '../lib/grid';
import type { RobotClient } from './RobotClient';
import { createRosbridgeClient } from './RosbridgeRobotClient';
import { SimRobotClient } from './SimRobotClient';
import type { Goal, LogEntry, Point2D, RobotSnapshot } from './types';
import { heardText, runVoiceTool, type VoiceCommand, type VoiceTool } from './voice';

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

/** VITE_MAP=placeholder brings back the pretend two-floor building (for the elevator flow). */
const BUILDING = import.meta.env.VITE_MAP === 'placeholder' ? placeholderBuilding : engBuilding;
const ROBOT_RADIUS = import.meta.env.VITE_MAP === 'placeholder' ? 0 : 0.2;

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
  /** Demo: run a voice command against the simulator, as VoiceOS would on the robot. */
  tryVoice(tool: VoiceTool, said?: string): Promise<void>;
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
  };

  return {
    client: null,
    snapshot: null,
    logs: [],
    voice: [],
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
      let client: RobotClient;
      try {
        client =
          mode === 'ros'
            ? createRosbridgeClient(rosbridgeUrl(), BUILDING, { robotRadius: ROBOT_RADIUS || 0.25 })
            : new SimRobotClient(BUILDING, { robotRadius: ROBOT_RADIUS });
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
      const unlog = client.onLog((e) => set((s) => ({ logs: [e, ...s.logs].slice(0, MAX_LOG) })));
      const unvoice = client.onVoice?.((c) => heard(c)) ?? (() => {});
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
        unscan();
        client.dispose();
        set({ client: null, snapshot: null });
      };
    },

    async tryVoice(tool, said) {
      const client = get().client;
      if (client) heard(await runVoiceTool(client, tool, said));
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

export function previewDistance(path: Point2D[] | null): number | null {
  return path ? pathLength(path) : null;
}
