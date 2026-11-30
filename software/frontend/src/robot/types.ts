// Data shapes loosely mirror ROS 2 / Nav2 messages so a rosbridge client can
// map onto them directly later (nav_msgs/OccupancyGrid, geometry_msgs/Pose2D,
// nav_msgs/Path, NavigateToPose action status).

/** World coordinates in meters, ROS convention: x forward/right, y up the map, theta CCW radians. */
export interface Pose2D {
  x: number;
  y: number;
  theta: number;
}

export interface Point2D {
  x: number;
  y: number;
}

/**
 * Like nav_msgs/OccupancyGrid: row-major, row 0 is the bottom of the map.
 * Values: 0 = free, 100 = occupied, -1 = unknown.
 */
export interface OccupancyGrid {
  width: number;
  height: number;
  /** meters per cell */
  resolution: number;
  /** world position of the bottom-left corner of cell (0, 0) */
  origin: Point2D;
  data: Int8Array | number[];
}

export interface Destination {
  id: string;
  name: string;
  position: Point2D;
  /** which floor this room is on */
  floor: number;
}

export interface FloorPlan {
  name: string;
  /** floor number, e.g. 1 for the ground floor */
  floor: number;
  grid: OccupancyGrid;
  destinations: Destination[];
  /** where the robot parks/charges */
  dock: Pose2D;
  /** optional drawing of the floor, cropped exactly to the grid (URL) */
  planImage?: string;
}

/** An elevator and where its door is on each floor it serves (world coords on that floor's map). */
export interface Elevator {
  id: string;
  name: string;
  doors: Record<number, Point2D>;
}

/** Several floors joined by elevators. Each floor has its own map (its own OccupancyGrid). */
export interface Building {
  name: string;
  floors: FloorPlan[];
  elevators: Elevator[];
}

export type NavStatus =
  | 'idle'
  | 'navigating'
  /** parked at the elevator door, waiting for a human to call it and confirm it's here */
  | 'awaiting_elevator'
  /** inside the elevator, between floors */
  | 'riding'
  | 'arrived'
  | 'cancelled'
  | 'blocked'
  /** a person is driving it by remote control */
  | 'driving';

export interface Goal {
  position: Point2D;
  /** floor the goal is on; defaults to the robot's current floor */
  floor?: number;
  /** optional human label, e.g. a named destination */
  label?: string;
}

/** A delivery that crosses floors: drive to the elevator, wait, ride, drive to the room. */
export interface Trip {
  elevatorId: string;
  elevatorName: string;
  fromFloor: number;
  toFloor: number;
  stage: 'to_elevator' | 'waiting' | 'riding' | 'to_destination';
  /** the elevator door on the floor the robot is heading to / standing on */
  door: Point2D;
}

export interface Obstacle {
  id: string;
  floor: number;
  /** cell-aligned square in world coords */
  center: Point2D;
  size: number;
}

export interface RobotSnapshot {
  connected: boolean;
  /** floor the robot is on */
  floor: number;
  /** set while a delivery needs the elevator */
  trip: Trip | null;
  pose: Pose2D;
  status: NavStatus;
  goal: Goal | null;
  /** remaining planned path, starting at the robot */
  path: Point2D[];
  /** m/s */
  speed: number;
  /** meters left along the path */
  distanceRemaining: number;
  /** seconds, null when not navigating */
  eta: number | null;
  /** seconds since the current goal was sent */
  elapsed: number;
  /** 0..1, or null when nothing measures it */
  battery: number | null;
  /** total distance travelled this session, meters */
  odometer: number;
  obstacles: Obstacle[];
  /** the real robot's motors; null for the simulator, which has none to arm */
  motors: MotorState | null;
  /** the lidar collision check is slowing or stopping the robot right now; null when it isn't */
  safety: SafetyState | null;
  /** bumps when the robot sends a new map or landmarks, so the UI redraws getFloorPlan() */
  mapVersion?: number;
  /** how fast it's moving and turning, measured (the real robot: wheel odometry, docs/velocity.md); null before the first reading */
  velocity?: Velocity | null;
}

/** The robot's measured motion. On the real robot it's /web/velocity, averaged over the last 0.4 s. */
export interface Velocity {
  /** false when it can't be measured right now (a fault, a reboot, a lost link); every speed is 0 then */
  valid: boolean;
  /** why it isn't valid, for people; null when valid */
  reason: string | null;
  /** forward speed, m/s; + forward, − reversing */
  linear: number;
  /** turn rate, rad/s; + counter-clockwise (turning left) */
  angular: number;
  /** wheel ground speeds, m/s; + rolling forward */
  left: number;
  right: number;
  /** Date.now() when it was measured, so the UI can tell when readings stop arriving */
  at: number;
}

/**
 * Why the collision check (Nav2's Collision Monitor on the robot, a wall/box
 * check in the simulator) is holding the robot back, for people.
 */
export interface SafetyState {
  /** 'stop' freezes the robot, 'slow' only limits its speed */
  action: 'stop' | 'slow';
  /** e.g. "stopped: something too close" */
  reason: string;
  /** something in the way, or the lidar itself has gone quiet */
  cause: 'obstacle' | 'lidar';
  /** the collision zone that acted (Nav2 polygon name), when known */
  zone?: string;
}

/**
 * The drive ESP32 as the Pi bridge reports it (esp32_bridge's drive/state).
 * The motors start disarmed and a person must enable them; stops, faults and
 * reconnects disarm them again.
 */
export interface MotorState {
  /** the Pi has the ESP32's USB port open */
  connected: boolean;
  /** fresh wheel feedback is arriving */
  feedback: boolean;
  armed: boolean;
  /** an enable request is in progress */
  arming: boolean;
  /** the ESP32 could be armed now (calibrated, no faults) */
  ready: boolean;
  faults: string[];
  /** why the motors last stopped or refused to start, for people */
  problem: string;
  /** who is driving: Nav2, remote control or nobody */
  source: 'idle' | 'nav' | 'teleop';
}

/**
 * Like sensor_msgs/LaserScan from a 2D lidar, plus the robot pose it was taken
 * from (on the real robot that pose comes from tf at the scan's timestamp).
 * Ray i points at pose.theta + angleMin + i * angleIncrement.
 */
export interface LaserScan {
  pose: Pose2D;
  /** lidar height above the floor, meters */
  height: number;
  angleMin: number;
  angleIncrement: number;
  rangeMax: number;
  /** meters; Infinity (or > rangeMax) = no return */
  ranges: Float32Array;
  /** ms, Date.now() clock */
  stamp: number;
}

export type LogLevel ='info' | 'success' | 'warn' | 'error';

/** What happened, so the log can show a fitting icon and filter by trips vs. problems. */
export type LogKind =
  | 'system'
  | 'depart'
  | 'arrive'
  | 'stop'
  | 'reroute'
  | 'blocked'
  | 'unreachable'
  | 'obstacle'
  | 'tidy'
  | 'elevator'
  | 'battery'
  /** someone asked by voice (VoiceOS) */
  | 'voice';

export interface LogEntry {
  id: number;
  time: number;
  level: LogLevel;
  message: string;
  kind?: LogKind;
  /** where it happened (map frame), so the UI can jump there */
  at?: Point2D;
  floor?: number;
  /** how many times in a row this was said (the logbook folds repeats into one line) */
  count?: number;
}
