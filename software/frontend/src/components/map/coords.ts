import type { Point2D } from '../../robot/types';

/**
 * ROS maps are z-up (x right, y up the map); three.js is y-up.
 * Map (x, y) → scene (x, 0, -y) so the map reads the same top-down.
 */
export function toScene(p: Point2D, height = 0): [number, number, number] {
  return [p.x, height, -p.y];
}

export function fromScene(x: number, z: number): Point2D {
  return { x, y: -z };
}

/** ROS yaw (CCW from +x) → rotation about scene +y. */
export function yawToScene(theta: number): number {
  return theta;
}

/** Ink-on-graph-paper palette, matching the CSS theme in index.css. */
export const COLORS = {
  background: '#f3ecdf',
  floor: '#ece1c9',
  floorGrid: '#d5dfec',
  floorSection: '#b3c4dc',
  wall: '#fffaf0',
  ink: '#1f2a44',
  robot: '#fbf7ee',
  red: '#d64534',
  blue: '#2f5aa8',
  kraft: '#c89f6d',
  route: '#d64534',
  preview: '#2f5aa8',
  obstacle: '#e8913a',
  goal: '#d64534',
  green: '#3f7d4e',
};
