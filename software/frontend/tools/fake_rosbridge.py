#!/usr/bin/env python3
"""A pretend robot behind a rosbridge-compatible websocket, for working on the control room without the Pi.

It speaks the same topics, services and action as software/slam/hotelbot_slam's
robot.launch.py (see src/robot/RosbridgeRobotClient.ts): motors start off and
must be turned on, remote control drives it, Nav2 goals drive it in a straight
line, and /initialpose moves it. No walls and no lidar, but there is one
invisible box 2 m behind the dock (BOX), out of the way of every room's
route: the pretend collision check slows the robot near it and stops it 15 cm
short, and says so on /teleop_collision_state and /nav_collision_state like
Nav2's Collision Monitor. Reverse straight back from the dock to see it. Anything a client
publishes on another topic (e.g. /web/voice from software/voice) reaches every client subscribed
to it, like a real ROS topic. It also serves a test-card
webcam stream where web_video_server would (http://localhost:8080/stream), so
the camera tab can be checked too (needs Pillow; skipped without it). It sends
software/map/eng_lg.pgm as its SLAM map on /map (or any saved map: --map map.yaml), and keeps landmarks saved from
the control room (/web/landmark_edit -> /web/landmarks) in memory, the same way
web_bridge does on the robot.

    pip install websockets pillow
    python3 tools/fake_rosbridge.py            # ws://localhost:9090, camera on :8080
    npm run dev, then open http://localhost:5173/control?robot=ws://localhost:9090
"""

import argparse
import asyncio
import importlib.util
import io
import json
import math
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import websockets

DOCK = (6.47, 16.88)
BOX = (DOCK[0] - 2.0, DOCK[1])  # an invisible 30 cm box behind the dock (every room is east of it), map meters
BOX_HALF = 0.15
HALF_WIDTH = 0.28   # collision_monitor.yaml MarginStop.forward, half its width
STOP_REACH = 0.385  # ... and how far ahead of the axle it reaches
SLOW_REACH = 1.0    # roughly where FootprintApproach starts slowing at teleop speeds
TRACK_WIDTH = 0.46  # robot.yaml track_width_m, for the wheel speeds on /web/velocity
# nav2_msgs/CollisionMonitorState action_type
NONE, STOP, APPROACH = 0, 1, 3

REPO = Path(__file__).resolve().parents[3]
MAP_YAML = REPO / 'software' / 'map' / 'eng_lg.yaml'  # --map picks another, e.g. a saved SLAM map


def read_map_yaml(path):
    """image, resolution and origin from a map_server map.yaml (flat keys only, so no PyYAML needed)."""
    info = {}
    for line in Path(path).read_text().splitlines():
        key, _, value = line.partition(':')
        info[key.strip()] = value.split('#')[0].strip()
    origin = [float(v) for v in info.get('origin', '[0, 0, 0]').strip('[]').split(',')]
    image = Path(path).parent / info['image']
    return image, float(info['resolution']), origin


