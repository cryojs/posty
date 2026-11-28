import { planOnGrid } from '../lib/plan';
import {
  type Cell,
  distance,
  inflate,
  isBlocked,
  pathLength,
  withBlockedCells,
  worldToCell,
  cellToWorld,
} from '../lib/grid';
import { castRay } from '../lib/raycast';
import type { RobotClient } from './RobotClient';
import { SAFETY_WORDS } from './ros/collision';
import type {
  Building,
  Elevator,
  FloorPlan,
  Goal,
  LaserScan,
  LogEntry,
  LogKind,
  LogLevel,
  Obstacle,
  OccupancyGrid,
  Point2D,
  Pose2D,
  RobotSnapshot,
  Velocity,
} from './types';
import { velocityFrom } from './velocity';

export interface SimOptions {
  /** cruise speed, m/s */
  maxSpeed?: number;
  /** rad/s */
  turnRate?: number;
  /** ms between ticks when running on a timer; 0 disables the timer (tests drive `step`) */
  tickMs?: number;
  /** fraction of battery used per meter */
  batteryPerMeter?: number;
  /** seconds spent inside the elevator between floors */
  rideSeconds?: number;
  /** robot radius in meters; walls are grown by this much before planning */
  robotRadius?: number;
  /** simulated 2D lidar */
  lidar?: { rays: number; rangeMax: number; height: number; hz: number; noise: number };
}

const ARRIVE_TOLERANCE = 0.08;
/** remote control stops when the page stops sending, like the real robot's bridge */
const TELEOP_TIMEOUT_MS = 500;
const TELEOP_MAX_SPEED = 0.35;
const TELEOP_MAX_TURN = 1.2;

function angleDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
}

/**
 * Fake robot: follows A* paths on the floor-plan grid with a simple
 * turn-then-drive controller, reports Nav2-like status, and replans when
 * obstacles land on its route.
 *
 * Cross-floor deliveries run as a trip:
 *   to_elevator -> waiting (a human calls the elevator and confirms) -> riding -> to_destination
 * Each floor has its own map, so the robot swaps maps when it rides and
 * re-localizes at the elevator door on the new floor.
 */
export class SimRobotClient implements RobotClient {
  readonly label = 'Simulation';
  readonly isSimulated = true;

  private building: Building;
  private plans = new Map<number, FloorPlan>();
  private homeFloor: number;
  private opts: Required<SimOptions>;
  private state: RobotSnapshot;
  private listeners = new Set<(s: RobotSnapshot) => void>();
  private logListeners = new Set<(e: LogEntry) => void>();
  private logId = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastTick = 0;
  private obstacleSeq = 0;
  private rideLeft = 0;
  private timeScale = 1;
  /** latest remote-control command; it lapses TELEOP_TIMEOUT_MS after the last call */
  private teleopCmd = { v: 0, w: 0, at: -Infinity };
  private scanListeners = new Set<(s: LaserScan) => void>();
  private scanDue = 0;
  /** sim seconds, and the pose at the last snapshot, for snapshot.velocity */
  private simTime = 0;
  private motion: { at: number; pose: Pose2D; floor: number } | null = null;
  /** per-floor caches, dropped whenever obstacles change */
  private rawCache = new Map<number, OccupancyGrid>();
  private costCache = new Map<number, OccupancyGrid>();

  constructor(building: Building, opts: SimOptions = {}) {
    if (building.floors.length === 0) throw new Error('a building needs at least one floor');
    this.building = building;
    for (const f of building.floors) this.plans.set(f.floor, f);
    const home = building.floors[0];
    this.homeFloor = home.floor;
    this.opts = {
      maxSpeed: opts.maxSpeed ?? 0.6,
      turnRate: opts.turnRate ?? 2.2,
      tickMs: opts.tickMs ?? 50,
      batteryPerMeter: opts.batteryPerMeter ?? 0.002,
      rideSeconds: opts.rideSeconds ?? 4,
      robotRadius: opts.robotRadius ?? 0,
      lidar: opts.lidar ?? { rays: 720, rangeMax: 12, height: 0.25, hz: 10, noise: 0.01 },
    };
    this.state = {
      connected: false,
      floor: home.floor,
      trip: null,
      pose: { ...home.dock },
      status: 'idle',
      goal: null,
      path: [],
      speed: 0,
      distanceRemaining: 0,
      eta: null,
      elapsed: 0,
      battery: 0.92,
      odometer: 0,
      obstacles: [],
      motors: null,
      safety: null,
    };
  }

