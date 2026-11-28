import { describe, expect, it } from 'vitest';
import { building } from '../data/floorplan';
import { RosbridgeRobotClient } from './RosbridgeRobotClient';
import { IDENTITY, mapToPlan, planToMap, poseToMap, poseToPlan } from './ros/alignment';
import { parseRosJson, type SocketLike } from './ros/Rosbridge';
import type { RobotSnapshot } from './types';

/** A pretend rosbridge server: records what the client sends, lets the test reply. */
class FakeSocket implements SocketLike {
  static last: FakeSocket;
  readyState = 0;
  sent: Record<string, any>[] = [];
  onopen: ((ev: unknown) => void) | null = null;
  onclose: ((ev: unknown) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  constructor() {
    FakeSocket.last = this;
  }
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    this.readyState = 3;
    this.onclose?.({});
  }
  open() {
    this.readyState = 1;
    this.onopen?.({});
  }
  push(message: Record<string, unknown>) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
  topic(topic: string, msg: Record<string, unknown>) {
    this.push({ op: 'publish', topic, msg });
  }
  json(topic: string, value: unknown) {
    this.topic(topic, { data: JSON.stringify(value) });
  }
  ops(op: string) {
    return this.sent.filter((m) => m.op === op);
  }
}

const ARMED = { connected: true, feedback: true, armed: true, arming: false, ready: true, faults: [], problem: '', source: 'idle' };

async function connected() {
  const client = new RosbridgeRobotClient('ws://robot:9090', building, { socketFactory: () => new FakeSocket() });
  const done = client.connect();
  const socket = FakeSocket.last;
  socket.open();
  await done;
  let snap: RobotSnapshot = client.getSnapshot();
  client.subscribe((s) => (snap = s));
  const logs: string[] = [];
  client.onLog((e) => logs.push(e.message));
  return { client, socket, snap: () => snap, logs };
}

describe('alignment', () => {
  const a = { scale: 1.02, theta_rad: 0.7, tx_m: -3, ty_m: 5, aligned: true };
  it('round-trips points and poses', () => {
    const p = { x: 12.3, y: -4.5 };
    const back = mapToPlan(a, planToMap(a, p));
    expect(back.x).toBeCloseTo(p.x);
    expect(back.y).toBeCloseTo(p.y);
    const pose = poseToPlan(a, poseToMap(a, { ...p, theta: 1 }));
    expect(pose.theta).toBeCloseTo(1);
  });
  it('identity leaves things alone', () => {
    expect(planToMap(IDENTITY, { x: 1, y: 2 })).toEqual({ x: 1, y: 2 });
  });
});

describe('rosbridge parsing', () => {
  it('accepts the NaN and Infinity Python json sends', () => {
    expect(parseRosJson('{"r":[1,Infinity,NaN,-Infinity]}')).toEqual({ r: [1, null, null, null] });
  });
});

