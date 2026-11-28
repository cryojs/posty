#!/usr/bin/env python3
"""A pretend robot behind a rosbridge-compatible websocket, for working on the control room without the Pi.

It speaks the same topics, services and action as software/slam/hotelbot_slam's
robot.launch.py (see src/robot/RosbridgeRobotClient.ts): motors start off and
must be turned on, remote control drives it, Nav2 goals drive it in a straight
line, and /initialpose moves it. No walls, no lidar.

    pip install websockets
    python3 tools/fake_rosbridge.py            # ws://localhost:9090
    npm run dev, then open http://localhost:5173/control?robot=ws://localhost:9090
"""

import argparse
import asyncio
import json
import math
import time

import websockets

DOCK = (6.47, 16.88)


class FakeRobot:
    def __init__(self):
        self.x, self.y, self.theta = DOCK[0], DOCK[1], 0.0
        self.v = self.w = 0.0
        self.armed = False
        self.problem = ''
        self.teleop = (0.0, 0.0, 0.0)  # v, w, time
        self.goal = None               # (id, x, y)
        self.source = 'idle'

    def step(self, dt):
        now = time.monotonic()
        v, w = 0.0, 0.0
        self.source = 'idle'
        if self.armed and now - self.teleop[2] < 0.5 and (self.teleop[0] or self.teleop[1]):
            v, w = self.teleop[0], self.teleop[1]
            self.source = 'teleop'
        elif self.armed and self.goal:
            _, gx, gy = self.goal
            heading = math.atan2(gy - self.y, gx - self.x)
            err = math.remainder(heading - self.theta, math.tau)
            w = max(-1.0, min(1.0, 2 * err))
            v = 0.4 if abs(err) < 0.4 else 0.0
            self.source = 'nav'
        self.theta = math.remainder(self.theta + w * dt, math.tau)
        self.x += v * math.cos(self.theta) * dt
        self.y += v * math.sin(self.theta) * dt
        self.v, self.w = v, w

    def drive_state(self):
        return {'connected': True, 'feedback': True, 'armed': self.armed, 'arming': False, 'ready': True,
                'faults': [], 'problem': self.problem, 'source': self.source}


async def serve(ws, robot):
    subs = set()

    async def send(message):
        await ws.send(json.dumps(message))

    async def publish(topic, msg):
        if topic in subs:
            await send({'op': 'publish', 'topic': topic, 'msg': msg})

    def string(value):
        return {'data': json.dumps(value)}

    async def run_goal(goal_id):
        while robot.goal and robot.goal[0] == goal_id:
            _, gx, gy = robot.goal
            d = math.hypot(gx - robot.x, gy - robot.y)
            if d < 0.2:
                robot.goal = None
                await send({'op': 'action_result', 'id': goal_id, 'action': '/navigate_to_pose', 'status': 4,
                            'values': {}, 'result': True})
                return
            await send({'op': 'action_feedback', 'id': goal_id, 'action': '/navigate_to_pose',
                        'values': {'distance_remaining': d, 'estimated_time_remaining': {'sec': int(d / 0.4), 'nanosec': 0}}})
            await publish('/plan', {'header': {'frame_id': 'map'}, 'poses': [
                {'pose': {'position': {'x': robot.x, 'y': robot.y, 'z': 0}}},
                {'pose': {'position': {'x': gx, 'y': gy, 'z': 0}}}]})
            await asyncio.sleep(0.5)

    async def ticker():
        last_state = None
        while True:
            await asyncio.sleep(0.1)
            await publish('/web/pose', string({'x': robot.x, 'y': robot.y, 'theta': robot.theta, 'stamp': time.time()}))
            await publish('/odom', {'pose': {'pose': {'position': {'x': robot.x, 'y': robot.y}}},
                                    'twist': {'twist': {'linear': {'x': robot.v}, 'angular': {'z': robot.w}}}})
            state = robot.drive_state()
            if state != last_state:
                last_state = state
                await publish('/drive/state', string(state))

    tick = asyncio.create_task(ticker())
    try:
        async for raw in ws:
            m = json.loads(raw)
            op = m.get('op')
            if op == 'subscribe':
                subs.add(m['topic'])
                if m['topic'] == '/web/alignment':
                    await publish('/web/alignment', string({'scale': 1, 'theta_rad': 0, 'tx_m': 0, 'ty_m': 0, 'aligned': False}))
                if m['topic'] == '/drive/state':
                    await publish('/drive/state', string(robot.drive_state()))
            elif op == 'unsubscribe':
                subs.discard(m['topic'])
            elif op == 'publish' and m['topic'] == '/cmd_vel_teleop':
                msg = m['msg']
                robot.teleop = (msg['linear']['x'], msg['angular']['z'], time.monotonic())
            elif op == 'publish' and m['topic'] == '/initialpose':
                p = m['msg']['pose']['pose']
                robot.x, robot.y = p['position']['x'], p['position']['y']
                robot.theta = 2 * math.atan2(p['orientation']['z'], p['orientation']['w'])
            elif op == 'call_service':
                if m['service'] == '/drive/arm':
                    robot.armed, robot.problem = True, ''
                    values = {'success': True, 'message': 'Enabling the motors.'}
                else:
                    robot.armed, robot.problem, robot.goal = False, 'Stopped by the operator.', None
                    values = {'success': True, 'message': 'Stopped.'}
                await send({'op': 'service_response', 'id': m['id'], 'service': m['service'], 'values': values, 'result': True})
            elif op == 'send_action_goal':
                position = m['args']['pose']['pose']['position']
                robot.goal = (m['id'], position['x'], position['y'])
                asyncio.create_task(run_goal(m['id']))
            elif op == 'cancel_action_goal':
                if robot.goal and robot.goal[0] == m['id']:
                    robot.goal = None
                    await send({'op': 'action_result', 'id': m['id'], 'action': '/navigate_to_pose', 'status': 5,
                                'values': {}, 'result': False})
    except websockets.ConnectionClosed:
        pass
    finally:
        tick.cancel()


async def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--port', type=int, default=9090)
    args = parser.parse_args()
    robot = FakeRobot()

    async def physics():
        while True:
            await asyncio.sleep(0.05)
            robot.step(0.05)

    asyncio.create_task(physics())
    async with websockets.serve(lambda ws: serve(ws, robot), 'localhost', args.port):
        print(f'fake rosbridge on ws://localhost:{args.port}', flush=True)
        await asyncio.Future()


if __name__ == '__main__':
    asyncio.run(main())
