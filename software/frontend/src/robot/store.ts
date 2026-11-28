import { create } from 'zustand';
import { building } from '../data/floorplan';
import { pathLength } from '../lib/grid';
import type { RobotClient } from './RobotClient';
import { createRosbridgeClient } from './RosbridgeRobotClient';
import { SimRobotClient } from './SimRobotClient';
import type { Goal, LogEntry, Point2D, RobotSnapshot } from './types';

export type ClickMode = 'navigate' | 'obstacle';

const MAX_LOG = 100;

interface RobotStore {
  client: RobotClient | null;
  snapshot: RobotSnapshot | null;
  logs: LogEntry[];
  /** goal picked on the map but not sent yet */
  pendingGoal: Goal | null;
  previewPath: Point2D[] | null;
  clickMode: ClickMode;
  error: string | null;

  attach(mode: 'sim' | 'ros'): () => void;
  pickGoal(goal: Goal): void;
  clearPending(): void;
  sendPending(): Promise<void>;
  cancel(): void;
  confirmElevator(): void;
  returnHome(): Promise<void>;
  setClickMode(mode: ClickMode): void;
  mapClick(p: Point2D): void;
}

export const useRobot = create<RobotStore>((set, get) => ({
  client: null,
  snapshot: null,
  logs: [],
  pendingGoal: null,
  previewPath: null,
  clickMode: 'navigate',
  error: null,

  attach(mode) {
    let client: RobotClient;
    try {
      client =
        mode === 'ros'
          ? createRosbridgeClient(import.meta.env.VITE_ROSBRIDGE_URL ?? 'ws://localhost:9090')
          : new SimRobotClient(building);
    } catch (e) {
      set({ error: (e as Error).message });
      return () => {};
    }
    const unsub = client.subscribe((snapshot) => {
      set({ snapshot });
      // keep the preview fresh while the robot moves or obstacles change
      const pending = get().pendingGoal;
      if (pending) {
        set({ previewPath: client.planPath(pending.position, pending.floor) });
      }
    });
    const unlog = client.onLog((e) => set((s) => ({ logs: [e, ...s.logs].slice(0, MAX_LOG) })));
    set({ client, snapshot: client.getSnapshot(), logs: [], error: null, pendingGoal: null, previewPath: null });
    client.connect().catch((e: Error) => set({ error: e.message }));
    return () => {
      unsub();
      unlog();
      client.dispose();
      set({ client: null, snapshot: null });
    };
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
    set({ clickMode });
  },

  mapClick(p) {
    const { clickMode, client, snapshot } = get();
    if (!client) return;
    if (clickMode === 'obstacle') client.addObstacle?.(p);
    else get().pickGoal({ position: p, floor: snapshot?.floor });
  },
}));

export function previewDistance(path: Point2D[] | null): number | null {
  return path ? pathLength(path) : null;
}
