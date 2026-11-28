import type { SafetyState } from '../types';

/**
 * Nav2's Collision Monitor (software/slam/hotelbot_slam/config/collision_monitor.yaml)
 * publishes nav2_msgs/CollisionMonitorState whenever its action changes:
 * action_type 0 none, 1 stop, 2 slowdown, 3 approach, 4 limit, plus the name of
 * the zone that acted ("MarginStop", "FootprintApproach", or "invalid source"
 * when the lidar has gone quiet).
 */
export const COLLISION_ACTION = { NONE: 0, STOP: 1, SLOWDOWN: 2, APPROACH: 3, LIMIT: 4 } as const;

/** The same words for the simulator and the real robot. */
export const SAFETY_WORDS = {
  tooClose: 'stopped: something too close',
  lidarQuiet: 'stopped: lidar not seen for 1 s',
  slowing: 'slowing: obstacle ahead',
} as const;

/** Turn a CollisionMonitorState into what the control room shows, or null when nothing is acting. */
export function describeCollision(actionType: number, zone: string): SafetyState | null {
  switch (actionType) {
    case COLLISION_ACTION.STOP:
      return /invalid source/i.test(zone)
        ? { action: 'stop', reason: SAFETY_WORDS.lidarQuiet, zone, cause: 'lidar' }
        : { action: 'stop', reason: SAFETY_WORDS.tooClose, zone, cause: 'obstacle' };
    case COLLISION_ACTION.SLOWDOWN:
    case COLLISION_ACTION.APPROACH:
    case COLLISION_ACTION.LIMIT:
      return { action: 'slow', reason: SAFETY_WORDS.slowing, zone, cause: 'obstacle' };
    default:
      return null;
  }
}
