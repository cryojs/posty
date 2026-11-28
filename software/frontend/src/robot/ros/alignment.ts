import type { Point2D, Pose2D } from '../types';

/**
 * Floor plan -> robot map, as fitted by `ros2 run hotelbot_slam align_maps` and
 * published by web_bridge on /web/alignment:  map = scale * R(theta) * plan + t.
 * The control room works in floor-plan coordinates (so the drawn plan and the
 * named rooms line up); the robot works in its SLAM map. Identity when the robot
 * localizes on the floor-plan map itself.
 */
export interface Alignment {
  scale: number;
  theta_rad: number;
  tx_m: number;
  ty_m: number;
  /** false until align_maps has been run for this map */
  aligned: boolean;
}

export const IDENTITY: Alignment = { scale: 1, theta_rad: 0, tx_m: 0, ty_m: 0, aligned: false };

export function planToMap(a: Alignment, p: Point2D): Point2D {
  const c = Math.cos(a.theta_rad);
  const s = Math.sin(a.theta_rad);
  return { x: a.scale * (c * p.x - s * p.y) + a.tx_m, y: a.scale * (s * p.x + c * p.y) + a.ty_m };
}

export function mapToPlan(a: Alignment, p: Point2D): Point2D {
  const c = Math.cos(a.theta_rad);
  const s = Math.sin(a.theta_rad);
  const x = (p.x - a.tx_m) / a.scale;
  const y = (p.y - a.ty_m) / a.scale;
  return { x: c * x + s * y, y: -s * x + c * y };
}

export function poseToMap(a: Alignment, p: Pose2D): Pose2D {
  return { ...planToMap(a, p), theta: p.theta + a.theta_rad };
}

export function poseToPlan(a: Alignment, p: Pose2D): Pose2D {
  return { ...mapToPlan(a, p), theta: p.theta - a.theta_rad };
}

export function parseAlignment(json: string): Alignment | null {
  try {
    const v = JSON.parse(json);
    const ok = ['scale', 'theta_rad', 'tx_m', 'ty_m'].every((k) => typeof v[k] === 'number' && Number.isFinite(v[k]));
    return ok && v.scale > 0 ? { scale: v.scale, theta_rad: v.theta_rad, tx_m: v.tx_m, ty_m: v.ty_m, aligned: !!v.aligned } : null;
  } catch {
    return null;
  }
}