describe('RosbridgeRobotClient', () => {
  it('subscribes to the robot topics once connected', async () => {
    const { socket, snap } = await connected();
    const topics = socket.ops('subscribe').map((m) => m.topic);
    expect(topics).toEqual(expect.arrayContaining(['/web/pose', '/web/scan', '/web/alignment', '/drive/state', '/plan', '/odom']));
    expect(snap().connected).toBe(true);
    expect(snap().motors).toBeNull();
  });

  it('shows the pose in floor-plan coordinates', async () => {
    const { socket, snap } = await connected();
    socket.json('/web/alignment', { scale: 1, theta_rad: Math.PI / 2, tx_m: 10, ty_m: 0, aligned: true });
    socket.json('/web/pose', { x: 10, y: 2, theta: Math.PI / 2, stamp: 1 });
    expect(snap().pose.x).toBeCloseTo(2);
    expect(snap().pose.y).toBeCloseTo(0);
    expect(snap().pose.theta).toBeCloseTo(0);
  });

  it('refuses to send a goal while the motors are off', async () => {
    const { client, socket, logs } = await connected();
    socket.json('/web/pose', { x: 6.5, y: 16.9, theta: 0, stamp: 1 });
    expect(await client.sendGoal({ position: { x: 8, y: 17 } })).toBe(false);
    expect(socket.ops('send_action_goal')).toHaveLength(0);
    expect(logs.at(-1)).toMatch(/motors are off/);
  });

  it('sends Nav2 goals in the map frame and reports arrival', async () => {
    const { client, socket, snap, logs } = await connected();
    socket.json('/web/alignment', { scale: 1, theta_rad: 0, tx_m: -1, ty_m: 2, aligned: true });
    socket.json('/drive/state', ARMED);
    socket.json('/web/pose', { x: 0, y: 2, theta: 0, stamp: 1 });
    const dock = building.floors[0].dock;
    expect(await client.sendGoal({ position: { x: dock.x + 1, y: dock.y }, label: 'Lab' })).toBe(true);
    const goal = socket.ops('send_action_goal')[0];
    expect(goal.action).toBe('/navigate_to_pose');
    expect(goal.action_type).toBe('nav2_msgs/action/NavigateToPose');
    expect(goal.args.pose.header.frame_id).toBe('map');
    expect(goal.args.pose.pose.position.x).toBeCloseTo(dock.x + 1 - 1);
    expect(goal.args.pose.pose.position.y).toBeCloseTo(dock.y + 2);
    expect(snap().status).toBe('navigating');

    socket.push({ op: 'action_feedback', id: goal.id, action: '/navigate_to_pose', values: { distance_remaining: 0.7, estimated_time_remaining: { sec: 3, nanosec: 0 } } });
    expect(snap().distanceRemaining).toBeCloseTo(0.7);
    expect(snap().eta).toBe(3);
    socket.push({ op: 'action_result', id: goal.id, action: '/navigate_to_pose', status: 4, values: {}, result: true });
    expect(snap().status).toBe('arrived');
    expect(logs.at(-1)).toMatch(/dropped it off at Lab/);
  });

  it('cancels a delivery when remote control takes over', async () => {
    const { client, socket } = await connected();
    socket.json('/drive/state', ARMED);
    socket.json('/web/pose', { x: 6.5, y: 16.9, theta: 0, stamp: 1 });
    await client.sendGoal({ position: building.floors[0].dock });
    const goal = socket.ops('send_action_goal')[0];
    client.teleop(0.2, 0);
    expect(socket.ops('cancel_action_goal')[0].id).toBe(goal.id);
    expect(socket.ops('advertise')[0]).toMatchObject({ topic: '/cmd_vel_teleop', type: 'geometry_msgs/msg/Twist' });
    expect(socket.ops('publish').at(-1)).toMatchObject({ topic: '/cmd_vel_teleop', msg: { linear: { x: 0.2 } } });
  });

  it('enables the motors through the drive/arm service', async () => {
    const { client, socket } = await connected();
    const result = client.enableMotors();
    const call = socket.ops('call_service')[0];
    expect(call).toMatchObject({ service: '/drive/arm', type: 'std_srvs/srv/Trigger' });
    socket.push({ op: 'service_response', id: call.id, result: true, values: { success: false, message: 'The ESP32 is not connected.' } });
    expect(await result).toBe('The ESP32 is not connected.');
  });

  it('shows motor state and logs why the motors stopped', async () => {
    const { socket, snap, logs } = await connected();
    socket.json('/drive/state', ARMED);
    socket.json('/drive/state', { ...ARMED, armed: false, problem: 'The ESP32 stopped the motors (left_stall).' });
    expect(snap().motors?.armed).toBe(false);
    expect(logs.some((l) => l.includes('left_stall'))).toBe(true);
  });

  describe('collision check', () => {
    const state = (action_type: number, polygon_name: string) => ({ action_type, polygon_name });

    it('subscribes to both Collision Monitor states', async () => {
      const { socket } = await connected();
      const topics = socket.ops('subscribe').map((m) => m.topic);
      expect(topics).toContain('/teleop_collision_state');
      expect(topics).toContain('/nav_collision_state');
    });

    it('says why remote control stopped, logs it once, and clears when driving stops', async () => {
      const { client, socket, snap, logs } = await connected();
      socket.json('/drive/state', ARMED);
      client.teleop(0.2, 0);
      socket.topic('/teleop_collision_state', state(1, 'MarginStop'));
      socket.topic('/teleop_collision_state', state(1, 'MarginStop'));
      expect(snap().safety).toMatchObject({ action: 'stop', reason: 'stopped: something too close', zone: 'MarginStop' });
      expect(logs.filter((l) => l === 'stopped: something too close')).toHaveLength(1);
      client.teleop(0, 0);
      expect(snap().safety).toBeNull();
    });

    it('ignores a leftover state from a source that is not driving', async () => {
      const { socket, snap } = await connected();
      socket.json('/drive/state', ARMED);
      socket.topic('/nav_collision_state', state(1, 'MarginStop'));
      expect(snap().safety).toBeNull();
    });

    it('shows Nav2 slowing down during a delivery, and a quiet lidar as a stop', async () => {
      const { client, socket, snap } = await connected();
      socket.json('/drive/state', ARMED);
      const dock = building.floors[0].dock;
      socket.json('/web/pose', { x: dock.x, y: dock.y, theta: 0, stamp: 1 });
      expect(await client.sendGoal({ position: { x: dock.x + 1, y: dock.y }, label: 'Lab' })).toBe(true);
      socket.topic('/nav_collision_state', state(3, 'FootprintApproach'));
      expect(snap().safety).toMatchObject({ action: 'slow', reason: 'slowing: obstacle ahead' });
      socket.topic('/nav_collision_state', state(1, 'invalid source'));
      expect(snap().safety).toMatchObject({ action: 'stop', cause: 'lidar', reason: 'stopped: lidar not seen for 1 s' });
      client.cancel();
      expect(snap().safety).toBeNull();
    });
  });

  it('passes on voice commands from VoiceOS (/web/voice)', async () => {
    const { client, socket } = await connected();
    expect(socket.ops('subscribe').map((m) => m.topic)).toContain('/web/voice');
    const heard: string[] = [];
    client.onVoice((c) => heard.push(`${c.tool}:${c.place}:${c.ok}`));
    socket.json('/web/voice', { tool: 'deliver_to', said: 'room b', ok: true, reply: 'On my way to Room B.', place: 'Room B' });
    socket.topic('/web/voice', { data: 'garbled' });
    expect(heard).toEqual(['deliver_to:Room B:true']);
  });

  it("draws the robot's SLAM map and saves landmarks on it", async () => {
    const { client, socket, snap } = await connected();
    // a 4 x 2 cell map, 0.5 m cells, origin at (-1, -1); slam_toolbox sends 0..100 and -1
    socket.topic('/map', {
      info: { width: 4, height: 2, resolution: 0.5, origin: { position: { x: -1, y: -1 } } },
      data: [0, 30, 70, 100, -1, 0, 0, 0],
    });
    const plan = client.getFloorPlan();
    expect(plan.planImage).toBeUndefined();
    expect(Array.from(plan.grid.data)).toEqual([0, 0, 100, 100, -1, 0, 0, 0]);
    expect(plan.grid.origin).toEqual({ x: -1, y: -1 });
    expect(snap().mapVersion).toBeGreaterThan(0);

    // poses are now the robot's map coordinates, even with an alignment loaded
    socket.json('/web/alignment', { scale: 2, theta_rad: 0, tx_m: 5, ty_m: 0, aligned: true });
    socket.json('/web/pose', { x: 0.2, y: 0.3, theta: 1, stamp: 0 });
    expect(snap().pose).toMatchObject({ x: 0.2, y: 0.3, theta: 1 });

    expect(client.addLandmark('  ')).toMatch(/name/);
    expect(client.addLandmark('Whiteboard')).toBeNull();
    const edit = socket.ops('publish').find((m) => m.topic === '/web/landmark_edit')!;
    expect(JSON.parse(edit.msg.data)).toEqual({ op: 'add', name: 'Whiteboard', x: 0.2, y: 0.3, theta: 1 });

    socket.json('/web/landmarks', { landmarks: [{ id: 'home', name: 'Home', x: 1, y: 2, theta: 0 }] });
    const home = client.getFloorPlan().destinations.find((d) => d.name === 'Home')!;
    expect(home.position).toEqual({ x: 1, y: 2 });
    expect(client.getFloorPlan().dock).toMatchObject({ x: 1, y: 2 });

    socket.json('/drive/state', ARMED);
    expect(await client.sendGoal({ position: home.position, label: 'Home' })).toBe(true);
    const goal = socket.ops('send_action_goal').at(-1)!;
    expect(goal.args.pose.pose.position).toMatchObject({ x: 1, y: 2 }); // no alignment applied
  });

  it('maps positions back onto the floor plan, for distance to you', async () => {
    const { client, socket } = await connected();
    // before the SLAM map arrives the UI is already in floor-plan coordinates
    expect(client.toFloorPlan({ x: 3, y: 4 })).toEqual({ x: 3, y: 4 });
    socket.topic('/map', { info: { width: 2, height: 2, resolution: 0.5, origin: { position: { x: 0, y: 0 } } }, data: [0, 0, 0, 0] });
    // the robot's own map, not placed on the floor plan: unknown
    expect(client.toFloorPlan({ x: 3, y: 4 })).toBeNull();
    const a = { scale: 2, theta_rad: Math.PI / 2, tx_m: 5, ty_m: -1, aligned: true };
    socket.json('/web/alignment', a);
    const back = client.toFloorPlan(planToMap(a, { x: 3, y: 4 }))!;
    expect(back.x).toBeCloseTo(3, 9);
    expect(back.y).toBeCloseTo(4, 9);
  });

  it('reassembles a fragmented map before replacing the floor plan', async () => {
    const { client, socket } = await connected();
    const initialPlan = client.getFloorPlan();
    const map = JSON.stringify({
      op: 'publish', topic: '/map', msg: {
        info: { width: 2, height: 2, resolution: 0.5, origin: { position: { x: -1, y: -1 } } },
        data: [0, 100, -1, 0],
      },
    });
    const first = { op: 'fragment', id: '0', num: 0, total: 2, data: map.slice(0, 61) };
    const last = { op: 'fragment', id: '0', num: 1, total: 2, data: map.slice(61) };
    socket.push(last);
    socket.push(last);
    expect(client.getFloorPlan()).toBe(initialPlan);
    socket.push(first);
    expect(client.getFloorPlan().planImage).toBeUndefined();
    expect(Array.from(client.getFloorPlan().grid.data)).toEqual([0, 100, -1, 0]);
  });

  it('knows when VoiceOS is connected (/web/voiceos)', async () => {
    const { client, socket } = await connected();
    const seen: boolean[] = [];
    client.onVoiceOs((p) => seen.push(p.online));
    socket.json('/web/voiceos', { online: true, tools: ['deliver_to'] });
    socket.topic('/web/voiceos', { data: 'garbled' });
    expect(seen).toEqual([true]);
  });

  it('shares what is on screen for "go there" (/web/context)', async () => {
    const { client, socket } = await connected();
    client.shareContext({ page: 'control', panel: 'deliver', sent_s: 1, cursor: { x: 1, y: 2, idle_s: 0 } });
    expect(socket.ops('advertise').map((m) => m.topic)).toContain('/web/context');
    const sent = socket.ops('publish').find((m) => m.topic === '/web/context')!;
    expect(JSON.parse(sent.msg.data).cursor).toEqual({ x: 1, y: 2, idle_s: 0 });

  });

  describe('velocity', () => {
    const MOVING = { valid: true, reason: null, linear_mps: -0.25, angular_radps: 0.4, left_mps: -0.342, right_mps: -0.158, distance_m: 3.2, window_s: 0.4, stamp: 1 };
    const odom = (vx: number) => ({ pose: { pose: { position: { x: 0, y: 0 } } }, twist: { twist: { linear: { x: vx }, angular: { z: 0 } } } });

    it('subscribes to /web/velocity and shows it on the snapshot', async () => {
      const { socket, snap } = await connected();
      expect(socket.ops('subscribe').map((m) => m.topic)).toContain('/web/velocity');
      socket.json('/web/velocity', MOVING);
      expect(snap().velocity).toMatchObject({ valid: true, linear: -0.25, angular: 0.4, left: -0.342, right: -0.158 });
      expect(snap().speed).toBeCloseTo(0.25);
    });

    it('prefers /web/velocity over the jumpy /odom twist for speed', async () => {
      const { socket, snap } = await connected();
      socket.json('/web/velocity', { ...MOVING, linear_mps: 0.2 });
      socket.topic('/odom', odom(0.35));
      expect(snap().speed).toBeCloseTo(0.2);
    });

    it('still reads speed from /odom on a robot without /web/velocity', async () => {
      const { socket, snap } = await connected();
      socket.topic('/odom', odom(0.35));
      expect(snap().speed).toBeCloseTo(0.35);
      expect(snap().velocity ?? null).toBeNull();
    });

    it('passes on why the robot cannot measure it', async () => {
      const { socket, snap } = await connected();
      socket.json('/web/velocity', { ...MOVING, valid: false, reason: 'The ESP32 USB link was lost.', linear_mps: 0, angular_radps: 0 });
      expect(snap().velocity).toMatchObject({ valid: false, reason: 'The ESP32 USB link was lost.', linear: 0 });
      expect(snap().speed).toBe(0);
    });

    it('goes unknown when the connection drops', async () => {
      const { socket, snap } = await connected();
      socket.json('/web/velocity', MOVING);
      socket.close();
      expect(snap().velocity).toMatchObject({ valid: false, reason: 'lost the connection to the robot' });
    });
  });

  it('resubscribes after the connection drops', async () => {
    const { socket } = await connected();
    socket.close();
    await new Promise((r) => setTimeout(r, 600));
    const again = FakeSocket.last;
    expect(again).not.toBe(socket);
    again.open();
    expect(again.ops('subscribe').map((m) => m.topic)).toContain('/web/pose');
  });
});