  async connect(): Promise<void> {
    this.state = { ...this.state, connected: true };
    this.log('info', 'awake and connected (this is the simulator)', 'system');
    if (this.opts.tickMs > 0) {
      this.lastTick = performance.now();
      this.timer = setInterval(() => {
        const now = performance.now();
        const wall = Math.min((now - this.lastTick) / 1000, 0.25);
        // clamp so a backgrounded tab doesn't teleport the robot; sub-step when sped up
        let dt = wall * this.timeScale;
        while (dt > 1e-6) {
          const h = Math.min(dt, 0.05);
          this.step(h);
          dt -= h;
        }
        this.lastTick = now;
        this.scanDue -= wall;
        if (this.scanDue <= 0 && this.scanListeners.size > 0) {
          this.scanDue = 1 / this.opts.lidar.hz;
          this.emitScan();
        }
      }, this.opts.tickMs);
    }
    this.emit();
    this.emitScan();
  }

  dispose(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.listeners.clear();
    this.logListeners.clear();
    this.scanListeners.clear();
  }

  setTimeScale(scale: number): void {
    this.timeScale = Math.max(0.1, Math.min(scale, 50));
  }

  onScan(listener: (s: LaserScan) => void): () => void {
    this.scanListeners.add(listener);
    return () => this.scanListeners.delete(listener);
  }

  /** One 360° sweep from the robot's current pose against walls + boxes. */
  scan(): LaserScan {
    const { rays, rangeMax, height, noise } = this.opts.lidar;
    const grid = this.rawGrid(this.state.floor);
    const pose = { ...this.state.pose };
    const inc = (2 * Math.PI) / rays;
    const ranges = new Float32Array(rays);
    for (let i = 0; i < rays; i++) {
      const d = castRay(grid, pose.x, pose.y, pose.theta + i * inc, rangeMax);
      ranges[i] = Number.isFinite(d) ? d + (Math.random() - 0.5) * 2 * noise : Infinity;
    }
    return { pose, height, angleMin: 0, angleIncrement: inc, rangeMax, ranges, stamp: Date.now() };
  }

  private emitScan() {
    if (this.scanListeners.size === 0 || this.state.status === 'riding') return;
    const s = this.scan();
    for (const l of this.scanListeners) l(s);
  }

  /** Map of the floor the robot is on. */
  private get plan(): FloorPlan {
    return this.plans.get(this.state.floor)!;
  }

  getFloorPlan(): FloorPlan {
    return this.plan;
  }

