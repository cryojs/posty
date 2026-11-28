import { describe, expect, it } from 'vitest';
import { LAT0, LON0, fmtDistance, latLonToLocal, planToLocal, robotToDevice } from './geo';

describe('geo', () => {
  it('puts the building center at local 0,0', () => {
    expect(latLonToLocal({ lat: LAT0, lon: LON0 })).toEqual([0, 0]);
  });

  it('runs the floor plan along the building (+x heads south-ish down Church St)', () => {
    const [x0, y0] = planToLocal(0, 0);
    const [x1, y1] = planToLocal(100, 0);
    expect(Math.hypot(x1 - x0, y1 - y0)).toBeCloseTo(100, 6);
    expect(y1).toBeLessThan(y0); // south
  });

  it('measures robot to device', () => {
    // a device ~111 m due north of the building center, robot at the plan origin
    const device = { lat: LAT0 + 0.001, lon: LON0 };
    const [ox, oy] = planToLocal(0, 0);
    expect(robotToDevice({ x: 0, y: 0 }, device)).toBeCloseTo(Math.hypot(ox, 110.54 - oy), 3);
  });

  it('formats meters and km', () => {
    expect(fmtDistance(4.25)).toEqual({ value: '4.3', unit: 'm' });
    expect(fmtDistance(340.4)).toEqual({ value: '340', unit: 'm' });
    expect(fmtDistance(4200)).toEqual({ value: '4.2', unit: 'km' });
  });
});
