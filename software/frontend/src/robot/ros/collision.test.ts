import { describe, expect, it } from 'vitest';
import { COLLISION_ACTION, describeCollision, SAFETY_WORDS } from './collision';

describe('describeCollision', () => {
  it('nothing acting is no message', () => {
    expect(describeCollision(COLLISION_ACTION.NONE, '')).toBeNull();
  });

  it('a stop zone means something is too close', () => {
    expect(describeCollision(COLLISION_ACTION.STOP, 'MarginStop')).toEqual({
      action: 'stop',
      reason: SAFETY_WORDS.tooClose,
      cause: 'obstacle',
      zone: 'MarginStop',
    });
  });

  it('a quiet lidar is its own reason', () => {
    expect(describeCollision(COLLISION_ACTION.STOP, 'invalid source')).toMatchObject({ action: 'stop', reason: SAFETY_WORDS.lidarQuiet, cause: 'lidar' });
  });

  it('approach, slowdown and limit all read as slowing', () => {
    for (const a of [COLLISION_ACTION.SLOWDOWN, COLLISION_ACTION.APPROACH, COLLISION_ACTION.LIMIT]) {
      expect(describeCollision(a, 'FootprintApproach')).toMatchObject({ action: 'slow', reason: SAFETY_WORDS.slowing });
    }
  });
});
