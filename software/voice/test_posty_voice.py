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

import glance
from context import ScreenContext, is_deictic
from mcp_stdio import Server, Tool
from places import HOME, Alignment, Places, normalize
from posty import Posty
from posty_voice import HOOK_TRANSCRIPT, tools
from rosbridge import Rosbridge

HERE = Path(__file__).resolve().parent
FAKE_ROBOT = HERE.parent / 'frontend' / 'tools' / 'fake_rosbridge.py'
MANIFEST = HERE / 'voiceos.integration.json'
ROOM_A = Places().points['room_a']


def screen(**data):
    """A /web/context message from the control room, as it arrived just now."""
    return ScreenContext(data, received=time.time())


class ScreenContextTest(unittest.TestCase):
    places = Places()

    def test_knows_when_people_mean_the_pointer(self):
        for said in ['there', 'over there', 'here', 'this room', 'that one', "where I'm pointing", 'it there',
                     'the spot I picked', 'where my cursor is', 'Posty, go there']:
            self.assertTrue(is_deictic(said), said)
        for said in ['room B', 'the atrium', 'home', 'hall c', '']:
            self.assertFalse(is_deictic(said), said)

    def test_sentences_with_no_place_but_a_pointer_word(self):
        posty = Posty('ws://unused')
        posty.go_there = lambda target='pointer': {'went': 'there'}
        for said in ['come here', 'move there', 'drive to this point', 'go to the room I am hovering', 'over to that one']:
            self.assertEqual(posty.deliver_to(said), {'went': 'there'}, said)
        self.assertEqual(self.places.named_in('take this to room b please'), 'room_b')
        self.assertIsNone(self.places.named_in('come here'))

    def test_pointer_on_a_room_means_that_room(self):
        x, y = ROOM_A
        spot = screen(cursor={'x': x + 0.5, 'y': y, 'idle_s': 1}).target(self.places)
        self.assertTrue(spot.is_place)
        self.assertEqual(spot.name, 'Room A')
        self.assertEqual(spot.how, 'pointer')

    def test_pointer_on_open_floor_is_a_spot_near_a_room(self):
        x, y = ROOM_A
        spot = screen(cursor={'x': x + 4.0, 'y': y + 3.0, 'idle_s': 0}).target(self.places)
        self.assertFalse(spot.is_place)
        self.assertIn('the spot you pointed at near', spot.name)

    def test_label_the_page_gave_wins(self):
        spot = screen(cursor={'x': 0, 'y': 0, 'place': 'Hall C', 'idle_s': 0}).target(self.places)
        self.assertEqual(spot.name, 'Hall C')

    def test_an_old_pointer_falls_back_to_the_picked_trip(self):
        x, y = ROOM_A
        s = screen(cursor={'x': 1, 'y': 1, 'idle_s': 600}, picked={'x': x, 'y': y, 'label': 'Room A'})
        self.assertEqual(s.target(self.places).how, 'picked')
        self.assertEqual(s.target(self.places, prefer='picked').name, 'Room A')

    def test_nothing_to_point_at(self):
        with self.assertRaises(ValueError) as e:
            ScreenContext().target(self.places)
        self.assertIn("can't see the control room", str(e.exception))
        with self.assertRaises(ValueError) as e:
            screen(page='control').target(self.places)
        self.assertIn('Point at a spot', str(e.exception))
        stale = ScreenContext({'cursor': {'x': 1, 'y': 1}}, received=time.time() - 60)
        self.assertFalse(stale.open)

    def test_describes_the_screen(self):
        x, y = ROOM_A
        text = screen(cursor={'x': x, 'y': y, 'idle_s': 0}, picked={'x': 0, 'y': 0, 'label': 'Hall D'},
                      panel='drive').describe(self.places)
        self.assertIn('pointing at Room A', text)
        self.assertIn('trip to Hall D is picked', text)
        self.assertIn('remote-control', text)


