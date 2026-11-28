"""Tests for the VoiceOS integration. Run:  py -3 -m unittest -v   (from software/voice)

The end-to-end tests start the control room's fake robot (software/frontend/tools/
fake_rosbridge.py, needs `websockets`), then run posty_voice.py exactly the way
VoiceOS does, as a subprocess speaking MCP over stdin/stdout.
"""

import json
import math
import socket
import subprocess
import sys
import time
import unittest
from pathlib import Path

from mcp_stdio import Server, Tool
from places import HOME, Alignment, Places, normalize
from rosbridge import Rosbridge

HERE = Path(__file__).resolve().parent
FAKE_ROBOT = HERE.parent / 'frontend' / 'tools' / 'fake_rosbridge.py'


class PlacesTest(unittest.TestCase):
    places = Places()

    def test_understands_how_people_say_places(self):
        for said, key in [('room B', 'room_b'), ('Room B.', 'room_b'), ('the atrium', 'atrium'),
                          ('room bee', 'room_b'), ('Hall C', 'hall_c'), ('home', HOME),
                          ('the north lobby', 'north_lobby'), ('south corridor', 'south_corridor'),
                          ('room_e', 'room_e'), ('rom f', 'room_f')]:
            self.assertEqual(self.places.find(said), key, said)

    def test_unknown_place_lists_the_options(self):
        with self.assertRaises(ValueError) as e:
            self.places.find('the moon')
        self.assertIn('Room B', str(e.exception))

    def test_normalize(self):
        self.assertEqual(normalize('Posty, take it to the Room B!'), 'take it room b')

    def test_alignment_round_trip(self):
        a = Alignment(scale=0.98, theta_rad=0.7, tx_m=-3.0, ty_m=12.5)
        x, y = a.to_plan(*a.to_map(42.0, 17.0))
        self.assertAlmostEqual(x, 42.0)
        self.assertAlmostEqual(y, 17.0)

    def test_nearest(self):
        key, off = self.places.nearest(19.0, 21.0)
        self.assertEqual(key, 'room_b')
        self.assertLess(off, 1.0)


class McpServerTest(unittest.TestCase):
    server = Server('t', '1', [Tool('echo', 'Echo.', lambda text: {'said': text}, {'text': 'what to say'}),
                               Tool('boom', 'Fails.', lambda: 1 / 0)])

    def test_handshake_and_listing(self):
        init = self.server.handle({'jsonrpc': '2.0', 'id': 1, 'method': 'initialize',
                                   'params': {'protocolVersion': '2025-03-26'}})
        self.assertEqual(init['result']['protocolVersion'], '2025-03-26')
        self.assertIn('tools', init['result']['capabilities'])
        self.assertIsNone(self.server.handle({'jsonrpc': '2.0', 'method': 'notifications/initialized'}))
        tools = self.server.handle({'jsonrpc': '2.0', 'id': 2, 'method': 'tools/list'})['result']['tools']
        echo = next(t for t in tools if t['name'] == 'echo')
        self.assertEqual(echo['inputSchema']['required'], ['text'])

    def test_call_and_errors(self):
        ok = self.server.call('echo', {'text': 'hi'})
        self.assertEqual(json.loads(ok['content'][0]['text']), {'said': 'hi'})
        self.assertFalse(ok['isError'])
        self.assertTrue(self.server.call('boom', {})['isError'])
        self.assertTrue(self.server.call('nope', {})['isError'])
        unknown = self.server.handle({'jsonrpc': '2.0', 'id': 3, 'method': 'resources/list'})
        self.assertEqual(unknown['error']['code'], -32601)

    def test_reports_every_call(self):
        seen = []
        server = Server('t', '1', self.server.tools.values(), on_call=lambda *call: seen.append(call))
        server.call('echo', {'text': 'hi'})
        server.call('boom', {})
        self.assertEqual(seen[0], ('echo', {'text': 'hi'}, '{"said": "hi"}', False))
        self.assertEqual(seen[1][0], 'boom')
        self.assertTrue(seen[1][3])

    def test_a_broken_report_does_not_break_the_call(self):
        def broken(*_):
            raise RuntimeError('nobody listening')
        server = Server('t', '1', self.server.tools.values(), on_call=broken)
        self.assertFalse(server.call('echo', {'text': 'hi'})['isError'])


def free_port():
    with socket.socket() as s:
        s.bind(('localhost', 0))
        return s.getsockname()[1]


class VoiceOsSession:
    """posty_voice.py as VoiceOS runs it: a subprocess we talk MCP to over stdio."""

    def __init__(self, robot_url):
        self.proc = subprocess.Popen([sys.executable, str(HERE / 'posty_voice.py'), '--robot', robot_url],
                                     stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                     text=True)
        self.next_id = 0

    def request(self, method, params=None):
        self.next_id += 1
        self.proc.stdin.write(json.dumps({'jsonrpc': '2.0', 'id': self.next_id, 'method': method,
                                          'params': params or {}}) + '\n')
        self.proc.stdin.flush()
        return json.loads(self.proc.stdout.readline())

    def tool(self, name, **arguments):
        result = self.request('tools/call', {'name': name, 'arguments': arguments})['result']
        text = result['content'][0]['text']
        return (text if result['isError'] else json.loads(text)), result['isError']

    def close(self):
        self.proc.stdin.close()
        self.proc.wait(timeout=10)


