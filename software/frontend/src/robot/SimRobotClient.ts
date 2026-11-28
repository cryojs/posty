import { planPath as astarPlan } from '../lib/astar';
import {
  type Cell,
  distance,
  isBlocked,
  pathLength,
  withBlockedCells,
  worldToCell,
  cellToWorld,
} from '../lib/grid';
import type { RobotClient } from './RobotClient';
import type {
  FloorPlan,
  Goal,
  LogEntry,
  LogLevel,
  Obstacle,
  OccupancyGrid,
  Point2D,
  RobotSnapshot,
} from './types';

export interface SimOptions {
  /** cruise speed, m/s */
  maxSpeed?: number;
  /** rad/s */
  turnRate?: number;
  /** ms between ticks when running on a timer; 0 disables the timer (tests drive `step`) */
  tickMs?: number;
  /** fraction of battery used per meter */
  batteryPerMeter?: number;
}

const ARRIVE_TOLERANCE = 0.08;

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
 */
export class SimRobotClient implements RobotClient {
  readonly label = 'Simulation';
  readonly isSimulated = true;

  private plan: FloorPlan;
  private opts: Required<SimOptions>;
  private state: RobotSnapshot;
  private listeners = new Set<(s: RobotSnapshot) => void>();
  private logListeners = new Set<(e: LogEntry) => void>();
  private logId = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastTick = 0;
  private obstacleSeq = 0;

  constructor(plan: FloorPlan, opts: SimOptions = {}) {
    this.plan = plan;
    this.opts = {
      maxSpeed: opts.maxSpeed ?? 0.6,
      turnRate: opts.turnRate ?? 2.2,
      tickMs: opts.tickMs ?? 50,
      batteryPerMeter: opts.batteryPerMeter ?? 0.002,
    };
    this.state = {
      connected: false,
      pose: { ...plan.dock },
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
    };
  }

  async connect(): Promise<void> {
    this.state = { ...this.state, connected: true };
    this.log('info', 'awake and connected (this is the simulator)');
    if (this.opts.tickMs > 0) {
      this.lastTick = performance.now();
      this.timer = setInterval(() => {
        const now = performance.now();
        // clamp so a backgrounded tab doesn't teleport the robot
        this.step(Math.min((now - this.lastTick) / 1000, 0.25));
        this.lastTick = now;
      }, this.opts.tickMs);
    }
    this.emit();
  }

  dispose(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.listeners.clear();
    this.logListeners.clear();
  }

