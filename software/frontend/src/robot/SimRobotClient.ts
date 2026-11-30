import { planOnGrid } from '../lib/plan';
import {
  type Cell,
  distance,
  inflate,
  isBlocked,
  OCCUPIED,
  pathLength,
  withBlockedCells,
  worldToCell,
  cellToWorld,
} from '../lib/grid';
import { castRay, walkRay } from '../lib/raycast';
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
  SafetyState,
  Velocity,
} from './types';
import { velocityFrom } from './velocity';
import {
  type Furniture,
  type PersonPose,
  type SimWorld,
  type Walker,
  type WorldView,
  furnitureCells,
  legs,
  LEG_RADIUS,
  PERSON_RADIUS,
  rayCircle,
  solid,
} from './world';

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
  /** furniture and people the map leaves out (see world.ts) */
  world?: SimWorld;
}

/** someone walking or standing about, as the sim tracks them */
interface Person extends PersonPose {
  walker: Walker;
  /** index of the route point they're heading for */
  next: number;
  /** seconds spent waiting for the robot to get out of the way */
  waited: number;
  /** sideways step (m) to get round the robot, for the rest of this leg */
  aside: number;
  /** where they stand when there's nothing to make way for (people who don't walk a route) */
  home: Point2D;
  /** the spot they've stepped to, out of Posty's way, and since when (sim s) */
  yieldTo: Point2D | null;
  yieldSince: number;
}

/** People step out of the way when they're this close (m, centre to centre) to where Posty is about to drive… */
const MAKE_WAY = 0.75;
/** …within this far along its route (m) */
const MAKE_WAY_AHEAD = 4;
/** how fast they step aside (m/s), and the least time they stay aside (s) */
const MAKE_WAY_SPEED = 1.1;
const MAKE_WAY_HOLD = 1.5;
/** a person blocking the route gets this long (s) to step aside before Posty goes the long way round */
const PERSON_GRACE = 3;
/** a detour shorter than this extra (m) is taken straight away, even for a person */
const SMALL_DETOUR = 1.5;
/** after changing route, keep it at least this long (s) unless the block is right in front */
const KEEP_ROUTE = 1.5;
/** switch back to a shorter route only if it saves this much (m, or 15%), at most this often (s) */
const BETTER_BY = 1.5;
const BETTER_GAP = 4;

/** The obstacle layer (like Nav2's): lidar hits off the map are marked, rays clear what they pass through. */
const SENSE_RANGE = 7;
const SENSE_RAYS = 360;
const SENSE_EVERY = 0.1;
/** marks the lidar hasn't seen again for this long are forgotten (s) */
const SENSE_MEMORY = 8;
/** extra room (m) kept around anything the lidar sees, on top of the robot's radius */
const SENSE_MARGIN = 0.12;
/** how often the route is checked against the layer (s), and how far ahead (m) */
const CHECK_EVERY = 0.2;
const CHECK_AHEAD = 10;
/** after a detour, look for a shorter way this often (s) */
const BETTER_EVERY = 1.5;
/** the robot stops this far (m) from someone in front of it, edge to edge */
const PERSON_STOP_GAP = 0.3;
const PERSON_SLOW_AT = 1.5;
const PERSON_SLOW_SPEED = 0.18;
/** right up close to someone it creeps instead of stopping (m/s) */
const PERSON_CREEP_SPEED = 0.06;
/** The robot only bumps something when its body actually touches it: its radius less a little give,
 * so it can squeeze through doorways. Closer than SQUEEZE_SLOW to anything it crawls. */