@unittest.skipUnless(FAKE_ROBOT.exists(), 'needs software/frontend/tools/fake_rosbridge.py')
class EndToEndTest(unittest.TestCase):
    def setUp(self):
        port = free_port()
        self.url = f'ws://localhost:{port}'
        self.robot = subprocess.Popen([sys.executable, str(FAKE_ROBOT), '--port', str(port), '--camera-port', '0'],
                                      stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        ready = self.robot.stdout.readline()
        if 'fake rosbridge' not in ready:
            self.robot.kill()
            self.skipTest(f'fake robot did not start (pip install websockets?): {ready.strip()}')
        self.voice = VoiceOsSession(self.url)
        self.voice.request('initialize', {'protocolVersion': '2025-06-18', 'capabilities': {},
                                          'clientInfo': {'name': 'test', 'version': '0'}})
        self.operator = Rosbridge(self.url)  # stands in for the person using the control room
        self.operator.connect({'/web/pose': 'std_msgs/msg/String', '/web/voice': 'std_msgs/msg/String'})

    def tearDown(self):
        self.voice.close()
        self.operator.close()
        self.robot.kill()
        self.robot.wait()

    def robot_xy(self):
        time.sleep(0.3)
        pose = json.loads(self.operator.wait_for('/web/pose', 2.0)['data'])
        return pose['x'], pose['y']

    def heard(self, tool, timeout_s=3.0):
        """The control room's view: the latest /web/voice message, once it is about `tool`."""
        deadline = time.time() + timeout_s
        while time.time() < deadline:
            msg = self.operator.wait_for('/web/voice', 0.2)
            event = json.loads(msg['data']) if msg else None
            if event and event['tool'] == tool:
                return event
            time.sleep(0.05)
        self.fail(f'the control room never heard {tool} on /web/voice')

    def test_the_control_room_hears_voice_commands(self):
        self.operator.call_service('/drive/arm', 'std_srvs/srv/Trigger')
        self.voice.tool('deliver_to', destination='room bee')
        event = self.heard('deliver_to')
        self.assertEqual(event['said'], 'room bee')
        self.assertEqual(event['place'], 'Room B')
        self.assertTrue(event['ok'])
        self.assertIn('On my way to Room B', event['reply'])
        self.voice.tool('stop_posty')
        self.assertIn('Stopped', self.heard('stop_posty')['reply'])

    def test_the_control_room_hears_refusals_too(self):
        self.voice.tool('deliver_to', destination='room b')  # motors still off
        event = self.heard('deliver_to')
        self.assertFalse(event['ok'])
        self.assertIn('motors are off', event['reply'])

    def test_lists_five_voice_commands(self):
        names = {t['name'] for t in self.voice.request('tools/list')['result']['tools']}
        self.assertEqual(names, {'deliver_to', 'where_is_posty', 'stop_posty', 'send_posty_home',
                                 'list_destinations'})

    def test_refuses_to_drive_with_the_motors_off(self):
        message, failed = self.voice.tool('deliver_to', destination='room b')
        self.assertTrue(failed)
        self.assertIn('motors are off', message)

    def test_delivers_reports_and_stops(self):
        self.operator.call_service('/drive/arm', 'std_srvs/srv/Trigger')  # a person turns the motors on
        start = self.robot_xy()

        reply, failed = self.voice.tool('deliver_to', destination='Room B')
        self.assertFalse(failed, reply)
        self.assertEqual(reply['destination'], 'Room B')
        time.sleep(2.0)
        moved = self.robot_xy()
        target = Places().points['room_b']
        self.assertLess(math.dist(moved, target), math.dist(start, target) - 0.3, 'robot did not head to room B')

        status, failed = self.voice.tool('where_is_posty')
        self.assertFalse(failed, status)
        self.assertEqual(status['delivering_to'], 'Room B')
        self.assertTrue(status['motors_on'])

        reply, failed = self.voice.tool('stop_posty')
        self.assertFalse(failed, reply)
        stopped = self.robot_xy()
        time.sleep(1.0)
        self.assertLess(math.dist(stopped, self.robot_xy()), 0.05, 'robot kept moving after stop')
        status, _ = self.voice.tool('where_is_posty')
        self.assertFalse(status['motors_on'])

    def test_arrives(self):
        self.operator.call_service('/drive/arm', 'std_srvs/srv/Trigger')
        self.voice.tool('deliver_to', destination='room a')  # about 5 m from the dock
        deadline = time.time() + 30
        while time.time() < deadline:
            status, _ = self.voice.tool('where_is_posty')
            if 'delivered to Room A' in status['message']:
                break
            time.sleep(1.0)
        self.assertIn('delivered to Room A', status['message'])
        self.assertEqual(status['nearest_place'], 'Room A')


if __name__ == '__main__':
    unittest.main()
