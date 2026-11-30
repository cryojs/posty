import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildingFor, chooseMap, currentMap, switchMap } from './maps';
import { SimRobotClient } from '../robot/SimRobotClient';

describe('chooseMap', () => {
  it('starts visitors on the TMU floor plan and the signed-in team on the lidar map', () => {
    expect(chooseMap('', undefined)).toBe('plan');
    expect(chooseMap('', undefined, true)).toBe('lidar');
    expect(chooseMap('', 'eng')).toBe('plan');
    expect(chooseMap('', 'slam', true)).toBe('lidar');
  });

  it('?map= picks a map at runtime, whoever is signed in', () => {
    expect(chooseMap('?map=lidar', undefined)).toBe('lidar');
    expect(chooseMap('?robot=ws://pi:9090&map=lidar', 'eng')).toBe('lidar');
    expect(chooseMap('?map=floorplan', 'slam', true)).toBe('plan');
    expect(chooseMap('?map=plan', undefined, true)).toBe('plan');
  });

  it('ignores unknown ?map= values', () => {
    expect(chooseMap('?map=mars', undefined)).toBe('plan');
    expect(chooseMap('?map=mars', undefined, true)).toBe('lidar');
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

  it('lets the demo robot leave the lidar room without changing the live scan', () => {
    const live = buildingFor('lidar').floors[0].grid;
    const demo = buildingFor('lidar', true).floors[0].grid;
    expect(demo).not.toBe(live);
    const robot = new SimRobotClient(buildingFor('lidar', true), { tickMs: 0, robotRadius: 0.2 });
    expect(robot.planPath({ x: 7.3, y: -2.2 })).not.toBeNull();
    expect(new SimRobotClient(buildingFor('lidar'), { tickMs: 0, robotRadius: 0.2 }).planPath({ x: 7.3, y: -2.2 })).toBeNull();
    // The two openings mistakenly cut earlier stay closed.
    expect(demo.data[286 * demo.width + 385]).toBe(live.data[286 * live.width + 385]);
    expect(demo.data[282 * demo.width + 425]).toBe(live.data[282 * live.width + 425]);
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
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  /** a browser where the team has (or hasn't) signed in */
  const signedIn = (yes: boolean) =>
    vi.stubGlobal('window', { localStorage: { getItem: (k: string) => (yes && k === 'posty.team-session' ? 'signed-in' : null) } });

  it.each(['/', '/control', '/demo', '/map'])('defaults %s to the floor plan for visitors', (pathname) => {
    vi.stubEnv('VITE_MAP', undefined);
    signedIn(false);
    vi.stubGlobal('location', { pathname, search: '' });
    expect(currentMap()).toBe('plan');
  });

  it('defaults to the lidar map once the team is signed in, and ?map= still wins', () => {
    vi.stubEnv('VITE_MAP', undefined);
    signedIn(true);
    vi.stubGlobal('location', { pathname: '/control', search: '' });
    expect(currentMap()).toBe('lidar');
    vi.stubGlobal('location', { pathname: '/demo', search: '?map=floorplan' });
    expect(currentMap()).toBe('plan');
  });
});
