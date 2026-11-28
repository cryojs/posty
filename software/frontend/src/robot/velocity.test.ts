import { describe, expect, it } from 'vitest';
import { currentVelocity, invalidVelocity, parseWebVelocity, TRACK_WIDTH_M, VELOCITY_STALE_MS, velocityFrom } from './velocity';

// exactly what esp32_bridge and tools/fake_rosbridge.py send (docs/velocity.md)
const WIRE = {
  valid: true, reason: null, linear_mps: 0.3, angular_radps: 0.5,
  left_mps: 0.185, right_mps: 0.415, distance_m: 0.48, window_s: 0.4, stamp: 1795884681.6,
};

describe('parseWebVelocity', () => {
  it('reads a /web/velocity message', () => {
    expect(parseWebVelocity(WIRE, 1000)).toEqual({
      valid: true, reason: null, linear: 0.3, angular: 0.5, left: 0.185, right: 0.415, at: 1000,
    });
  });

  it('keeps the reason and zeroes the speeds when the robot says it is not valid', () => {
    const v = parseWebVelocity({ ...WIRE, valid: false, reason: 'The ESP32 reported an encoder fault.', linear_mps: 0, angular_radps: 0 });
    expect(v).toMatchObject({ valid: false, reason: 'The ESP32 reported an encoder fault.', linear: 0, angular: 0, left: 0, right: 0 });
  });

  it('works out wheel speeds if a message leaves them out', () => {
    const v = parseWebVelocity({ valid: true, reason: null, linear_mps: 0.3, angular_radps: 0.5 })!;
    expect(v.left).toBeCloseTo(0.3 - (0.5 * TRACK_WIDTH_M) / 2);
    expect(v.right).toBeCloseTo(0.3 + (0.5 * TRACK_WIDTH_M) / 2);
  });

  it('ignores things that are not velocity messages', () => {
    expect(parseWebVelocity(null)).toBeNull();
    expect(parseWebVelocity('fast')).toBeNull();
    expect(parseWebVelocity({ valid: true })).toBeNull();
    expect(parseWebVelocity({ ...WIRE, linear_mps: 'quick' })).toBeNull();
  });
});

describe('currentVelocity', () => {
  it('passes a fresh reading through', () => {
    const v = velocityFrom(0.2, 0, 1000);
    expect(currentVelocity(v, 1000 + VELOCITY_STALE_MS - 1)).toBe(v);
  });

  it('turns an old reading into "unknown", not a frozen number', () => {
    const v = currentVelocity(velocityFrom(0.2, 0, 1000), 1000 + VELOCITY_STALE_MS + 1)!;
    expect(v.valid).toBe(false);
    expect(v.linear).toBe(0);
    expect(v.reason).toMatch(/no speed readings/);
  });

  it('is null before any reading', () => {
    expect(currentVelocity(null)).toBeNull();
    expect(currentVelocity(undefined)).toBeNull();
  });
});

describe('velocityFrom', () => {
  it('splits a turn into wheel speeds', () => {
    const v = velocityFrom(0, 1);
    expect(v.right).toBeCloseTo(TRACK_WIDTH_M / 2);
    expect(v.left).toBeCloseTo(-TRACK_WIDTH_M / 2);
  });

  it('invalidVelocity has no speed', () => {
    expect(invalidVelocity('x')).toMatchObject({ valid: false, reason: 'x', linear: 0, angular: 0, left: 0, right: 0 });
  });
});