def load_landmarks_module():
    path = REPO / 'software' / 'slam' / 'hotelbot_slam' / 'hotelbot_slam' / 'web' / 'landmarks.py'
    spec = importlib.util.spec_from_file_location('fake_landmarks', path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


LANDMARKS = load_landmarks_module().Landmarks('')  # in memory: gone when the fake robot stops


def occupancy_grid():
    """eng_lg.pgm as a nav_msgs/OccupancyGrid, the way map_server would publish it."""
    image, resolution, origin = read_map_yaml(MAP_YAML)
    raw = image.read_bytes()
    fields, offset = [], 0
    while len(fields) < 4:  # P5, width, height, maxval
        while raw[offset:offset + 1].isspace():
            offset += 1
        end = offset
        while not raw[end:end + 1].isspace():
            end += 1
        fields.append(raw[offset:end])
        offset = end
    width, height = int(fields[1]), int(fields[2])
    pixels = raw[offset + 1:offset + 1 + width * height]
    value = {0: 100, 254: 0}
    rows = [pixels[r * width:(r + 1) * width] for r in range(height)][::-1]  # ROS row 0 is the bottom
    data = [value.get(px, -1) for row in rows for px in row]
    return {'header': {'frame_id': 'map'},
            'info': {'width': width, 'height': height, 'resolution': resolution,
                     'origin': {'position': {'x': origin[0], 'y': origin[1], 'z': 0.0}}},
            'data': data}


MAP = None

CLIENTS = {}  # websocket -> the topics it subscribes to, so one client's publish reaches the others


class FakeRobot:
    def __init__(self):
        self.x, self.y, self.theta = DOCK[0], DOCK[1], 0.0
        self.v = self.w = 0.0
        self.distance = 0.0  # meters driven, forward or back, like /web/velocity's distance_m
        self.armed = False
        self.problem = ''
        self.teleop = (0.0, 0.0, 0.0)  # v, w, time
        self.goal = None               # (id, x, y)
        self.source = 'idle'
        self.collision = {'teleop': (NONE, ''), 'nav': (NONE, '')}

    def check(self, v):
        """Pretend Collision Monitor: how much of speed v is allowed, and the state it reports."""
        if v == 0:
            return v, (NONE, '')
        c, s = math.cos(self.theta), math.sin(self.theta)
        bx, by = BOX[0] - self.x, BOX[1] - self.y
        ahead, side = bx * c + by * s, -bx * s + by * c
        if v < 0:
            ahead = -ahead
        gap = ahead - BOX_HALF
        if abs(side) > HALF_WIDTH + BOX_HALF or ahead < 0:
            return v, (NONE, '')
        if gap <= STOP_REACH:
            return 0.0, (STOP, 'MarginStop')
        if gap <= SLOW_REACH:
            return v * 0.5, (APPROACH, 'FootprintApproach')
        return v, (NONE, '')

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
        if self.source != 'idle':
            v, self.collision[self.source] = self.check(v)
        self.theta = math.remainder(self.theta + w * dt, math.tau)
        self.x += v * math.cos(self.theta) * dt
        self.y += v * math.sin(self.theta) * dt
        self.v, self.w = v, w
        self.distance += abs(v) * dt

    def velocity(self):
        """Like esp32_bridge's /web/velocity (docs/velocity.md). Always valid: the fake ESP32 never faults."""
        left, right = self.v - self.w * TRACK_WIDTH / 2, self.v + self.w * TRACK_WIDTH / 2
        return {'valid': True, 'reason': None, 'linear_mps': round(self.v, 3), 'angular_radps': round(self.w, 3),
                'left_mps': round(left, 3), 'right_mps': round(right, 3), 'distance_m': round(self.distance, 2),
                'window_s': 0.4, 'stamp': time.time()}

    def drive_state(self):
        return {'connected': True, 'feedback': True, 'armed': self.armed, 'arming': False, 'ready': True,
                'faults': [], 'problem': self.problem, 'source': self.source}


async def relay(topic, msg):
    """A topic the fake robot doesn't handle itself: pass it on to whoever subscribes."""
    for client, topics in list(CLIENTS.items()):
        if topic in topics:
            try:
                await client.send(json.dumps({'op': 'publish', 'topic': topic, 'msg': msg}))
            except websockets.ConnectionClosed:
                pass


async def serve(ws, robot):
    subs = set()
    CLIENTS[ws] = subs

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
        last_collision = {}
        while True:
            await asyncio.sleep(0.1)
            await publish('/web/pose', string({'x': robot.x, 'y': robot.y, 'theta': robot.theta, 'stamp': time.time()}))
            await publish('/odom', {'pose': {'pose': {'position': {'x': robot.x, 'y': robot.y}}},
                                    'twist': {'twist': {'linear': {'x': robot.v}, 'angular': {'z': robot.w}}}})
            await publish('/web/velocity', string(robot.velocity()))
            state = robot.drive_state()
            if state != last_state:
                last_state = state
                await publish('/drive/state', string(state))
            # like Nav2, only when the action changes
            for source, (action, zone) in robot.collision.items():
                if last_collision.get(source) != (action, zone):
                    last_collision[source] = (action, zone)
                    await publish(f'/{source}_collision_state', {'action_type': action, 'polygon_name': zone})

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
                if m['topic'] == '/map':
                    global MAP
                    MAP = MAP or occupancy_grid()
                    await publish('/map', MAP)
                if m['topic'] == '/web/landmarks':
                    await publish('/web/landmarks', string(json.loads(LANDMARKS.json())))
            elif op == 'unsubscribe':
                subs.discard(m['topic'])
            elif op == 'publish' and m['topic'] == '/cmd_vel_teleop':
                msg = m['msg']
                robot.teleop = (msg['linear']['x'], msg['angular']['z'], time.monotonic())
            elif op == 'publish' and m['topic'] == '/initialpose':
                p = m['msg']['pose']['pose']
                robot.x, robot.y = p['position']['x'], p['position']['y']
                robot.theta = 2 * math.atan2(p['orientation']['z'], p['orientation']['w'])
            elif op == 'publish' and m['topic'] == '/web/landmark_edit':
                try:
                    print('landmarks:', LANDMARKS.edit(m['msg']['data']), flush=True)
                    await relay('/web/landmarks', string(json.loads(LANDMARKS.json())))
                except ValueError as e:
                    print('landmark edit refused:', e, flush=True)
            elif op == 'publish':
                await relay(m['topic'], m['msg'])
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
        CLIENTS.pop(ws, None)
        tick.cancel()


def camera_frame(robot):
    """A test card: what the robot is doing, so you can tell the stream is live."""
    from PIL import Image, ImageDraw
    img = Image.new('RGB', (640, 360), (40, 52, 80))
    d = ImageDraw.Draw(img)
    t = time.time()
    for i in range(8):  # moving stripes
        x = int((t * 120 + i * 90) % 720) - 40
        d.rectangle([x, 300, x + 40, 360], fill=(214, 69, 52) if i % 2 else (251, 247, 238))
    d.text((24, 24), 'FAKE POSTY-CAM', fill=(255, 227, 110))
    d.text((24, 60), time.strftime('%H:%M:%S'), fill=(251, 247, 238))
    d.text((24, 96), f'x {robot.x:.2f}  y {robot.y:.2f}  speed {robot.v:.2f} m/s', fill=(251, 247, 238))
    d.text((24, 132), 'motors ' + ('ON' if robot.armed else 'off'), fill=(251, 247, 238))
    out = io.BytesIO()
    img.save(out, 'JPEG', quality=70)
    return out.getvalue()


def serve_camera(robot, port):
    if importlib.util.find_spec('PIL') is None:
        print('no Pillow: skipping the fake camera stream (pip install pillow)', flush=True)
        return

    class Stream(BaseHTTPRequestHandler):
        def log_message(self, *_args):
            pass

        def do_GET(self):
            if self.path == '/':
                # like web_video_server's topic list, which the camera feed uses to check the Pi is up
                body = b'<html><body><ul><li>/image_raw</li></ul></body></html>'
                self.send_response(200)
                self.send_header('Content-Type', 'text/html')
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            if not self.path.startswith('/stream'):
                self.send_error(404)
                return
            self.send_response(200)
            self.send_header('Content-Type', 'multipart/x-mixed-replace;boundary=frame')
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            try:
                while True:
                    jpeg = camera_frame(robot)
                    self.wfile.write(b'--frame\r\nContent-Type: image/jpeg\r\nContent-Length: '
                                     + str(len(jpeg)).encode() + b'\r\n\r\n' + jpeg + b'\r\n')
                    time.sleep(1 / 10)
            except (BrokenPipeError, ConnectionResetError):
                pass

    server = ThreadingHTTPServer(('localhost', port), Stream)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    print(f'fake camera on http://localhost:{port}/stream?topic=/image_raw', flush=True)


async def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--port', type=int, default=9090)
    parser.add_argument('--camera-port', type=int, default=8080, help='0 turns the fake camera off')
    parser.add_argument('--map', help='map.yaml to send on /map, e.g. a saved SLAM map '
                                      '(default: software/map/eng_lg.yaml)')
    args = parser.parse_args()
    global MAP_YAML
    if args.map:
        MAP_YAML = Path(args.map).expanduser().resolve()
    robot = FakeRobot()
    if args.map:  # start where mapping started, the saved map's (0, 0)
        robot.x, robot.y = 0.0, 0.0
        print(f'sending {MAP_YAML} on /map', flush=True)
    if args.camera_port:
        serve_camera(robot, args.camera_port)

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