const BODY_GIVE = 0.05;
const SQUEEZE_SLOW = 0.12;
const SQUEEZE_SPEED = 0.12;
const SQUEEZING = 'squeezing through';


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
  /** what's really there (walls, boxes and all the furniture): what the lidar sees and the wheels bump into */
  private senseCache = new Map<number, OccupancyGrid>();
  private world: SimWorld = { furniture: [], people: [], seating: [] };
  private people: Person[] = [];
  /** the obstacle layer: cell index → sim time it was last seen, on `markFloor` */
  private marks = new Map<number, number>();
  /** people's whole bodies, marked when they've held the robot up: cell → sim time it lapses (rays don't clear these) */
  private bodies = new Map<number, number>();
  private markFloor = -1;
  private markVersion = 0;
  private live: { floor: number; version: number; cost: OccupancyGrid } | null = null;
  private senseDue = 0;
  private checkDue = 0;
  private betterDue = 0;
  /** the route bends round something it saw: keep looking for a shorter way */
  private detoured = false;
  /** when it last changed route, and since when a person has been blocking it (sim s) */
  private lastSwitch = -Infinity;
  private personBlockSince: number | null = null;
  /** the route ahead is blocked with no way round: wait short of this point */
  private holdAt: Point2D | null = null;
  /** seconds the collision check has been holding the robot for someone */
  private personHeld = 0;
  /** when each message was last logged, so a busy hallway doesn't flood the logbook */
  private said = new Map<string, number>();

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
      world: opts.world ?? { furniture: [], people: [], seating: [] },
    };
    this.world = this.opts.world;
    this.people = this.world.people.map((walker, id) => {
      const at = walker.route[0];
      const to = walker.route[1] ?? at;
      return {
        id,
        walker,
        floor: walker.floor,
        x: at.x,
        y: at.y,
        heading: walker.route.length > 1 ? Math.atan2(to.y - at.y, to.x - at.x) : (walker.facing ?? 0),
        // stagger everyone's stride so they don't march in step
        phase: id * 1.7,
        moving: false,
        sitting: !!walker.sitting,
        shirt: walker.shirt ?? '#2f5aa8',
        activity: walker.activity,
        next: Math.min(1, walker.route.length - 1),
        waited: 0,
        aside: 0,
        home: { ...at },
        yieldTo: null,
        yieldSince: 0,
      };
    });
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
    const grid = this.senseGrid(this.state.floor);
    const pose = { ...this.state.pose };
    const inc = (2 * Math.PI) / rays;
    const ranges = new Float32Array(rays);
    // at shin height a person is two legs
    const shins = this.people
      .filter((p) => p.floor === this.state.floor && !p.sitting && Math.hypot(p.x - pose.x, p.y - pose.y) < rangeMax + 1)
      .flatMap((p) => legs(p));
    for (let i = 0; i < rays; i++) {
      const a = pose.theta + i * inc;
      let d = castRay(grid, pose.x, pose.y, a, rangeMax);
      if (shins.length) {
        const dx = Math.cos(a);
        const dy = Math.sin(a);
        for (const leg of shins) d = Math.min(d, rayCircle(pose.x, pose.y, dx, dy, leg, LEG_RADIUS));
        if (d > rangeMax) d = Infinity;
      }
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

  /** The furniture and people the map leaves out, for the robot's camera. */
  getWorld(): WorldView | null {
    if (!this.world.furniture.length && !this.world.people.length && !this.world.seating.length) return null;
    return {
      furniture: this.world.furniture,
      seating: this.world.seating,
      people: () => this.people,
    };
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

  /** The map it was given: the floor's grid plus the boxes. */
  private mapGrid(floor: number): OccupancyGrid {
    let g = this.rawCache.get(floor);
    if (!g) {
      g = this.gridWith(floor, () => false);
      this.rawCache.set(floor, g);
    }
    return g;
  }

  /** mapGrid with walls grown by the robot radius. */
  private mapCost(floor: number): OccupancyGrid {
    let g = this.costCache.get(floor);
    if (!g) {
      const raw = this.mapGrid(floor);
      g = inflate(raw, Math.round(this.opts.robotRadius / raw.resolution));
      this.costCache.set(floor, g);
    }
    return g;
  }

  /** What it plans on: the map with walls grown by the robot radius, plus everything its lidar sees off the map, grown by a little more. */
  private costGrid(floor: number): OccupancyGrid {
    if (floor !== this.markFloor || this.marks.size + this.bodies.size === 0) return this.mapCost(floor);
    if (this.live && this.live.floor === floor && this.live.version === this.markVersion) return this.live.cost;
    const map = this.mapGrid(floor);
    const base = this.mapCost(floor);
    const cost = Int8Array.from(base.data);
    const w = map.width;
    const h = map.height;
    const r = Math.ceil((this.opts.robotRadius + SENSE_MARGIN) / map.resolution);
    for (const idx of [...this.marks.keys(), ...this.bodies.keys()]) {
      const cx = idx % w;
      const cy = (idx - cx) / w;
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) {
          if (dx * dx + dy * dy > r * r) continue;
          const x = cx + dx;
          const y = cy + dy;
          if (x >= 0 && y >= 0 && x < w && y < h) cost[y * w + x] = OCCUPIED;
        }
    }
    this.live = { floor, version: this.markVersion, cost: { ...base, data: cost } };
    return this.live.cost;
  }

  /** Static map plus the boxes and every piece of furniture: what's really there. */
  private senseGrid(floor: number): OccupancyGrid {
    let g = this.senseCache.get(floor);
    if (!g) {
      g = this.gridWith(floor, () => true);
      this.senseCache.set(floor, g);
    }
    return g;
  }

  private gridWith(floor: number, include: (f: Furniture) => boolean): OccupancyGrid {
    const grid = this.plans.get(floor)!.grid;
    const cells: Cell[] = [];
    for (const o of this.state.obstacles) if (o.floor === floor) cells.push(...this.obstacleCells(grid, o));
    for (const f of this.world.furniture) if (f.floor === floor && solid(f) && include(f)) cells.push(...furnitureCells(grid, f));
    return cells.length ? withBlockedCells(grid, cells) : grid;
  }

  private obstaclesChanged() {
    this.rawCache.clear();
    this.costCache.clear();
    this.senseCache.clear();
    this.live = null;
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
    // the goal only counts as unreachable if it's in a wall or a box: someone standing on it will move
    return planOnGrid(this.mapGrid(floor), this.costGrid(floor), from, to);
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
    // tight spots: crawl, and only refuse to move where its body would actually touch something
    const room = this.clearance(s.pose, s.floor);
    const vv = room < SQUEEZE_SLOW ? Math.sign(v) * Math.min(Math.abs(v), SQUEEZE_SPEED) : v;
    const next = { x: s.pose.x + Math.cos(theta) * vv * dt, y: s.pose.y + Math.sin(theta) * vv * dt };
    const after = this.clearance(next, s.floor);
    // a move that opens up more room is always allowed, so it can never get wedged
    const blocked = vv !== 0 && after < 0 && after <= room;
    const travel = blocked ? 0 : Math.abs(vv * dt);
    const safety = room < SQUEEZE_SLOW || blocked ? { action: 'slow' as const, reason: SQUEEZING, cause: 'obstacle' as const } : null;
    this.state = {
      ...s,
      status: 'driving',
      goal: null,
      pose: blocked ? { ...s.pose, theta } : { ...next, theta },
      speed: blocked ? 0 : Math.abs(vv),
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
    this.movePeople(dt);
    this.senseDue -= dt;
    if (this.senseDue <= 0 && this.state.status !== 'riding') {
      this.senseDue = SENSE_EVERY;
      this.sense();
    }
    if (this.state.status === 'navigating') {
      this.checkDue -= dt;
      if (this.checkDue <= 0) {
        this.checkDue = CHECK_EVERY;
        this.checkRoute();
      }
    } else {
      this.detoured = false;
      this.holdAt = null;
    }
    const s = this.state;

    if (s.status === 'riding') {
      this.rideLeft -= dt;
      this.state = { ...s, elapsed: s.elapsed + dt, speed: 0 };
      if (this.rideLeft <= 0) this.finishRide();
      this.emit();
      return;
    }

    if (this.teleopStep(dt)) return;

    if (s.status === 'navigating' && s.path.length < 2 && !s.trip) {
      // asked to go where it already is
      const name = s.goal?.label ?? 'the spot';
      this.state = { ...s, status: 'arrived', path: [], speed: 0, eta: 0, distanceRemaining: 0, safety: null };
      this.log('success', `already at ${name}!`, 'arrive', this.here());
      this.emit();
      return;
    }
    if (s.status !== 'navigating' || s.path.length < 2) {
      if (s.speed !== 0 || s.safety) {
        this.state = { ...s, speed: 0, safety: null };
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

    // like the real robot's collision monitor, but gentler: slow down for someone ahead, creep when they're close
    let safety: SafetyState | null = null;
    const person = this.personAhead(x, y, theta);
    if (person && person.gap < PERSON_STOP_GAP) {
      speed = Math.min(speed, PERSON_CREEP_SPEED);
      safety = { action: 'slow', reason: SAFETY_WORDS.slowing, cause: 'obstacle' };
      // the lidar only sees their legs; once they've held it up a moment, plan round all of them
      this.personHeld += dt;
      if (this.personHeld > 1) {
        this.personHeld = 0;
        this.markBody(person.who);
      }
    } else if (person && person.gap < PERSON_SLOW_AT) {
      this.personHeld = 0;
      speed = Math.min(speed, PERSON_SLOW_SPEED);
      safety = { action: 'slow', reason: SAFETY_WORDS.slowing, cause: 'obstacle' };
    }

    if (!person || person.gap >= PERSON_STOP_GAP) this.personHeld = 0;

    // the way ahead is blocked and there's no way round yet: wait short of it
    if (this.holdAt && Math.hypot(this.holdAt.x - x, this.holdAt.y - y) < 0.8) {
      speed = 0;
      safety = { action: 'slow', reason: 'waiting for the way to clear', cause: 'obstacle' };
    }

    // tight spots: crawl; and never roll into anything (if it's about to, look again right now)
    if (speed > 0) {
      const room = this.clearance({ x, y }, s.floor);
      if (room < SQUEEZE_SLOW) {
        speed = Math.min(speed, SQUEEZE_SPEED);
        safety ??= { action: 'slow', reason: SQUEEZING, cause: 'obstacle' };
      }
      const ahead = { x: x + Math.cos(heading) * speed * dt, y: y + Math.sin(heading) * speed * dt };
      const after = this.clearance(ahead, s.floor);
      if (after < 0 && after <= room) {
        speed = 0;
        this.senseDue = 0;
        this.checkDue = 0;
      }
    }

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
      safety,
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

  /** Where Posty is about to drive: the next few meters of its route, or straight ahead while driven by hand. */
  private robotWay(): Point2D[] | null {
    const s = this.state;
    if (s.status === 'riding') return null;
    if (s.status === 'navigating' && s.path.length >= 2) {
      const out: Point2D[] = [s.path[0]];
      let along = 0;
      for (let i = 1; i < s.path.length && along < MAKE_WAY_AHEAD; i++) {
        const a = s.path[i - 1];
        const b = s.path[i];
        const len = distance(a, b);
        if (along + len > MAKE_WAY_AHEAD) {
          const t = (MAKE_WAY_AHEAD - along) / len;
          out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
          break;
        }
        out.push(b);
        along += len;
      }
      return out;
    }
    if (s.status === 'driving' && s.speed > 0.01) {
      const dir = this.teleopCmd.v >= 0 ? 1 : -1;
      return [s.pose, { x: s.pose.x + Math.cos(s.pose.theta) * 2 * dir, y: s.pose.y + Math.sin(s.pose.theta) * 2 * dir }];
    }
    return [s.pose];
  }

  /** The nearest point on `way` to `p`: how far it is, which way the route runs there, and which side `p` is on. */
  private nearestOnWay(way: Point2D[], p: Point2D): { d: number; at: Point2D; ux: number; uy: number; side: number } {
    let best = { d: Math.hypot(p.x - way[0].x, p.y - way[0].y), at: way[0], ux: 1, uy: 0, side: 1 };
    for (let i = 1; i < way.length; i++) {
      const a = way[i - 1];
      const b = way[i];
      const lx = b.x - a.x;
      const ly = b.y - a.y;
      const len2 = lx * lx + ly * ly;
      if (len2 < 1e-9) continue;
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * lx + (p.y - a.y) * ly) / len2));
      const at = { x: a.x + lx * t, y: a.y + ly * t };
      const d = Math.hypot(p.x - at.x, p.y - at.y);
      const len = Math.sqrt(len2);
      if (d < best.d) best = { d, at, ux: lx / len, uy: ly / len, side: lx * (p.y - at.y) - ly * (p.x - at.x) >= 0 ? 1 : -1 };
    }
    if (way.length === 1) {
      // standing still: away from the robot itself
      const d = best.d || 1;
      best = { ...best, ux: -(p.y - way[0].y) / d, uy: (p.x - way[0].x) / d, side: 1 };
    }
    return best;
  }

  /** Somewhere nearby, off to the side of Posty's way, with room to stand. */
  private stepAsideSpot(p: Person, way: Point2D[]): Point2D | null {
    const n = this.nearestOnWay(way, p);
    for (const extra of [0.15, 0.5, 0.9])
      for (const side of [n.side, -n.side]) {
        const off = MAKE_WAY + extra;
        const spot = { x: n.at.x - n.uy * side * off, y: n.at.y + n.ux * side * off };
        if (this.roomFor(spot.x, spot.y, p.floor) && this.nearestOnWay(way, spot).d >= MAKE_WAY) return spot;
      }
    return null;
  }

  /** Take one step toward `to` at `speed`; true once there. */
  private stepToward(p: Person, to: Point2D, speed: number, dt: number): boolean {
    const dx = to.x - p.x;
    const dy = to.y - p.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.02) {
      p.moving = false;
      return true;
    }
    const stepLen = Math.min(speed * dt, dist);
    p.x += (dx / dist) * stepLen;
    p.y += (dy / dist) * stepLen;
    p.moving = true;
    p.phase += (stepLen / 1.3) * 2 * Math.PI;
    p.heading += angleDiff(Math.atan2(dy, dx), p.heading) * Math.min(1, dt * 8);
    return dist - stepLen < 0.02;
  }

  /**
   * Everyone takes one step: out of Posty's way if it's about to come through, back to where they
   * were once it's passed, or on along their route (waiting, or turning back, if it's right in front).
   */
  private movePeople(dt: number) {
    const robot = this.state.pose;
    const way = this.robotWay();
    const reach = PERSON_RADIUS + Math.max(this.opts.robotRadius, 0.2) + 0.1;
    for (const p of this.people) {
      if (p.sitting) continue;
      const here = p.floor === this.state.floor && way;

      // ---- making way for Posty ----
      if (here) {
        const inWay = this.nearestOnWay(way, p).d < MAKE_WAY;
        if (inWay && (!p.yieldTo || this.nearestOnWay(way, p.yieldTo).d < MAKE_WAY)) {
          const spot = this.stepAsideSpot(p, way);
          if (spot) {
            p.yieldTo = spot;
            p.yieldSince = this.simTime;
          }
        }
      }
      if (p.yieldTo) {
        const passed =
          !here ||
          (this.simTime - p.yieldSince > MAKE_WAY_HOLD &&
            Math.hypot(robot.x - p.x, robot.y - p.y) > 1.2 &&
            this.nearestOnWay(way, p.walker.route.length > 1 ? p : p.home).d >= MAKE_WAY);
        if (passed) p.yieldTo = null;
        else {
          // step aside, then turn to watch it go by
          if (this.stepToward(p, p.yieldTo, Math.max(MAKE_WAY_SPEED, p.walker.speed ?? 1), dt))
            p.heading += angleDiff(Math.atan2(robot.y - p.y, robot.x - p.x), p.heading) * Math.min(1, dt * 4);
          continue;
        }
      }

      const route = p.walker.route;
      if (route.length < 2) {
        // back to their spot, then face the way they were facing
        if (this.stepToward(p, p.home, 0.8, dt) && p.walker.facing != null)
          p.heading += angleDiff(p.walker.facing, p.heading) * Math.min(1, dt * 4);
        continue;
      }
      const to = route[p.next];
      const from = route[(p.next + route.length - 1) % route.length];
      const lx = to.x - from.x;
      const ly = to.y - from.y;
      const len = Math.hypot(lx, ly) || 1;
      // a side step shifts the whole leg sideways
      const tx = to.x - (ly / len) * p.aside;
      const ty = to.y + (lx / len) * p.aside;
      const dx = tx - p.x;
      const dy = ty - p.y;
      const dist = Math.hypot(dx, dy);
      const ux = dist > 1e-6 ? dx / dist : 0;
      const uy = dist > 1e-6 ? dy / dist : 0;

      // is the robot right in front of them (and there was nowhere to step aside to)?
      if (here) {
        const rx = robot.x - p.x;
        const ry = robot.y - p.y;
        const front = rx * ux + ry * uy;
        const side = rx * uy - ry * ux;
        if (front > 0 && front < reach + 0.5 && Math.abs(side) < reach) {
          p.moving = false;
          p.waited += dt;
          // after a moment, turn back the way they came
          if (p.waited > 0.8) {
            p.next = (p.next + route.length - 1) % route.length;
            p.aside = 0;
            p.waited = 0;
          }
          continue;
        }
      }
      p.waited = 0;
      if (this.stepToward(p, { x: tx, y: ty }, p.walker.speed ?? 1, dt)) {
        p.next = (p.next + 1) % route.length;
        p.aside = 0;
      }
    }
  }

  /** Room for a person to stand at (x, y): no walls or furniture within their radius. */
  private roomFor(x: number, y: number, floor: number): boolean {
    const g = this.senseGrid(floor);
    const n = Math.ceil(PERSON_RADIUS / g.resolution);
    const c = worldToCell(g, { x, y });
    for (let dy = -n; dy <= n; dy++) for (let dx = -n; dx <= n; dx++) if (isBlocked(g, { cx: c.cx + dx, cy: c.cy + dy })) return false;
    return true;
  }

  /**
   * How much room the robot's body has at `p` (m): the distance from its edge (radius less a little
   * give) to the nearest wall, piece of furniture or person. Negative means it would touch.
   */
  private clearance(p: Point2D, floor: number): number {
    const body = Math.max(0, this.opts.robotRadius - BODY_GIVE);
    const g = this.senseGrid(floor);
    const look = body + SQUEEZE_SLOW;
    const n = Math.ceil(look / g.resolution) + 1;
    const c = worldToCell(g, p);
    let near = Infinity;
    for (let dy = -n; dy <= n; dy++)
      for (let dx = -n; dx <= n; dx++) {
        const cell = { cx: c.cx + dx, cy: c.cy + dy };
        if (!isBlocked(g, cell)) continue;
        // distance from p to the cell's square
        const x0 = g.origin.x + cell.cx * g.resolution;
        const y0 = g.origin.y + cell.cy * g.resolution;
        const ex = Math.max(x0 - p.x, 0, p.x - (x0 + g.resolution));
        const ey = Math.max(y0 - p.y, 0, p.y - (y0 + g.resolution));
        near = Math.min(near, Math.hypot(ex, ey));
      }
    for (const q of this.people) {
      if (q.floor !== floor || q.sitting) continue;
      near = Math.min(near, Math.hypot(q.x - p.x, q.y - p.y) - PERSON_RADIUS);
    }
    // a point robot (radius 0) still mustn't end up inside a wall
    return near - Math.max(body, 1e-3);
  }

  /** The nearest person in the robot's way, and the gap to them (edge to edge, m). */
  private personAhead(x: number, y: number, theta: number): { who: Person; gap: number } | null {
    const fx = Math.cos(theta);
    const fy = Math.sin(theta);
    const width = Math.max(this.opts.robotRadius, 0.2) + PERSON_RADIUS + 0.08;
    let best: { who: Person; gap: number } | null = null;
    for (const p of this.people) {
      // someone sitting is behind their chair, which the robot already keeps clear of
      if (p.floor !== this.state.floor || p.sitting) continue;
      const rx = p.x - x;
      const ry = p.y - y;
      const front = rx * fx + ry * fy;
      if (front <= 0 || front > PERSON_SLOW_AT + 1) continue;
      if (Math.abs(rx * fy - ry * fx) > width) continue;
      const gap = front - Math.max(this.opts.robotRadius, 0.2) - PERSON_RADIUS;
      if (!best || gap < best.gap) best = { who: p, gap };
    }
    return best;
  }

  /**
   * One lidar sweep into the obstacle layer, like Nav2's: a hit off the map marks that cell,
   * and every ray clears the cells it passed through. Marks not seen again fade.
   */
  private sense() {
    const floor = this.state.floor;
    if (floor !== this.markFloor) {
      this.marks.clear();
      this.bodies.clear();
      this.markFloor = floor;
      this.markVersion++;
    }
    const map = this.mapGrid(floor);
    const sense = this.senseGrid(floor);
    const { x, y } = this.state.pose;
    const shins = this.people
      .filter((p) => p.floor === floor && !p.sitting && Math.hypot(p.x - x, p.y - y) < SENSE_RANGE + 1)
      .flatMap((p) => legs(p));
    const w = map.width;
    const res = map.resolution;
    let changed = false;
    const clear = (idx: number) => {
      if (this.marks.delete(idx)) changed = true;
    };
    for (let i = 0; i < SENSE_RAYS; i++) {
      const a = (i * 2 * Math.PI) / SENSE_RAYS;
      const dx = Math.cos(a);
      const dy = Math.sin(a);
      let d = castRay(sense, x, y, a, SENSE_RANGE);
      for (const leg of shins) d = Math.min(d, rayCircle(x, y, dx, dy, leg, LEG_RADIUS));
      const hit = d <= SENSE_RANGE;
      walkRay(map, x, y, a, hit ? d : SENSE_RANGE, clear);
      if (!hit) continue;
      // just past the hit: inside the wall cell it entered, or inside the leg
      const cx = Math.floor((x + dx * (d + 1e-3) - map.origin.x) / res);
      const cy = Math.floor((y + dy * (d + 1e-3) - map.origin.y) / res);
      // walls and unknown space are already on the map
      if (isBlocked(map, { cx, cy })) continue;
      const idx = cy * w + cx;
      if (!this.marks.has(idx)) changed = true;
      this.marks.set(idx, this.simTime);
    }
    for (const [idx, t] of this.marks) {
      if (this.simTime - t > SENSE_MEMORY) {
        this.marks.delete(idx);
        changed = true;
      }
    }
    for (const [idx, until] of this.bodies) {
      if (this.simTime > until) {
        this.bodies.delete(idx);
        changed = true;
      }
    }
    if (changed) this.markVersion++;
  }

  /**
   * Check the route ahead against what the lidar sees. Blocked: plan a new one now (or wait short
   * of the block if there's no way round). After a detour, keep looking for a shorter way back.
   */
  private checkRoute() {
    const target = this.legTarget();
    if (!target || this.state.path.length < 2) return;
    const floor = this.state.floor;
    const block = this.blockAhead(this.costGrid(floor));
    if (block) {
      const what = this.whatIsAt(block);
      const close = distance(block, this.state.pose) < 1.2;
      // just changed route: hold this one a moment rather than swing straight back
      if (!close && this.simTime - this.lastSwitch < KEEP_ROUTE) return;
      const path = this.planOn(floor, this.state.pose, target);
      // a person will step aside: give them a moment before going the long way round
      if (what === 'someone') {
        this.personBlockSince ??= this.simTime;
        const small = path && pathLength(path) <= this.state.distanceRemaining + SMALL_DETOUR;
        if (!small && this.simTime - this.personBlockSince < PERSON_GRACE) return;
      } else this.personBlockSince = null;
      if (path) {
        this.holdAt = null;
        this.detoured = true;
        this.betterDue = BETTER_EVERY;
        this.takePath(path);
        this.personBlockSince = null;
        this.say(`around-${what}`, 'info', what === 'someone' ? 'someone is in the way, going around them' : `spotted ${what}, going around`, 'reroute');
      } else {
        this.holdAt = block;
        this.say('no-way', 'warn', 'the way is blocked, waiting for it to clear', 'blocked');
      }
      return;
    }
    this.holdAt = null;
    this.personBlockSince = null;
    if (!this.detoured) return;
    this.betterDue -= CHECK_EVERY;
    if (this.betterDue > 0) return;
    this.betterDue = BETTER_EVERY;
    const path = this.planOn(floor, this.state.pose, target);
    if (!path) return;
    const now = this.state.distanceRemaining;
    const next = pathLength(path);
    // only for a real saving, and not too often: two routes of about the same length mustn't ping-pong
    if (next < now - Math.max(BETTER_BY, now * 0.15) && this.simTime - this.lastSwitch > BETTER_GAP) this.takePath(path);
    // back on (about) the shortest way: stop looking
    if (next > now - BETTER_BY) this.detoured = false;
  }

  /** Mark someone's whole body on the obstacle layer for a few seconds, and re-check the route now. */
  private markBody(who: Person) {
    const map = this.mapGrid(this.state.floor);
    const r = Math.ceil(PERSON_RADIUS / map.resolution);
    const c = worldToCell(map, who);
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy > r * r) continue;
        const cell = { cx: c.cx + dx, cy: c.cy + dy };
        if (!isBlocked(map, cell)) this.bodies.set(cell.cy * map.width + cell.cx, this.simTime + 4);
      }
    this.markVersion++;
    this.checkDue = 0;
  }

  private takePath(path: Point2D[]) {
    this.lastSwitch = this.simTime;
    this.state = { ...this.state, path, distanceRemaining: pathLength(path) };
    this.state.eta = this.estimateEta();
    this.emit();
  }

  /** The first point on the route within CHECK_AHEAD that's now blocked on `g` (skipping where the robot is). */
  private blockAhead(g: OccupancyGrid): Point2D | null {
    const path = this.state.path;
    const start = path[0];
    let along = 0;
    for (let i = 1; i < path.length && along < CHECK_AHEAD; i++) {
      const a = path[i - 1];
      const b = path[i];
      const len = distance(a, b);
      const steps = Math.ceil((len / g.resolution) * 2);
      for (let k = 0; k <= steps; k++) {
        const t = steps === 0 ? 0 : k / steps;
        const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
        if (along + len * t > CHECK_AHEAD) return null;
        // something right beside the robot doesn't count: it's already passing it
        if (distance(p, start) < 0.35) continue;
        if (isBlocked(g, worldToCell(g, p))) return p;
      }
      along += len;
    }
    return null;
  }

  /** What's blocking at `p`, in words: a piece of furniture by name, someone, or something. */
  private whatIsAt(p: Point2D): string {
    const near = 0.5;
    const person = this.people.some((q) => q.floor === this.state.floor && !q.sitting && Math.hypot(q.x - p.x, q.y - p.y) < near + PERSON_RADIUS);
    if (person) return 'someone';
    const f = this.world.furniture.find(
      (f) => f.floor === this.state.floor && solid(f) && Math.abs(f.center.x - p.x) < f.w / 2 + near && Math.abs(f.center.y - p.y) < f.h / 2 + near,
    );
    if (f?.name) return /^[aeiou]/i.test(f.name) ? `an ${f.name}` : `a ${f.name}`;
    return 'something';
  }

  /** Log a message, but not the same kind again within a few seconds. */
  private say(key: string, level: LogLevel, message: string, kind: LogKind) {
    const last = this.said.get(key);
    if (last != null && this.simTime - last < 6) return;
    this.said.set(key, this.simTime);
    this.log(level, message, kind, this.here());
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
