import type { FloorPlan, Goal, LogEntry, Point2D, RobotSnapshot } from './types';

/**
 * Everything the UI needs from a robot. The simulator implements it today;
 * a rosbridge client (ROS 2 + Nav2) can implement the same surface later.
 */
export interface RobotClient {
  /** Short label shown in the UI, e.g. "Simulation" or "Live (rosbridge)". */
  readonly label: string;
  readonly isSimulated: boolean;

  connect(): Promise<void>;
  dispose(): void;

  getFloorPlan(): FloorPlan;
  getSnapshot(): RobotSnapshot;

  /** Called whenever robot state changes (pose updates arrive at ~20 Hz). */
  subscribe(listener: (s: RobotSnapshot) => void): () => void;
  onLog(listener: (e: LogEntry) => void): () => void;

  /** Plan a route without moving — used for the preview line. Null if unreachable. */
  planPath(goal: Point2D): Point2D[] | null;
  /** Like Nav2 NavigateToPose. Resolves true if accepted. */
  sendGoal(goal: Goal): Promise<boolean>;
  cancel(): void;
  returnHome(): Promise<boolean>;

  /** Drop a dynamic obstacle at a world point (sim only for now). */
  addObstacle?(p: Point2D): void;
  clearObstacles?(): void;
}