  getFloorPlan(): FloorPlan {
    return this.plan;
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

  /** Static map plus dynamic obstacles. */
  private costGrid(): OccupancyGrid {
    const cells: Cell[] = [];
    for (const o of this.state.obstacles) cells.push(...this.obstacleCells(o));
    return cells.length ? withBlockedCells(this.plan.grid, cells) : this.plan.grid;
  }

  private obstacleCells(o: Obstacle): Cell[] {
    const g = this.plan.grid;
    const half = o.size / 2;
    const a = worldToCell(g, { x: o.center.x - half + 1e-6, y: o.center.y - half + 1e-6 });
    const b = worldToCell(g, { x: o.center.x + half - 1e-6, y: o.center.y + half - 1e-6 });
    const out: Cell[] = [];
    for (let cy = a.cy; cy <= b.cy; cy++) for (let cx = a.cx; cx <= b.cx; cx++) out.push({ cx, cy });
    return out;
  }

  planPath(goal: Point2D): Point2D[] | null {
    return astarPlan(this.costGrid(), this.state.pose, goal);
  }

  async sendGoal(goal: Goal): Promise<boolean> {
    const name = goal.label ?? `the spot at (${goal.position.x.toFixed(1)}, ${goal.position.y.toFixed(1)})`;
    if (this.state.battery <= 0.02) {
      this.log('error', 'too tired to go, battery is almost empty');
      return false;
    }
    const path = this.planPath(goal.position);
    if (!path) {
      this.log('error', `can't find a way to ${name}`);
      return false;
    }
    this.state = {
      ...this.state,
      goal,
      path,
      status: 'navigating',
      elapsed: 0,
      distanceRemaining: pathLength(path),
    };
    this.state.eta = this.estimateEta();
    this.log('info', `off to ${name} (${this.state.distanceRemaining.toFixed(1)} m)`);
    this.emit();
    return true;
  }

  cancel(): void {
    if (this.state.status !== 'navigating' && this.state.status !== 'blocked') return;
    this.state = { ...this.state, status: 'cancelled', path: [], eta: null, speed: 0, distanceRemaining: 0 };
    this.log('warn', 'ok ok, stopping');
    this.emit();
  }

  returnHome(): Promise<boolean> {
    return this.sendGoal({ position: { x: this.plan.dock.x, y: this.plan.dock.y }, label: 'home' });
  }

  addObstacle(p: Point2D): void {
    const g = this.plan.grid;
    const cell = worldToCell(g, p);
    if (isBlocked(g, cell)) return;
    // 2×2 cell box (1 m) snapped to the grid
    const c = cellToWorld(g, cell);
    const obstacle: Obstacle = {
      id: `obs-${++this.obstacleSeq}`,
      center: { x: c.x + g.resolution / 2, y: c.y + g.resolution / 2 },
      size: g.resolution * 2,
    };
    // don't drop it on top of the robot
    if (distance(obstacle.center, this.state.pose) < obstacle.size) {
      this.log('warn', 'too close to the robot for a box');
      return;
    }
    this.state = { ...this.state, obstacles: [...this.state.obstacles, obstacle] };
    this.log('warn', 'whoa, something is in the way');
    if (this.state.status === 'navigating' && this.pathHitsObstacle(obstacle)) this.replan();
    this.emit();
  }

  clearObstacles(): void {
    this.state = { ...this.state, obstacles: [] };
    this.log('info', 'all tidied up');
    if (this.state.status === 'blocked') this.replan();
    this.emit();
  }

  private pathHitsObstacle(o: Obstacle): boolean {
    const blocked = new Set(this.obstacleCells(o).map((c) => `${c.cx},${c.cy}`));
    const path = this.state.path;
    const g = this.plan.grid;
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

  private replan(): void {
    const goal = this.state.goal;
    if (!goal) return;
    const path = this.planPath(goal.position);
    if (!path) {
      this.state = { ...this.state, status: 'blocked', path: [], speed: 0, eta: null };
      this.log('error', 'completely blocked, waiting for a way through');
      return;
    }
    this.state = { ...this.state, status: 'navigating', path, distanceRemaining: pathLength(path) };
    this.state.eta = this.estimateEta();
    this.log('info', `found a way around (${this.state.distanceRemaining.toFixed(1)} m)`);
  }

  private estimateEta(): number {
    // straight-line cruise plus a little for each corner
    const turns = Math.max(0, this.state.path.length - 2);
    return this.state.distanceRemaining / this.opts.maxSpeed + turns * 0.6;
  }

  /** Advance the simulation by dt seconds. Public so tests can drive it deterministically. */
  step(dt: number): void {
    const s = this.state;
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
    const battery = Math.max(0, s.battery - travel * this.opts.batteryPerMeter);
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
      const name = s.goal?.label ?? 'the spot';
      this.state = { ...this.state, status: 'arrived', path: [], speed: 0, eta: 0, distanceRemaining: 0 };
      this.log('success', `dropped it off at ${name}! took ${this.state.elapsed.toFixed(0)} s`);
    }
    this.emit();
  }

  private log(level: LogLevel, message: string) {
    const entry: LogEntry = { id: ++this.logId, time: Date.now(), level, message };
    for (const l of this.logListeners) l(entry);
  }

  private emit() {
    for (const l of this.listeners) l(this.state);
  }
}
