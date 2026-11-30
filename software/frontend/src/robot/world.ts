import { type Cell, worldToCell } from '../lib/grid';
import type { OccupancyGrid, Point2D } from './types';

/**
 * The real world around the pretend robot: the furniture and people that a floor plan
 * leaves out. None of it is drawn on the maps. The simulated lidar sees all of it, the
 * robot only plans around a piece once its lidar has spotted it, and the robot's camera
 * shows it in 3D.
 */

export type FurnitureKind =
  | 'bench'
  | 'bin'
  | 'recycling'
  | 'fountain'
  | 'easel'
  | 'table'
  | 'round-table'
  | 'chair'
  | 'sofa'
  | 'armchair'
  | 'beanbag'
  | 'planter'
  | 'cart'
  | 'podium'
  | 'computer-desk'
  | 'lab-bench'
  | 'counter'
  | 'shelf'
  | 'locker'
  | 'vending'
  | 'printer3d'
  | 'pingpong'
  | 'tv'
  | 'whiteboard'
  | 'screen'
  | 'noticeboard'
  | 'crate'
  | 'cone'
  | 'wet-floor'
  | 'backpack'
  | 'prototype'
  | 'rig'
  | 'mat';

/** What someone is doing, for the camera: how their arms and head move. */
export type Activity = 'type' | 'read' | 'talk' | 'present' | 'write' | 'play' | 'phone' | 'build';

/** Room fixtures: drawn on the floor plan. Everything else (chairs, bins, signs, people) only the lidar finds. */
export const ON_PLAN: ReadonlySet<FurnitureKind> = new Set<FurnitureKind>([
  'table',
  'round-table',
  'computer-desk',
  'lab-bench',
  'counter',
  'sofa',
  'armchair',
  'bench',
  'shelf',
  'locker',
  'vending',
  'pingpong',
  'whiteboard',
  'screen',
  'rig',
  'mat',
]);

/** An axis-aligned piece of furniture. `w` runs along map x and `h` along map y, in meters. */
export interface Furniture {
  kind: FurnitureKind;
  floor: number;
  center: Point2D;
  w: number;
  h: number;
  /** which way a seat faces (chairs, benches, sofas), radians CCW from +x */
  facing?: number;
  /** what the robot calls it when it goes around */
  name?: string;
  /** on a wall above the lidar (whiteboards, screens): only the camera sees it */
  mounted?: boolean;
  /** flat on the floor (a mat): seen, never in the way */
  flat?: boolean;
  /** built in over the drawing's own lines (rigs bolted to the strong floor) */
  fixed?: boolean;
}

/** Furniture the lidar can see and the wheels can hit. */
export function solid(f: Furniture): boolean {
  return !f.mounted && !f.flat;
}

/** Someone in the building. One point stands still; two or more are walked as a loop. */
export interface Walker {
  floor: number;
  route: Point2D[];
  /** m/s while walking */
  speed?: number;
  /** sitting at a table: only the camera shows them (the lidar sees the chair) */
  sitting?: boolean;
  /** which way they face while standing or sitting */
  facing?: number;
  shirt?: string;
  activity?: Activity;
}

/** Rooms full of fixed seating. On the camera, walls drawn inside these are desks and seats, not walls. */
export interface SeatingArea {
  floor: number;
  min: Point2D;
  max: Point2D;
  kind: 'classroom' | 'lecture';
  /** which way the seats face (toward the front of the room), radians CCW from +x */
  facing: number;
}

export interface SimWorld {
  furniture: Furniture[];
  people: Walker[];
  seating: SeatingArea[];
}

/** Where a person is right now, for the camera. */
export interface PersonPose {
  id: number;
  floor: number;
  x: number;
  y: number;
  heading: number;
  /** walking cycle, radians; legs swing with sin(phase) */
  phase: number;
  moving: boolean;
  sitting: boolean;
  shirt: string;
  activity?: Activity;
}

/** What the camera needs from a simulated world. */
export interface WorldView {
  furniture: Furniture[];
  seating: SeatingArea[];
  people(): PersonPose[];
}

/** body radius used for keeping clear of people */
export const PERSON_RADIUS = 0.25;
/** each leg as the lidar sees it at ~25 cm */
export const LEG_RADIUS = 0.07;
export const LEG_SPREAD = 0.11;
export const STRIDE = 0.16;

/** The two leg circles of a person, where a 2D lidar at shin height would see them. */
export function legs(p: Pick<PersonPose, 'x' | 'y' | 'heading' | 'phase' | 'moving'>): [Point2D, Point2D] {
  const fx = Math.cos(p.heading);
  const fy = Math.sin(p.heading);
  const swing = p.moving ? Math.sin(p.phase) * STRIDE : 0;
  return [
    { x: p.x - fy * LEG_SPREAD + fx * swing, y: p.y + fx * LEG_SPREAD + fy * swing },
    { x: p.x + fy * LEG_SPREAD - fx * swing, y: p.y - fx * LEG_SPREAD - fy * swing },
  ];
}

/** Distance along a ray from (ox, oy) in direction (dx, dy) (unit) to a circle, or Infinity. */
export function rayCircle(ox: number, oy: number, dx: number, dy: number, c: Point2D, r: number): number {
  const mx = ox - c.x;
  const my = oy - c.y;
  const b = mx * dx + my * dy;
  const cc = mx * mx + my * my - r * r;
  const disc = b * b - cc;
  if (disc < 0) return Infinity;
  const t = -b - Math.sqrt(disc);
  return t > 0 ? t : Infinity;
}

/** The map cells a piece of furniture covers. */
export function furnitureCells(g: OccupancyGrid, f: Pick<Furniture, 'center' | 'w' | 'h'>): Cell[] {
  const a = worldToCell(g, { x: f.center.x - f.w / 2 + 1e-6, y: f.center.y - f.h / 2 + 1e-6 });
  const b = worldToCell(g, { x: f.center.x + f.w / 2 - 1e-6, y: f.center.y + f.h / 2 - 1e-6 });
  const out: Cell[] = [];
  for (let cy = a.cy; cy <= b.cy; cy++) for (let cx = a.cx; cx <= b.cx; cx++) out.push({ cx, cy });
  return out;
}