  getBuilding(): Building {
    return this.building;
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

  /** Static map of a floor plus the dynamic obstacles on it (what the lidar sees). */
  private rawGrid(floor: number): OccupancyGrid {
    let g = this.rawCache.get(floor);
    if (!g) {
      const grid = this.plans.get(floor)!.grid;
      const cells: Cell[] = [];
      for (const o of this.state.obstacles) if (o.floor === floor) cells.push(...this.obstacleCells(grid, o));
      g = cells.length ? withBlockedCells(grid, cells) : grid;
      this.rawCache.set(floor, g);
    }
    return g;
  }

  /** rawGrid with walls grown by the robot radius: what the planner uses. */
  private costGrid(floor: number): OccupancyGrid {
    let g = this.costCache.get(floor);
    if (!g) {
      const raw = this.rawGrid(floor);
      g = inflate(raw, Math.round(this.opts.robotRadius / raw.resolution));
      this.costCache.set(floor, g);
    }
    return g;
  }

  private obstaclesChanged() {
    this.rawCache.clear();
    this.costCache.clear();
  }

  private obstacleCells(g: OccupancyGrid, o: Obstacle): Cell[] {
    const half = o.size / 2;
    const a = worldToCell(g, { x: o.center.x - half + 1e-6, y: o.center.y - half + 1e-6 });
    const b = worldToCell(g, { x: o.center.x + half - 1e-6, y: o.center.y + half - 1e-6 });
    const out: Cell[] = [];
    for (let cy = a.cy; cy <= b.cy; cy++) for (let cx = a.cx; cx <= b.cx; cx++) out.push({ cx, cy });
    return out;
  }

  private planOn(floor: number, from: Point2D, to: Point2D): Point2D[] | null {
    return planOnGrid(this.rawGrid(floor), this.costGrid(floor), from, to);
  }

  private findElevator(from: number, to: number): Elevator | undefined {
    return this.building.elevators.find((e) => e.doors[from] && e.doors[to]);
  }

  planPath(goal: Point2D, floor?: number): Point2D[] | null {
    const here = this.state.floor;
    const target = floor ?? here;
    if (!this.plans.has(target)) return null;
    if (target === here) return this.planOn(here, this.state.pose, goal);
    const elevator = this.findElevator(here, target);
    if (!elevator) return null;
    if (!this.planOn(target, elevator.doors[target], goal)) return null;
    return this.planOn(here, this.state.pose, elevator.doors[here]);
  }

  async sendGoal(goal: Goal): Promise<boolean> {
    const here = this.state.floor;
    const floor = goal.floor ?? here;
    const place = goal.label ?? `the spot at (${goal.position.x.toFixed(1)}, ${goal.position.y.toFixed(1)})`;
    const name = floor === here ? place : `${place} on floor ${floor}`;

    if (this.state.status === 'riding') {
      this.log('warn', 'hold on, still in the elevator', 'elevator');
      return false;
    }
    if (!this.plans.has(floor)) {
      this.log('error', `there is no floor ${floor}`, 'unreachable');
      return false;
    }
    if ((this.state.battery ?? 1) <= 0.02) {
      this.log('error', 'too tired to go, battery is almost empty', 'battery', this.here());
      return false;
    }

    let path: Point2D[] | null;
    let trip: RobotSnapshot['trip'] = null;
    if (floor === here) {
      path = this.planOn(here, this.state.pose, goal.position);
    } else {
      const elevator = this.findElevator(here, floor);
      if (!elevator) {
        this.log('error', `no elevator goes from floor ${here} to floor ${floor}`, 'unreachable');
        return false;
      }
      const door = elevator.doors[here];
      // check the whole trip is possible before committing to it
      const fromDoor = this.planOn(floor, elevator.doors[floor], goal.position);
      path = fromDoor ? this.planOn(here, this.state.pose, door) : null;
      trip = {
        elevatorId: elevator.id,
        elevatorName: elevator.name,
        fromFloor: here,
        toFloor: floor,
        stage: 'to_elevator',
        door,
      };
    }
    if (!path) {
      this.log('error', `can't find a way to ${name}`, 'unreachable', goal.position, floor);
      return false;
    }

    this.state = {
      ...this.state,
      goal: { ...goal, floor },
      trip,
      path,
      status: 'navigating',
      elapsed: 0,
      distanceRemaining: pathLength(path),
    };
    this.state.eta = this.estimateEta();
    if (trip) {
      this.log('info', `off to ${name}, heading to ${trip.elevatorName} first (${this.state.distanceRemaining.toFixed(1)} m)`, 'depart', goal.position, floor);
    } else {
      this.log('info', `off to ${name} (${this.state.distanceRemaining.toFixed(1)} m)`, 'depart', goal.position, floor);
    }
    this.emit();
    return true;
  }

  teleop(linear: number, angular: number): void {
    const moving = linear !== 0 || angular !== 0;
    const { status } = this.state;
    if (moving && (status === 'navigating' || status === 'blocked' || status === 'awaiting_elevator')) {
      this.state = { ...this.state, status: 'idle', goal: null, trip: null, path: [], eta: null, distanceRemaining: 0 };
      this.log('warn', 'taking over by remote control, delivery called off', 'stop', this.here());
    }
    if (status === 'riding') return;
    this.teleopCmd = {
      v: Math.max(-TELEOP_MAX_SPEED, Math.min(TELEOP_MAX_SPEED, linear)),
      w: Math.max(-TELEOP_MAX_TURN, Math.min(TELEOP_MAX_TURN, angular)),
      at: performance.now(),
    };
  }

  /** One remote-control step: turn, then roll forward unless that would hit a wall or a box. */
  private teleopStep(dt: number): boolean {
    const fresh = performance.now() - this.teleopCmd.at < TELEOP_TIMEOUT_MS;
    const { v, w } = fresh ? this.teleopCmd : { v: 0, w: 0 };
    const s = this.state;
    if (!fresh && s.status !== 'driving') return false;
    if (!fresh || (v === 0 && w === 0)) {
      if (s.status === 'driving' || s.speed !== 0 || s.safety) {
        this.state = { ...s, status: s.status === 'driving' ? 'idle' : s.status, speed: 0, safety: null };
        this.emit();
      }
      return s.status === 'driving';
    }
    const theta = s.pose.theta + w * dt;
    const next = { x: s.pose.x + Math.cos(theta) * v * dt, y: s.pose.y + Math.sin(theta) * v * dt };
    const grid = this.costGrid(s.floor);
    const blocked = isBlocked(grid, worldToCell(grid, next));
    const travel = blocked ? 0 : Math.abs(v * dt);
    // like the real robot's collision check: say why it won't roll on
    const safety = blocked ? (s.safety ?? { action: 'stop' as const, reason: SAFETY_WORDS.tooClose, cause: 'obstacle' as const }) : null;
    if (safety && !s.safety) this.log('warn', safety.reason, 'obstacle', this.here());
    this.state = {
      ...s,
      status: 'driving',
      goal: null,
      pose: blocked ? { ...s.pose, theta } : { ...next, theta },
      speed: blocked ? 0 : Math.abs(v),
      safety,
      battery: Math.max(0, (s.battery ?? 1) - travel * this.opts.batteryPerMeter),
      odometer: s.odometer + travel,
    };
    this.emit();
    return true;
  }

  cancel(): void {
    const { status } = this.state;
    if (status !== 'navigating' && status !== 'blocked' && status !== 'awaiting_elevator') return;
    this.state = { ...this.state, status: 'cancelled', trip: null, path: [], eta: null, speed: 0, distanceRemaining: 0 };
    this.log('warn', 'ok ok, stopping', 'stop', this.here());
    this.emit();
  }

  returnHome(): Promise<boolean> {
    const home = this.plans.get(this.homeFloor)!.dock;
    return this.sendGoal({ position: { x: home.x, y: home.y }, floor: this.homeFloor, label: 'home' });
  }

  /** A human pressed the button and the elevator is here with its doors open. */
  confirmElevator(): void {
    const { status, trip } = this.state;
    if (status !== 'awaiting_elevator' || !trip) return;
    this.rideLeft = this.opts.rideSeconds;
    this.state = { ...this.state, status: 'riding', trip: { ...trip, stage: 'riding' } };
    this.log('info', `in the elevator, going to floor ${trip.toFloor}`, 'elevator');
    this.emit();
  }

  addObstacle(p: Point2D): void {
    if (this.state.status === 'riding') return;
    const g = this.plan.grid;
    const cell = worldToCell(g, p);
    if (isBlocked(g, cell)) return;
    // a box snapped to the grid: 2×2 cells, or about 0.6 m on fine maps
    const c = cellToWorld(g, cell);
    const n = Math.max(2, Math.round(0.6 / g.resolution));
    const off = n % 2 === 0 ? g.resolution / 2 : 0;
    const obstacle: Obstacle = {
      id: `obs-${++this.obstacleSeq}`,
      floor: this.state.floor,
      center: { x: c.x + off, y: c.y + off },
      size: g.resolution * n,
    };
    // don't drop it on top of the robot
    if (distance(obstacle.center, this.state.pose) < obstacle.size) {
      this.log('warn', 'too close to the robot for a box', 'obstacle');
      return;
    }
    this.state = { ...this.state, obstacles: [...this.state.obstacles, obstacle] };
    this.obstaclesChanged();
    this.log('warn', 'whoa, something is in the way', 'obstacle', obstacle.center);
    if (this.state.status === 'navigating' && this.pathHitsObstacle(obstacle)) this.replan();
    this.emit();
  }

  clearObstacles(): void {
    this.state = { ...this.state, obstacles: [] };
    this.obstaclesChanged();
    this.log('info', 'all tidied up', 'tidy');
    if (this.state.status === 'blocked') this.replan();
    this.emit();
  }

  private pathHitsObstacle(o: Obstacle): boolean {
    const g = this.plan.grid;
    const blocked = new Set(this.obstacleCells(g, o).map((c) => `${c.cx},${c.cy}`));
    const path = this.state.path;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1];
      const b = path[i];
      const steps = Math.ceil((distance(a, b) / g.resolution) * 4);
      for (let s = 0; s <= steps; s++) {
        const t = steps === 0 ? 0 : s / steps;
        const c = worldToCell(g, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
        if (blocked.has(`${c.cx},${c.cy}`)) return true;
      }
    }
    return false;
  }

