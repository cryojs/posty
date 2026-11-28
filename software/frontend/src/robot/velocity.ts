import type { Velocity } from './types';

/**
 * The robot's measured velocity: parsing /web/velocity (docs/velocity.md) and
 * deciding when a reading is too old to show.
 */

/** /web/velocity arrives every 100 ms, even parked; silence this long means the Pi or rosbridge is gone */
export const VELOCITY_STALE_MS = 1000;

/** robot.yaml track_width_m, for the simulator's wheel speeds */
export const TRACK_WIDTH_M = 0.46;

/** One /web/velocity message, after JSON.parse(msg.data). */
export interface WebVelocity {
  valid: boolean;
  reason: string | null;
  linear_mps: number;
  angular_radps: number;
  left_mps: number;
  right_mps: number;
  distance_m: number;
  window_s: number;
  stamp: number;
}

const finite = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** A /web/velocity message -> Velocity, or null if it isn't one. Invalid readings carry zero speeds. */
export function parseWebVelocity(raw: unknown, now = Date.now()): Velocity | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Partial<WebVelocity>;
  const linear = finite(m.linear_mps);
  const angular = finite(m.angular_radps);
  if (typeof m.valid !== 'boolean' || linear == null || angular == null) return null;
  const reason = typeof m.reason === 'string' && m.reason ? m.reason : null;
  if (!m.valid) return invalidVelocity(reason ?? "the robot can't measure its speed right now", now);
  return {
    valid: true,
    reason: null,
    linear,
    angular,
    left: finite(m.left_mps) ?? linear - (angular * TRACK_WIDTH_M) / 2,
    right: finite(m.right_mps) ?? linear + (angular * TRACK_WIDTH_M) / 2,
    at: now,
  };
}

export function invalidVelocity(reason: string, now = Date.now()): Velocity {
  return { valid: false, reason, linear: 0, angular: 0, left: 0, right: 0, at: now };
}

/** Velocity from a forward speed and turn rate, with the wheel speeds a differential drive needs for them. */
export function velocityFrom(linear: number, angular: number, now = Date.now()): Velocity {
  const half = (angular * TRACK_WIDTH_M) / 2;
  return { valid: true, reason: null, linear, angular, left: linear - half, right: linear + half, at: now };
}

/** What to show: the reading, or an invalid one when it's missing or too old. */
export function currentVelocity(v: Velocity | null | undefined, now = Date.now()): Velocity | null {
  if (!v) return null;
  if (now - v.at > VELOCITY_STALE_MS) return invalidVelocity('no speed readings from the robot', now);
  return v;
}
