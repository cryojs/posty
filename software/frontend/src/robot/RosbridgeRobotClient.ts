import { inflate, pathLength } from '../lib/grid';
import { planOnGrid } from '../lib/plan';
import type { RobotClient } from './RobotClient';
import { type Alignment, IDENTITY, mapToPlan, parseAlignment, planToMap, poseToMap, poseToPlan } from './ros/alignment';
import { describeCollision } from './ros/collision';
import { GOAL_STATUS, Rosbridge, type SocketFactory } from './ros/Rosbridge';
import type { ScreenContext } from './context';
import { parsePresence, parseVoice, type VoiceCommand, type VoiceOsPresence } from './voice';
import type {
  Building,
  FloorPlan,
  Goal,
  LaserScan,
  LogEntry,
  LogKind,
  LogLevel,
  MotorState,
  OccupancyGrid,
  Point2D,
  Pose2D,
  RobotSnapshot,
  SafetyState,
} from './types';
import { invalidVelocity, parseWebVelocity, VELOCITY_STALE_MS } from './velocity';

/**
 * The real robot, through rosbridge on the Pi (software/slam/hotelbot_slam/launch/robot.launch.py).
 *
 *   /web/pose        std_msgs/String (JSON)    robot pose on the map        -> snapshot.pose
 *   /web/scan        std_msgs/String (JSON)    lidar, placed on the map     -> onScan
 *   /web/alignment   std_msgs/String (JSON)    floor plan -> map transform
 *   /map             nav_msgs/OccupancyGrid    the robot's own SLAM map     -> getFloorPlan().grid
 *   /web/landmarks   std_msgs/String (JSON)    saved spots on that map      -> getFloorPlan().destinations
 *   /web/landmark_edit  std_msgs/String (JSON)  addLandmark / removeLandmark
 *   /drive/state     std_msgs/String (JSON)    the drive ESP32's state      -> snapshot.motors
 *   /web/voice       std_msgs/String (JSON)    VoiceOS commands (software/voice) -> onVoice
 *   /web/voiceos     std_msgs/String (JSON)    software/voice is running in VoiceOS -> onVoiceOs
 *   /web/context     std_msgs/String (JSON)    we publish what's on screen, for "go there" <- shareContext
 *   /plan            nav_msgs/Path             Nav2's route                 -> snapshot.path
 *   /web/velocity    std_msgs/String (JSON)    smoothed speed and turn rate (docs/velocity.md) -> snapshot.velocity, .speed
 *   /odom            nav_msgs/Odometry         distance driven; speed only from robots without /web/velocity
 *   /battery_state   sensor_msgs/BatteryState  if anything publishes it     -> snapshot.battery
 *   /teleop_collision_state, /nav_collision_state   nav2_msgs/CollisionMonitorState
 *                    why the lidar collision check is slowing or stopping it -> snapshot.safety
 *   /navigate_to_pose  nav2_msgs/action/NavigateToPose   sendGoal / cancel
 *   /cmd_vel_teleop  geometry_msgs/Twist       remote control
 *   /drive/arm, /drive/stop  std_srvs/Trigger  enable / disable the motors
 *   /initialpose     geometry_msgs/PoseWithCovarianceStamped   "the robot is here"
 *
 * Once the robot sends its SLAM map (/map, from slam_toolbox while mapping or
 * map_server on a saved map), the control room draws that map instead of the
 * floor-plan drawing and works in the robot's map coordinates; the named rooms
 * come along only when align_maps has placed the floor plan on it. Before
 * then the UI works in floor-plan coordinates through the alignment. Route
 * previews are planned locally on whichever map is shown; the route Nav2
 * actually drives arrives on /plan.
 */