  /** Where the current leg of the journey ends: the elevator door, or the real goal. */
  private legTarget(): Point2D | null {
    const { goal, trip } = this.state;
    if (!goal) return null;
    return trip?.stage === 'to_elevator' ? trip.door : goal.position;
  }

  private replan(): void {
    const target = this.legTarget();
    if (!target) return;
    const path = this.planOn(this.state.floor, this.state.pose, target);
    if (!path) {
      this.state = { ...this.state, status: 'blocked', path: [], speed: 0, eta: null };
      this.log('error', 'completely blocked, waiting for a way through', 'blocked', this.here());
      return;
    }
    this.state = { ...this.state, status: 'navigating', path, distanceRemaining: pathLength(path) };
    this.state.eta = this.estimateEta();
    this.log('info', `found a way around (${this.state.distanceRemaining.toFixed(1)} m)`, 'reroute', this.here());
  }

  private estimateEta(): number {
    // straight-line cruise plus a little for each corner
    const turns = Math.max(0, this.state.path.length - 2);
    return this.state.distanceRemaining / this.opts.maxSpeed + turns * 0.6;
  }

  /** The elevator doors open on the destination floor: swap maps and re-localize at the door. */
  private finishRide(): void {
    const { trip, goal, pose } = this.state;
    if (!trip || !goal) return;
    const elevator = this.building.elevators.find((e) => e.id === trip.elevatorId)!;
    const door = elevator.doors[trip.toFloor];
    this.state = {
      ...this.state,
      floor: trip.toFloor,
      pose: { x: door.x, y: door.y, theta: pose.theta },
      trip: { ...trip, stage: 'to_destination', door },
      status: 'navigating',
    };
    this.log('info', `doors open on floor ${trip.toFloor}, loaded its map`, 'elevator', this.here());
    const path = this.planOn(trip.toFloor, door, goal.position);
    if (!path) {
      this.state = { ...this.state, status: 'blocked', path: [], speed: 0, eta: null };
      this.log('error', 'completely blocked, waiting for a way through', 'blocked', this.here());
      return;
    }
    this.state = { ...this.state, path, distanceRemaining: pathLength(path) };
    this.state.eta = this.estimateEta();
  }

