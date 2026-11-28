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
}

export interface FloorPlan {
  name: string;
  grid: OccupancyGrid;
  destinations: Destination[];
  /** where the robot parks/charges */
  dock: Pose2D;
}

export type NavStatus =
  | 'idle'
  | 'navigating'
  | 'arrived'
  | 'cancelled'
  | 'blocked';

export interface Goal {
  position: Point2D;
  /** optional human label, e.g. a named destination */
  label?: string;
}

export interface Obstacle {
  id: string;
  /** cell-aligned square in world coords */
  center: Point2D;
  size: number;
}

export interface RobotSnapshot {
  connected: boolean;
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
  /** 0..1 */
  battery: number;
  /** total distance travelled this session, meters */
  odometer: number;
  obstacles: Obstacle[];
}

export type LogLevel = 'info' | 'success' | 'warn' | 'error';

export interface LogEntry {
  id: number;
  time: number;
  level: LogLevel;
  message: string;
}