class GlanceTest(unittest.TestCase):
    def test_cards_stay_inside_voiceos_limits(self):
        posty = Posty('ws://unused')
        for result in [posty._trip_result('Room B', 12.0), posty.destinations(),
                       posty._trip_result('the spot you pointed at near a very long room name indeed', 300)]:
            blocks = result[glance.GLANCE]['blocks']
            self.assertTrue(1 <= len(blocks) <= 3)
            self.assertLess(len(json.dumps(result[glance.GLANCE])), 32000)
            for b in blocks:
                if b['type'] == 'header':
                    self.assertLessEqual(len(b['title']), 60)
                if b['type'] == 'list':
                    self.assertLessEqual(len(b['rows']), 6)
                if b['type'] == 'stats':
                    self.assertLessEqual(len(b['items']), 3)
                    self.assertTrue(all(len(i['value']) <= 20 for i in b['items']))


class TranscriptHookTest(unittest.TestCase):
    def posty_seeing(self, **data):
        posty = Posty('ws://unused')
        posty.ros.latest['/web/context'] = {'data': json.dumps(data)}
        posty.ros.received['/web/context'] = time.time()
        return posty

    def test_tells_the_agent_what_is_under_the_mouse(self):
        x, y = ROOM_A
        posty = self.posty_seeing(cursor={'x': x, 'y': y, 'idle_s': 0})
        out = posty.hook_transcript(transcript='Posty, take this there', frontmostApp='com.google.Chrome')
        self.assertIn('pointing at Room A', out['additionalContext'])
        self.assertIn('send_posty_there', out['additionalContext'])

    def test_leaves_other_speech_alone(self):
        posty = self.posty_seeing(cursor={'x': 0, 'y': 0, 'idle_s': 0})
        self.assertEqual(posty.hook_transcript(transcript='what is the weather tomorrow'), {})
        self.assertEqual(Posty('ws://unused').hook_transcript(transcript='Posty go there'), {})  # no control room

    def test_is_an_mcp_tool_that_never_errors(self):
        server = Server('t', '1', tools(Posty('ws://unused')))
        result = server.call(HOOK_TRANSCRIPT, {'transcript': 'Posty go there', 'frontmostApp': None})
        self.assertFalse(result['isError'])
        self.assertEqual(json.loads(result['content'][0]['text']), {})