  /** Advance the simulation by dt seconds. Public so tests can drive it deterministically. */
  step(dt: number): void {
    this.simTime += dt;
    const s = this.state;

    if (s.status === 'riding') {
      this.rideLeft -= dt;
      this.state = { ...s, elapsed: s.elapsed + dt, speed: 0 };
      if (this.rideLeft <= 0) this.finishRide();
      this.emit();
      return;
    }

    if (this.teleopStep(dt)) return;

    if (s.status !== 'navigating' || s.path.length < 2) {
      if (s.speed !== 0) {
        this.state = { ...s, speed: 0 };
        this.emit();
      }
      return;
    }

    let { x, y, theta } = s.pose;
    const path = s.path.slice();
    const target = path[1];
    const heading = Math.atan2(target.y - y, target.x - x);
    const err = angleDiff(heading, theta);

    // turn toward the waypoint; only drive once roughly aligned
    const maxTurn = this.opts.turnRate * dt;
    theta += Math.max(-maxTurn, Math.min(maxTurn, err));
    const align = Math.max(0, Math.cos(err));
    let speed = Math.abs(err) > 0.6 ? 0 : this.opts.maxSpeed * align;

    // ease in on the final approach
    const remaining = pathLength([{ x, y }, ...path.slice(1)]);
    speed = Math.min(speed, 0.15 + remaining * 0.8);

    let travel = speed * dt;
    const distToWp = Math.hypot(target.x - x, target.y - y);
    if (travel >= distToWp) {
      x = target.x;
      y = target.y;
      travel = distToWp;
      path.splice(1, 1);
    } else {
      x += Math.cos(heading) * travel;
      y += Math.sin(heading) * travel;
    }
    path[0] = { x, y };

    const distanceRemaining = pathLength(path);
    const battery = Math.max(0, (s.battery ?? 1) - travel * this.opts.batteryPerMeter);
    this.state = {
      ...s,
      pose: { x, y, theta },
      path,
      speed,
      distanceRemaining,
      battery,
      odometer: s.odometer + travel,
      elapsed: s.elapsed + dt,
    };
    this.state.eta = this.estimateEta();

    if (path.length < 2 || distanceRemaining < ARRIVE_TOLERANCE) {
      const trip = this.state.trip;
      if (trip?.stage === 'to_elevator') {
        // reached the elevator, now wait for a human to call it
        this.state = {
          ...this.state,
          status: 'awaiting_elevator',
          trip: { ...trip, stage: 'waiting' },
          path: [],
          speed: 0,
          eta: null,
          distanceRemaining: 0,
        };
        this.log(
          'warn',
          `at ${trip.elevatorName}. please call it, hold the door and tap "elevator is here" (going to floor ${trip.toFloor})`,
          'elevator',
          this.here(),
        );
      } else {
        const name = s.goal?.label ?? 'the spot';
        this.state = { ...this.state, status: 'arrived', trip: null, path: [], speed: 0, eta: 0, distanceRemaining: 0 };
        this.log('success', `dropped it off at ${name}! took ${this.state.elapsed.toFixed(0)} s`, 'arrive', this.here());
      }
    }
    this.emit();
  }

