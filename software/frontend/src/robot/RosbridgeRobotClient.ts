import { inflate, pathLength } from '../lib/grid';
import { planOnGrid } from '../lib/plan';
import type { RobotClient } from './RobotClient';
import { type Alignment, IDENTITY, mapToPlan, parseAlignment, poseToMap, poseToPlan } from './ros/alignment';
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

/**
 * The real robot, through rosbridge on the Pi (software/slam/hotelbot_slam/launch/robot.launch.py).
 *
 *   /web/pose        std_msgs/String (JSON)    robot pose on the map        -> snapshot.pose
 *   /web/scan        std_msgs/String (JSON)    lidar, placed on the map     -> onScan
 *   /web/alignment   std_msgs/String (JSON)    floor plan -> map transform
 *   /drive/state     std_msgs/String (JSON)    the drive ESP32's state      -> snapshot.motors
 *   /web/voice       std_msgs/String (JSON)    VoiceOS commands (software/voice) -> onVoice
 *   /web/voiceos     std_msgs/String (JSON)    software/voice is running in VoiceOS -> onVoiceOs
 *   /web/context     std_msgs/String (JSON)    we publish what's on screen, for "go there" <- shareContext
 *   /plan            nav_msgs/Path             Nav2's route                 -> snapshot.path
 *   /odom            nav_msgs/Odometry         speed and distance driven
 *   /battery_state   sensor_msgs/BatteryState  if anything publishes it     -> snapshot.battery
 *   /teleop_collision_state, /nav_collision_state   nav2_msgs/CollisionMonitorState
 *                    why the lidar collision check is slowing or stopping it -> snapshot.safety
 *   /navigate_to_pose  nav2_msgs/action/NavigateToPose   sendGoal / cancel
 *   /cmd_vel_teleop  geometry_msgs/Twist       remote control
 *   /drive/arm, /drive/stop  std_srvs/Trigger  enable / disable the motors
 *   /initialpose     geometry_msgs/PoseWithCovarianceStamped   "the robot is here"
 *
 * The UI works in floor-plan coordinates, so poses and goals go through the
 * alignment from align_maps. Route previews are planned locally on the floor
 * plan; the route Nav2 actually drives arrives on /plan.
 */

const NAV_ACTION = '/navigate_to_pose';
const NAV_TYPE = 'nav2_msgs/action/NavigateToPose';
const TWIST = 'geometry_msgs/msg/Twist';
const TRIGGER = 'std_srvs/srv/Trigger';
const STRING = 'std_msgs/msg/String';
const COLLISION_STATE = 'nav2_msgs/msg/CollisionMonitorState';
const POSE_STALE_MS = 1500;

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

export class RosbridgeRobotClient implements RobotClient {
  readonly label = 'Live robot';
  readonly isSimulated = false;
  private ros: Rosbridge;
  private plan: FloorPlan;
  private cost: OccupancyGrid;
  private alignment: Alignment = IDENTITY;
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
        this.set({ connected: up });
        if (up) this.log('success', `connected to the robot at ${this.ros.url}`, 'system');
        else this.log('error', 'lost the connection to the robot, retrying…', 'system');
      }),
      this.ros.subscribe('/web/alignment', STRING, (m) => this.onAlignment(m)),
      this.ros.subscribe('/web/pose', STRING, (m) => this.onPose(m)),
      this.ros.subscribe('/web/scan', STRING, (m) => this.onScanMsg(m)),
      this.ros.subscribe('/drive/state', STRING, (m) => this.onMotors(m)),
      this.ros.subscribe('/web/voice', STRING, (m) => this.onVoiceMsg(m)),
      this.ros.subscribe('/web/voiceos', STRING, (m) => {
        const p = parsePresence(String(m.data));
        if (p) for (const l of this.presenceListeners) l(p);
      }),
      this.ros.subscribe('/plan', 'nav_msgs/msg/Path', (m) => this.onPlan(m), 500),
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
    return this.plan;
  }

  getBuilding(): Building {
    return { ...this.building, floors: [this.plan] };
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
  }

  private onPose(m: Json) {
    const p = parse<{ x: number; y: number; theta: number }>(m);
    if (!p) return;
    this.poseAt = Date.now();
    const pose = poseToPlan(this.alignment, p);
    const patch: Partial<RobotSnapshot> = { pose };
    if (this.goalId && this.state.path.length > 1) patch.path = [{ x: pose.x, y: pose.y }, ...this.state.path.slice(1)];
    this.set(patch);
  }

  private onScanMsg(m: Json) {
    const s = parse<{ x: number; y: number; theta: number; angle_min: number; angle_increment: number; range_max: number; ranges: (number | null)[] }>(m);
    if (!s || !this.scanListeners.size) return;
    const scan: LaserScan = {
      pose: poseToPlan(this.alignment, s),
      height: 0.25,
      angleMin: s.angle_min,
      angleIncrement: s.angle_increment,
      rangeMax: s.range_max,
      ranges: Float32Array.from(s.ranges, (r) => (r == null ? Infinity : r / this.alignment.scale)),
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
    const path = poses.map((p) => mapToPlan(this.alignment, ((p.pose as Json)?.position ?? {}) as Point2D));
    if (path.length > 1) this.set({ path });
  }

  private onOdom(m: Json) {
    const twist = ((m.twist as Json)?.twist as Json) ?? {};
    const position = (((m.pose as Json)?.pose as Json)?.position ?? {}) as Json;
    const here = { x: num(position.x), y: num(position.y) };
    const step = this.lastOdom ? Math.hypot(here.x - this.lastOdom.x, here.y - this.lastOdom.y) : 0;
    this.lastOdom = here;
    this.set({
      speed: Math.abs(num((twist.linear as Json)?.x)),
      odometer: this.state.odometer + (step < 1 ? step : 0),
      elapsed: this.goalId ? (Date.now() - this.goalStartedAt) / 1000 : this.state.elapsed,
    });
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
    return planOnGrid(this.plan.grid, this.cost, this.state.pose, goal);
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
    const target = poseToMap(this.alignment, { ...goal.position, theta: heading });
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
    const home = this.plan.dock;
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

  setPose(pose: Pose2D): void {
    const p = poseToMap(this.alignment, pose);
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
