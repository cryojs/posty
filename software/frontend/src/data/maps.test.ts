import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildingFor, chooseMap, currentMap, switchMap } from './maps';

describe('chooseMap', () => {
  it('uses lidar by default, even with an old floor-plan build setting', () => {
    expect(chooseMap('', undefined)).toBe('lidar');
    expect(chooseMap('', 'eng')).toBe('lidar');
  });

  it('?map= picks a map at runtime, whatever the build says', () => {
    expect(chooseMap('?map=lidar', undefined)).toBe('lidar');
    expect(chooseMap('?robot=ws://pi:9090&map=lidar', 'eng')).toBe('lidar');
    expect(chooseMap('?map=floorplan', 'slam')).toBe('plan');
  });

  it('VITE_MAP=slam makes the lidar map the default', () => {
    expect(chooseMap('', 'slam')).toBe('lidar');
  });

  it('ignores unknown ?map= values', () => {
    expect(chooseMap('?map=mars', undefined)).toBe('lidar');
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


describe('switchMap', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each(['plan', 'lidar'] as const)('switches to %s without losing the robot or camera connection', choice => {
    const assign = vi.fn();
    vi.stubGlobal('location', {
      href: 'https://posty.example/control?map=lidar&robot=ws%3A%2F%2Fpi%3A9090&camera=http%3A%2F%2Fpi%3A8080#view',
      assign,
    });
    switchMap(choice);
    const target = new URL(assign.mock.calls[0][0]);
    expect(target.pathname).toBe('/control');
    expect(target.searchParams.get('robot')).toBe('ws://pi:9090');
    expect(target.searchParams.get('camera')).toBe('http://pi:8080');
    expect(target.hash).toBe('#view');
    expect(target.searchParams.get('map')).toBe(choice === 'plan' ? 'floorplan' : 'lidar');
    expect(chooseMap(target.search, 'slam')).toBe(choice);
    expect(chooseMap(target.search, 'eng')).toBe(choice);
  });
});


describe('route map defaults', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it.each(['/', '/control', '/control/', '/posty/control', '/demo', '/map'])('defaults %s to lidar', pathname => {
    vi.stubEnv('VITE_MAP', undefined);
    vi.stubGlobal('location', { pathname, search: '' });
    expect(currentMap()).toBe('lidar');
  });

  it('allows an explicit floor-plan selection in control', () => {
    vi.stubEnv('VITE_MAP', undefined);
    vi.stubGlobal('location', { pathname: '/demo', search: '' });
    expect(currentMap()).toBe('lidar');
    vi.stubGlobal('location', { pathname: '/control', search: '?map=floorplan' });
    expect(currentMap()).toBe('plan');
  });
});