class ManifestTest(unittest.TestCase):
    manifest = json.loads(MANIFEST.read_text())

    def test_tools_match_the_server(self):
        served = {t.name: t for t in tools(Posty('ws://unused')) if not t.name.startswith('voiceos_hook_')}
        declared = {t['name']: t for t in self.manifest['tools']}
        self.assertEqual(set(declared), set(served))
        for name, tool in declared.items():
            self.assertEqual(set(tool['inputSchema'].get('properties', {})),
                             set(served[name].schema()['inputSchema']['properties']), name)

    def test_follows_the_voiceos_rules(self):
        m = self.manifest
        self.assertRegex(m['id'], r'^[a-z0-9]+(\.[a-z0-9-]+)+$')
        self.assertLessEqual(len(m['summary']), 140)
        self.assertLessEqual(len(m['asr']['vocabulary']), 50)
        self.assertLessEqual(len(m['intents']), 30)
        kinds = {p['kind'] for p in m['permissions']}
        if m.get('hooks'):
            self.assertIn('transcript', kinds)
        names = {t['name'] for t in m['tools']}
        for intent in m['intents']:
            self.assertIn(intent['tool'], names)
            for text in intent['utterances']['en']:
                for slot in __import__('re').findall(r'{(\w+)}', text):
                    self.assertIn(slot, intent.get('slots', {}), text)
        for tool in m['tools']:
            card = tool.get('confirmation')
            read_only = tool.get('annotations', {}).get('readOnlyHint')
            # stopping is the one action that must never wait for a click
            should_confirm = not read_only and tool['name'] != 'stop_posty'
            self.assertEqual(bool(card), should_confirm, f"{tool['name']}: acting tools confirm, reads and stop don't")
            if not card:
                continue
            text = json.dumps(card)
            for bound in __import__('re').findall(r'{{(\w+)}}', text):
                self.assertIn(bound, tool['inputSchema']['properties'], tool['name'])
            roles = [i['role'] for f in card['root'].get('footer', []) for i in f.get('items', [])]
            self.assertEqual(sorted(roles), ['cancel', 'confirm'], tool['name'])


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

    def test_lists_the_voice_commands(self):
        names = {t['name'] for t in self.voice.request('tools/list')['result']['tools']}
        self.assertEqual(names, {'deliver_to', 'send_posty_there', 'what_am_i_pointing_at', 'where_is_posty',
                                 'stop_posty', 'send_posty_home', 'list_destinations', HOOK_TRANSCRIPT})

    def point_at(self, x, y, **more):
        """What the control room does while the mouse is over the map."""
        self.operator.publish('/web/context', 'std_msgs/msg/String', {'data': json.dumps(
            {'page': 'control', 'panel': 'deliver', 'cursor': {'x': x, 'y': y, 'idle_s': 0.2}, **more})})
        time.sleep(0.3)  # the control room repeats it every second; once more covers the voice side connecting
        self.operator.publish('/web/context', 'std_msgs/msg/String', {'data': json.dumps(
            {'page': 'control', 'panel': 'deliver', 'cursor': {'x': x, 'y': y, 'idle_s': 0.5}, **more})})
        time.sleep(0.3)

    def test_go_there_drives_to_what_the_mouse_is_on(self):
        self.operator.call_service('/drive/arm', 'std_srvs/srv/Trigger')
        start = self.robot_xy()
        self.point_at(*ROOM_A)
        seen, _ = self.voice.tool('what_am_i_pointing_at')
        self.assertIn('Room A', seen['message'])
        reply, failed = self.voice.tool('send_posty_there')
        self.assertFalse(failed, reply)
        self.assertEqual(reply['destination'], 'Room A')
        self.assertIn(glance.GLANCE, reply)
        time.sleep(1.5)
        self.assertLess(math.dist(self.robot_xy(), ROOM_A), math.dist(start, ROOM_A) - 0.3)
        event = self.heard('send_posty_there')
        self.assertEqual(event['pointed'], 'pointer')

    def test_deliver_to_there_uses_the_pointer_too(self):
        self.operator.call_service('/drive/arm', 'std_srvs/srv/Trigger')
        self.point_at(*ROOM_A)
        reply, failed = self.voice.tool('deliver_to', destination='over there')
        self.assertFalse(failed, reply)
        self.assertEqual(reply['destination'], 'Room A')

    def test_go_there_without_the_control_room(self):
        message, failed = self.voice.tool('send_posty_there')
        self.assertTrue(failed)
        self.assertIn('control room', message)

    def test_send_it_sends_the_picked_trip(self):
        self.operator.call_service('/drive/arm', 'std_srvs/srv/Trigger')
        self.point_at(0.0, 0.0, picked={'x': ROOM_A[0], 'y': ROOM_A[1], 'label': 'Room A'})
        reply, failed = self.voice.tool('send_posty_there', target='picked')
        self.assertFalse(failed, reply)
        self.assertEqual(reply['destination'], 'Room A')

    def test_the_hook_answers_over_mcp(self):
        self.point_at(*ROOM_A)
        self.voice.tool('where_is_posty')  # make sure the voice side is connected and has the context
        out, failed = self.voice.tool(HOOK_TRANSCRIPT, transcript='Posty take this there')
        self.assertFalse(failed)
        self.assertIn('Room A', out['additionalContext'])

    def test_the_control_room_can_see_voiceos_is_connected(self):
        watcher = Rosbridge(self.url)
        watcher.connect({'/web/voiceos': 'std_msgs/msg/String'})
        try:
            msg = watcher.wait_for('/web/voiceos', 6.0)
            self.assertIsNotNone(msg, 'no /web/voiceos heartbeat')
            presence = json.loads(msg['data'])
            self.assertTrue(presence['online'])
            self.assertIn('send_posty_there', presence['tools'])
        finally:
            watcher.close()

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
