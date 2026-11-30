import type { ScreenContext } from './context';
import type { VoiceCommand, VoiceOsPresence } from './voice';
import type { Building, FloorPlan, Goal, LaserScan, LogEntry, Point2D, Pose2D, RobotSnapshot } from './types';
import type { WorldView } from './world';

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

  /** Map of the floor the robot is on right now. */
  getFloorPlan(): FloorPlan;
  /** Every floor and elevator. */
  getBuilding(): Building;
  /** the simulator only: furniture and people the map leaves out, for the robot's camera */
  getWorld?(): WorldView | null;
  getSnapshot(): RobotSnapshot;

  /** Called whenever robot state changes (pose updates arrive at ~20 Hz). */
  subscribe(listener: (s: RobotSnapshot) => void): () => void;
  onLog(listener: (e: LogEntry) => void): () => void;
  /** 2D lidar scans (~10 Hz), like the /scan topic. */
  onScan?(listener: (scan: LaserScan) => void): () => void;
  /** Voice commands from VoiceOS (software/voice publishes them on /web/voice), and what the robot said back. */
  onVoice?(listener: (command: VoiceCommand) => void): () => void;
  /** software/voice says it's running inside VoiceOS (/web/voiceos, every few seconds). */
  onVoiceOs?(listener: (presence: VoiceOsPresence) => void): () => void;
  /** Tell the voice side what's on screen (/web/context), for "Posty, go there". */
  shareContext?(context: ScreenContext): void;

  /**
   * Plan a route without moving — used for the preview line. Null if unreachable.
   * For a goal on another floor this returns the first leg, to the elevator door.
   */
  planPath(goal: Point2D, floor?: number): Point2D[] | null;
  /** Like Nav2 NavigateToPose. Resolves true if accepted. */
  sendGoal(goal: Goal): Promise<boolean>;
  cancel(): void;
  returnHome(): Promise<boolean>;
  /** A human says the elevator is here and held open. Resumes a trip waiting at the elevator. */
  confirmElevator?(): void;

  /**
   * Remote control: forward speed (m/s, + forward) and turn rate (rad/s, + left).
   * Call it about 10 times a second while driving; the robot stops on its own
   * when the calls stop. Taking over cancels any delivery in progress.
   */
  teleop?(linear: number, angular: number): void;
  /** Real robot only: ask the drive ESP32 to enable the motors. Resolves to an error message, or null. */
  enableMotors?(): Promise<string | null>;
  /** Real robot only: stop and disarm the motors until someone enables them again. */
  disableMotors?(): void;
  /** Real robot only: save where the robot stands as a named spot on its map. Returns an error message, or null. */
  addLandmark?(name: string): string | null;
  /** Real robot only: forget a saved spot (its destination id). */
  removeLandmark?(id: string): void;
  /**
   * A point in the UI's coordinates -> the floor plan's own coordinates (the frame the
   * building is placed in the real world with). Null when the robot's map hasn't been
   * placed on the floor plan. Missing means the UI already works in floor-plan coordinates.
   */
  toFloorPlan?(p: Point2D): Point2D | null;
  /** Tell localization where the robot is (like RViz's 2D Pose Estimate). */
  setPose?(pose: Pose2D): void;

  /** Drop a dynamic obstacle at a world point (sim only for now). */
  addObstacle?(p: Point2D): void;
  clearObstacles?(): void;
  /** Sim only: run time faster than real time (1 = real time). */
  setTimeScale?(scale: number): void;
}
