import { describe, expect, it } from 'vitest';
import { buildingFor, chooseMap } from './maps';

describe('chooseMap', () => {
  it('uses the TMU floor plan by default, so the rooms are there', () => {
    expect(chooseMap('', undefined)).toBe('plan');
    expect(chooseMap('', 'eng')).toBe('plan');
  });

  it('?map= picks a map at runtime, whatever the build says', () => {
    expect(chooseMap('?map=lidar', undefined)).toBe('lidar');
    expect(chooseMap('?robot=ws://pi:9090&map=lidar', 'eng')).toBe('lidar');
    expect(chooseMap('?map=plan', 'slam')).toBe('plan');
  });

  it('VITE_MAP=slam makes the lidar map the default', () => {
    expect(chooseMap('', 'slam')).toBe('lidar');
  });

  it('ignores unknown ?map= values', () => {
    expect(chooseMap('?map=mars', undefined)).toBe('plan');
  });

  it('the pretend building wins (the elevator flow and the tests)', () => {
    expect(chooseMap('?map=lidar', 'placeholder')).toBe('placeholder');
  });
});

describe('buildingFor', () => {
  it('the floor plan has rooms to deliver to; the lidar map is the robot frame with none yet', () => {
    expect(buildingFor('plan').floors[0].destinations.length).toBeGreaterThan(0);
    const lidar = buildingFor('lidar').floors[0];
    expect(lidar.destinations).toEqual([]);
    expect(lidar.grid.width * lidar.grid.height).toBeGreaterThan(0);
  });
});