const NAV_ACTION = '/navigate_to_pose';
const NAV_TYPE = 'nav2_msgs/action/NavigateToPose';
const TWIST = 'geometry_msgs/msg/Twist';
const TRIGGER = 'std_srvs/srv/Trigger';
const STRING = 'std_msgs/msg/String';
const COLLISION_STATE = 'nav2_msgs/msg/CollisionMonitorState';
const POSE_STALE_MS = 1500;
/** destination ids for landmarks start with this, so the UI can tell them from rooms */
export const LANDMARK_PREFIX = 'landmark:';

interface Landmark {
  id: string;
  name: string;
  x: number;
  y: number;
  theta: number;
}

type Json = Record<string, unknown>;

const num = (v: unknown, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const seconds = (d: unknown) => (d && typeof d === 'object' ? num((d as Json).sec) + num((d as Json).nanosec) / 1e9 : 0);

function parse<T>(msg: Json): T | null {
  try {
    return JSON.parse(String(msg.data)) as T;
  } catch {
    return null;
  }
}

const FAULT_WORDS: Record<string, string> = {
  uncalibrated: 'wheels not calibrated',
  left_hall: 'left wheel sensor',
  right_hall: 'right wheel sensor',
  left_stall: 'left wheel stalled',
  right_stall: 'right wheel stalled',
  pwm: 'motor output failed',
  link_timeout: 'lost the Pi link',
  move_timeout: 'move timed out',
  left_direction: 'left wheel turned the wrong way',
  right_direction: 'right wheel turned the wrong way',
};
export const describeFault = (f: string) => FAULT_WORDS[f] ?? f.replace(/_/g, ' ');

export interface RosbridgeOptions {
  robotRadius?: number;
  socketFactory?: SocketFactory;
}

/** slam_toolbox publishes occupancy as 0..100 probabilities; the planner and the walls want 0 / 100 / -1. */
export function gridFromRos(m: Json): OccupancyGrid | null {
  const info = (m.info ?? {}) as Json;
  const width = num(info.width);
  const height = num(info.height);
  const resolution = num(info.resolution);
  const data = m.data;
  if (!width || !height || !(resolution > 0) || !Array.isArray(data) || data.length !== width * height) return null;
  const origin = ((info.origin as Json)?.position ?? {}) as Json;
  const cells = new Int8Array(width * height);
  for (let i = 0; i < cells.length; i++) {
    const v = num(data[i], -1);
    cells[i] = v < 0 ? -1 : v >= 65 ? 100 : 0;
  }
  return { width, height, resolution, origin: { x: num(origin.x), y: num(origin.y) }, data: cells };
}

export class RosbridgeRobotClient implements RobotClient {
  readonly label = 'Live robot';
  readonly isSimulated = false;
  private ros: Rosbridge;
  private plan: FloorPlan;
  private cost: OccupancyGrid;
  private alignment: Alignment = IDENTITY;
  /** the robot's SLAM map, once it has sent one; the UI then works in map coordinates */
  private robotMap: OccupancyGrid | null = null;
  private mapPlan: FloorPlan | null = null;
  private mapVersion = 0;
  private landmarks: Landmark[] = [];
  /** the latest pose in the robot's map frame, where new landmarks go */
  private mapPose: Pose2D | null = null;
  private robotRadius: number;
  private state: RobotSnapshot;
  private listeners = new Set<(s: RobotSnapshot) => void>();
  private logListeners = new Set<(e: LogEntry) => void>();
  private scanListeners = new Set<(s: LaserScan) => void>();
  private voiceListeners = new Set<(c: VoiceCommand) => void>();
  private presenceListeners = new Set<(p: VoiceOsPresence) => void>();
  private unsubs: (() => void)[] = [];
  private logId = 0;
  private goalId: string | null = null;
  private goalStartedAt = 0;
  private poseAt = 0;
  private lastOdom: Point2D | null = null;
  private teleopActive = false;
  /** latest Collision Monitor state for each command source */
  private collision: Record<'teleop' | 'nav', SafetyState | null> = { teleop: null, nav: null };

  constructor(
    url: string,
    private building: Building,
    opts: RosbridgeOptions = {},
  ) {
    this.ros = new Rosbridge(url, opts.socketFactory);
    this.robotRadius = opts.robotRadius ?? 0.25;
    // one floor for now: the floor the robot's map belongs to
    this.plan = building.floors[0];
    this.cost = inflate(this.plan.grid, Math.round((opts.robotRadius ?? 0.25) / this.plan.grid.resolution));
    this.state = {
      connected: false,
      floor: this.plan.floor,
      trip: null,
      pose: { ...this.plan.dock },
      status: 'idle',
      goal: null,
      path: [],
      speed: 0,
      distanceRemaining: 0,
      eta: null,
      elapsed: 0,
      battery: null,
      odometer: 0,
      obstacles: [],
      motors: null,
      safety: null,
    };
  }

  // --- plumbing ---------------------------------------------------------

  async connect(): Promise<void> {
    this.unsubs.push(
      this.ros.onStatus((up) => {
        this.set(up ? { connected: up } : { connected: up, velocity: invalidVelocity('lost the connection to the robot'), speed: 0 });
        if (up) this.log('success', `connected to the robot at ${this.ros.url}`, 'system');
        else this.log('error', 'lost the connection to the robot, retrying…', 'system');
      }),
      this.ros.subscribe('/web/alignment', STRING, (m) => this.onAlignment(m)),
      this.ros.subscribe('/map', 'nav_msgs/msg/OccupancyGrid', (m) => this.onMap(m), 3000),
      this.ros.subscribe('/web/landmarks', STRING, (m) => this.onLandmarks(m)),
      this.ros.subscribe('/web/pose', STRING, (m) => this.onPose(m)),
      this.ros.subscribe('/web/scan', STRING, (m) => this.onScanMsg(m)),
      this.ros.subscribe('/drive/state', STRING, (m) => this.onMotors(m)),
      this.ros.subscribe('/web/voice', STRING, (m) => this.onVoiceMsg(m)),
      this.ros.subscribe('/web/voiceos', STRING, (m) => {
        const p = parsePresence(String(m.data));
        if (p) for (const l of this.presenceListeners) l(p);
      }),
      this.ros.subscribe('/plan', 'nav_msgs/msg/Path', (m) => this.onPlan(m), 500),
      this.ros.subscribe('/web/velocity', STRING, (m) => this.onVelocity(m)),
      this.ros.subscribe('/odom', 'nav_msgs/msg/Odometry', (m) => this.onOdom(m), 200),
      this.ros.subscribe('/battery_state', 'sensor_msgs/msg/BatteryState', (m) => this.onBattery(m), 2000),
      this.ros.subscribe('/teleop_collision_state', COLLISION_STATE, (m) => this.onCollision('teleop', m)),
      this.ros.subscribe('/nav_collision_state', COLLISION_STATE, (m) => this.onCollision('nav', m)),
    );
    this.log('info', `calling the robot at ${this.ros.url}…`, 'system');
    await this.ros.connect();
  }

  dispose(): void {
    if (this.teleopActive) this.teleop(0, 0);
    for (const u of this.unsubs) u();
    this.ros.close();
  }

  getFloorPlan(): FloorPlan {
    return this.mapPlan ?? this.plan;
  }

  getBuilding(): Building {
    return { ...this.building, floors: [this.getFloorPlan()] };
  }

  /** UI coordinates <-> the robot's map: identity once we draw the robot's own map. */
  private frame(): Alignment {
    return this.robotMap ? IDENTITY : this.alignment;
  }

  toFloorPlan(p: Point2D): Point2D | null {
    if (!this.robotMap) return { x: p.x, y: p.y };
    return this.alignment.aligned ? mapToPlan(this.alignment, p) : null;
  }

  getSnapshot(): RobotSnapshot {
    return this.state;
  }

  subscribe(listener: (s: RobotSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onLog(listener: (e: LogEntry) => void): () => void {
    this.logListeners.add(listener);
    return () => this.logListeners.delete(listener);
  }

  onScan(listener: (s: LaserScan) => void): () => void {
    this.scanListeners.add(listener);
    return () => this.scanListeners.delete(listener);
  }

  onVoice(listener: (c: VoiceCommand) => void): () => void {
    this.voiceListeners.add(listener);
    return () => this.voiceListeners.delete(listener);
  }

  onVoiceOs(listener: (p: VoiceOsPresence) => void): () => void {
    this.presenceListeners.add(listener);
    return () => this.presenceListeners.delete(listener);
  }

  shareContext(context: ScreenContext): void {
    this.ros.publish('/web/context', STRING, { data: JSON.stringify(context) });
  }

  private set(patch: Partial<RobotSnapshot>) {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l(this.state);
  }

  private log(level: LogLevel, message: string, kind?: LogKind, at?: Point2D) {
    const entry: LogEntry = { id: ++this.logId, time: Date.now(), level, message, kind, at, floor: this.plan.floor };
    for (const l of this.logListeners) l(entry);
  }

  // --- incoming -----------------------------------------------------------

  private onAlignment(m: Json) {
    const a = parseAlignment(String(m.data));
    if (!a) return;
    this.alignment = a;
    if (!a.aligned) this.log('info', "the robot's map is used as the floor plan (no alignment loaded)", 'system');
    this.rebuildMap();
  }

  private onMap(m: Json) {
    const grid = gridFromRos(m);
    if (!grid) return;
    if (!this.robotMap) {
      const size = `${(grid.width * grid.resolution).toFixed(0)} × ${(grid.height * grid.resolution).toFixed(0)} m`;
      this.log('info', `showing the robot's own map (${size})`, 'system');
    }
    this.robotMap = grid;
    this.cost = inflate(grid, Math.round(this.robotRadius / grid.resolution));
    this.rebuildMap();
  }

  private onLandmarks(m: Json) {
    const v = parse<{ landmarks?: unknown }>(m);
    if (!v || !Array.isArray(v.landmarks)) return;
    this.landmarks = (v.landmarks as Json[])
      .filter((l) => typeof l.id === 'string' && typeof l.name === 'string' && Number.isFinite(l.x) && Number.isFinite(l.y))
      .map((l) => ({ id: String(l.id), name: String(l.name), x: num(l.x), y: num(l.y), theta: num(l.theta) }));
    this.rebuildMap();
  }

  /** What the UI draws once the robot has sent its own map: that map, its landmarks, and the rooms if aligned. */
  private rebuildMap() {
    if (!this.robotMap) return;
    const floor = this.plan.floor;
    const marks = this.landmarks.map((l) => ({ id: LANDMARK_PREFIX + l.id, name: l.name, position: { x: l.x, y: l.y }, floor }));
    const rooms = this.alignment.aligned
      ? this.plan.destinations.map((d) => ({ ...d, position: planToMap(this.alignment, d.position) }))
      : [];
    const home = this.landmarks.find((l) => /^(home|dock|base)$/i.test(l.name.trim()));
    const dock = home
      ? { x: home.x, y: home.y, theta: home.theta }
      : this.alignment.aligned
        ? poseToMap(this.alignment, this.plan.dock)
        : { x: 0, y: 0, theta: 0 }; // where mapping started
    this.mapPlan = { name: "the robot's map", floor, grid: this.robotMap, destinations: [...marks, ...rooms], dock };
    this.set({ mapVersion: ++this.mapVersion });
  }

  private onPose(m: Json) {
    const p = parse<{ x: number; y: number; theta: number }>(m);
    if (!p) return;
    this.poseAt = Date.now();
    this.mapPose = { x: p.x, y: p.y, theta: p.theta };
    const pose = poseToPlan(this.frame(), p);
    const patch: Partial<RobotSnapshot> = { pose };
    if (this.goalId && this.state.path.length > 1) patch.path = [{ x: pose.x, y: pose.y }, ...this.state.path.slice(1)];
    this.set(patch);
  }

  private onScanMsg(m: Json) {
    const s = parse<{ x: number; y: number; theta: number; angle_min: number; angle_increment: number; range_max: number; ranges: (number | null)[] }>(m);
    if (!s || !this.scanListeners.size) return;
    const scan: LaserScan = {
      pose: poseToPlan(this.frame(), s),
      height: 0.25,
      angleMin: s.angle_min,
      angleIncrement: s.angle_increment,
      rangeMax: s.range_max,
      ranges: Float32Array.from(s.ranges, (r) => (r == null ? Infinity : r / this.frame().scale)),
      stamp: Date.now(),
    };
    for (const l of this.scanListeners) l(scan);
  }

  private onVoiceMsg(m: Json) {
    const c = parseVoice(String(m.data));
    if (c) for (const l of this.voiceListeners) l(c);
  }

  private onMotors(m: Json) {
    const s = parse<MotorState>(m);
    if (!s) return;
    const before = this.state.motors;
    if (s.problem && s.problem !== before?.problem) this.log('warn', s.problem.toLowerCase(), 'stop', this.here());
    if (s.armed && !before?.armed) this.log('success', 'motors on', 'system');
    if (!s.armed && before?.armed) this.log('info', 'motors off', 'system');
    const patch: Partial<RobotSnapshot> = { motors: s };
    if (s.source === 'teleop' && !this.goalId) patch.status = 'driving';
    else if (this.state.status === 'driving' && s.source !== 'teleop') patch.status = 'idle';
    this.set(patch);
    this.refreshSafety();
  }

  private onPlan(m: Json) {
    if (!this.goalId) return;
    const poses = Array.isArray(m.poses) ? (m.poses as Json[]) : [];
    const path = poses.map((p) => mapToPlan(this.frame(), ((p.pose as Json)?.position ?? {}) as Point2D));
    if (path.length > 1) this.set({ path });
  }

  private onOdom(m: Json) {
    const twist = ((m.twist as Json)?.twist as Json) ?? {};
    const position = (((m.pose as Json)?.pose as Json)?.position ?? {}) as Json;
    const here = { x: num(position.x), y: num(position.y) };
    const step = this.lastOdom ? Math.hypot(here.x - this.lastOdom.x, here.y - this.lastOdom.y) : 0;
    this.lastOdom = here;
    // /web/velocity is the steadier speed; the raw /odom twist is only a fallback for robots without it
    const velocityFresh = this.state.velocity && Date.now() - this.state.velocity.at < VELOCITY_STALE_MS;
    this.set({
      ...(velocityFresh ? {} : { speed: Math.abs(num((twist.linear as Json)?.x)) }),
      odometer: this.state.odometer + (step < 1 ? step : 0),
      elapsed: this.goalId ? (Date.now() - this.goalStartedAt) / 1000 : this.state.elapsed,
    });
  }

  private onVelocity(m: Json) {
    const velocity = parseWebVelocity(parse<unknown>(m));
    if (!velocity) return;
    this.set({ velocity, speed: Math.abs(velocity.linear) });
  }

  private onCollision(source: 'teleop' | 'nav', m: Json) {
    this.collision[source] = describeCollision(num(m.action_type), String(m.polygon_name ?? ''));
    this.refreshSafety();
  }

  /**
   * Show the collision check only for a command source that is driving right
   * now: the monitor reports on changes, so an old state can outlive the drive.
   * A stop wins over a slowdown, and remote control over Nav2.
   */
  private refreshSafety() {
    const src = this.state.motors?.source;
    const live = [
      this.teleopActive || src === 'teleop' ? this.collision.teleop : null,
      this.goalId || src === 'nav' ? this.collision.nav : null,
    ].filter((c): c is SafetyState => c !== null);
    const next = live.find((c) => c.action === 'stop') ?? live[0] ?? null;
    const prev = this.state.safety;
    if (next?.action === prev?.action && next?.reason === prev?.reason) return;
    if (next?.action === 'stop') this.log('warn', next.reason, next.cause === 'lidar' ? 'blocked' : 'obstacle', this.here());
    this.set({ safety: next });
  }

  private onBattery(m: Json) {
    const pct = num(m.percentage, NaN);
    if (Number.isFinite(pct)) this.set({ battery: Math.max(0, Math.min(1, pct)) });
  }

  // --- commands -----------------------------------------------------------

  private here(): Point2D {
    return { x: this.state.pose.x, y: this.state.pose.y };
  }

  planPath(goal: Point2D): Point2D[] | null {
    return planOnGrid(this.getFloorPlan().grid, this.cost, this.state.pose, goal);
  }

  /** Why a goal or remote control would go nowhere right now, or null. */
  private blocker(): string | null {
    if (!this.state.connected) return 'not connected to the robot';
    if (!this.state.motors?.armed) return 'the motors are off, enable them first';
    if (Date.now() - this.poseAt > POSE_STALE_MS) return "the robot doesn't know where it is yet, set its position on the map";
    return null;
  }

  async sendGoal(goal: Goal): Promise<boolean> {
    const name = goal.label ?? `the spot at (${goal.position.x.toFixed(1)}, ${goal.position.y.toFixed(1)})`;
    const problem = this.blocker();
    if (problem) {
      this.log('error', `can't go to ${name}: ${problem}`, 'unreachable', goal.position);
      return false;
    }
    if (this.goalId) this.ros.cancelActionGoal(NAV_ACTION, this.goalId);
    // arrive facing the way it was heading, so it doesn't spin on the spot at the end
    const heading = Math.atan2(goal.position.y - this.state.pose.y, goal.position.x - this.state.pose.x);
    const target = poseToMap(this.frame(), { ...goal.position, theta: heading });
    const preview = this.planPath(goal.position) ?? [this.here(), goal.position];
    const id = this.ros.sendActionGoal(NAV_ACTION, NAV_TYPE, {
      pose: {
        header: { frame_id: 'map' },
        pose: { position: { x: target.x, y: target.y, z: 0 }, orientation: { x: 0, y: 0, z: Math.sin(target.theta / 2), w: Math.cos(target.theta / 2) } },
      },
      behavior_tree: '',
    }, {
      onFeedback: (f) => {
        if (id !== this.goalId) return;
        const eta = seconds(f.estimated_time_remaining);
        this.set({ distanceRemaining: num(f.distance_remaining, this.state.distanceRemaining), eta: eta > 0 ? eta : null, status: 'navigating' });
      },
      onResult: (status) => {
        if (id !== this.goalId) return;
        this.goalId = null;
        const end = { path: [] as Point2D[], eta: null, speed: 0, distanceRemaining: 0, safety: null };
        if (status === GOAL_STATUS.SUCCEEDED) {
          this.set({ ...end, status: 'arrived', eta: 0 });
          this.log('success', `dropped it off at ${name}! took ${((Date.now() - this.goalStartedAt) / 1000).toFixed(0)} s`, 'arrive', this.here());
        } else if (status === GOAL_STATUS.CANCELED) {
          this.set({ ...end, status: 'cancelled' });
        } else {
          this.set({ ...end, status: 'blocked' });
          this.log('error', `couldn't get to ${name}`, 'blocked', this.here());
        }
      },
    });
    if (!id) {
      this.log('error', `can't go to ${name}: not connected to the robot`, 'unreachable');
      return false;
    }
    this.goalId = id;
    this.goalStartedAt = Date.now();
    this.collision.nav = null; // a fresh goal starts with no stale stop
    this.set({ goal, status: 'navigating', path: preview, distanceRemaining: pathLength(preview), eta: null, elapsed: 0 });
    this.log('info', `off to ${name} (${pathLength(preview).toFixed(1)} m)`, 'depart', goal.position);
    return true;
  }

  cancel(): void {
    if (!this.goalId) return;
    this.ros.cancelActionGoal(NAV_ACTION, this.goalId);
    this.log('warn', 'ok ok, stopping', 'stop', this.here());
    this.goalId = null;
    this.set({ status: 'cancelled', path: [], eta: null, distanceRemaining: 0 });
    this.refreshSafety();
  }

  returnHome(): Promise<boolean> {
    const home = this.getFloorPlan().dock;
    return this.sendGoal({ position: { x: home.x, y: home.y }, label: 'home' });
  }

  teleop(linear: number, angular: number): void {
    const moving = linear !== 0 || angular !== 0;
    if (moving && this.goalId) {
      this.cancel();
      this.log('warn', 'taking over by remote control, delivery called off', 'stop', this.here());
    }
    if (moving && !this.teleopActive) {
      const problem = this.blocker();
      if (problem && !problem.startsWith("the robot doesn't know")) this.log('warn', `remote control: ${problem}`, 'stop');
    }
    this.teleopActive = moving;
    this.refreshSafety();
    this.ros.publish('/cmd_vel_teleop', TWIST, {
      linear: { x: linear, y: 0, z: 0 },
      angular: { x: 0, y: 0, z: angular },
    });
  }

  async enableMotors(): Promise<string | null> {
    try {
      const r = await this.ros.callService('/drive/arm', TRIGGER);
      return r.success ? null : String(r.message || 'the robot refused');
    } catch (e) {
      return (e as Error).message;
    }
  }

  disableMotors(): void {
    this.cancel();
    this.ros.callService('/drive/stop', TRIGGER).catch(() => {});
  }

  addLandmark(name: string): string | null {
    const label = name.trim().slice(0, 40);
    if (!/[a-z0-9]/i.test(label)) return 'give the spot a name first';
    if (!this.state.connected) return 'not connected to the robot';
    if (!this.mapPose || Date.now() - this.poseAt > POSE_STALE_MS) return "the robot doesn't know where it is on its map yet";
    const sent = this.ros.publish('/web/landmark_edit', STRING, {
      data: JSON.stringify({ op: 'add', name: label, x: this.mapPose.x, y: this.mapPose.y, theta: this.mapPose.theta }),
    });
    if (!sent) return 'not connected to the robot';
    this.log('success', `saved “${label}” on the map`, 'system', this.here());
    return null;
  }

  removeLandmark(id: string): void {
    const key = id.startsWith(LANDMARK_PREFIX) ? id.slice(LANDMARK_PREFIX.length) : id;
    this.ros.publish('/web/landmark_edit', STRING, { data: JSON.stringify({ op: 'remove', id: key }) });
  }

  setPose(pose: Pose2D): void {
    const p = poseToMap(this.frame(), pose);
    const covariance = new Array(36).fill(0);
    covariance[0] = covariance[7] = 0.25;
    covariance[35] = 0.07;
    this.ros.publish('/initialpose', 'geometry_msgs/msg/PoseWithCovarianceStamped', {
      header: { frame_id: 'map' },
      pose: {
        pose: { position: { x: p.x, y: p.y, z: 0 }, orientation: { x: 0, y: 0, z: Math.sin(p.theta / 2), w: Math.cos(p.theta / 2) } },
        covariance,
      },
    });
    this.log('info', `told the robot it's at (${pose.x.toFixed(1)}, ${pose.y.toFixed(1)})`, 'system', { x: pose.x, y: pose.y });
  }
}

export function createRosbridgeClient(url: string, building: Building, opts?: RosbridgeOptions): RobotClient {
  return new RosbridgeRobotClient(url, building, opts);
}