  private here(): Point2D {
    return { x: this.state.pose.x, y: this.state.pose.y };
  }

  private log(level: LogLevel, message: string, kind?: LogKind, at?: Point2D, floor = this.state.floor) {
    const entry: LogEntry = { id: ++this.logId, time: Date.now(), level, message, kind, at, floor };
    for (const l of this.logListeners) l(entry);
  }

  private emit() {
    this.state = { ...this.state, velocity: this.measureVelocity() };
    for (const l of this.listeners) l(this.state);
  }

  /** Like the real robot's odometry: how far the pose moved and turned since the last snapshot, per sim second. */
  private measureVelocity(): Velocity {
    const { pose, floor } = this.state;
    const last = this.motion;
    const span = last ? this.simTime - last.at : 0;
    if (last && span <= 1e-9) return this.state.velocity ?? velocityFrom(0, 0);
    this.motion = { at: this.simTime, pose: { ...pose }, floor };
    if (!last || last.floor !== floor) return velocityFrom(0, 0);
    const dx = pose.x - last.pose.x;
    const dy = pose.y - last.pose.y;
    if (Math.hypot(dx, dy) > 1) return velocityFrom(0, 0); // moved by hand (setPose), not driven
    const forward = dx * Math.cos(last.pose.theta) + dy * Math.sin(last.pose.theta);
    return velocityFrom(forward / span, angleDiff(pose.theta, last.pose.theta) / span);
  }
}
