"""A small rosbridge client: the same protocol the control room uses (src/robot/ros/Rosbridge.ts).

rosbridge runs on the robot (robot.launch.py) and lets anything that speaks
JSON over a WebSocket read ROS topics, call services and send action goals.
https://github.com/RobotWebTools/rosbridge_suite/blob/ros2/ROSBRIDGE_PROTOCOL.md
"""

import itertools
import json
import sys
import threading
import time

from ws_client import WebSocket


class Rosbridge:
    def __init__(self, url):
        self.url = url
        self.ws = None
        self.latest = {}            # topic -> last message
        self.received = {}          # topic -> time.time() it arrived
        self.replies = {}           # service call id -> [event, reply]
        self.on_action = None       # called with (op, goal_id, message) for action feedback/results
        self.ids = itertools.count(1)
        self.advertised = {}        # topic -> type we publish on it
        self.changed = threading.Condition()

    @property
    def connected(self):
        return self.ws is not None

    def connect(self, subscriptions):
        """Open the connection and subscribe to {topic: type}."""
        try:
            self.ws = WebSocket(self.url)
        except OSError as e:
            raise ConnectionError(f"can't reach Posty at {self.url} ({e}). Is the robot "
                                  '(or tools/fake_rosbridge.py) running?') from None
        threading.Thread(target=self._read_forever, args=(self.ws,), daemon=True).start()
        for topic, msg_type in subscriptions.items():
            self._send(op='subscribe', topic=topic, type=msg_type, queue_length=1)
        for topic, msg_type in self.advertised.items():  # again after a reconnect
            self._send(op='advertise', topic=topic, type=msg_type)

    def advertise(self, topic, msg_type):
        """Say we will publish on a topic (rosbridge creates the ROS publisher now, not on the first message)."""
        if self.advertised.get(topic) != msg_type:
            self.advertised[topic] = msg_type
            if self.ws:
                self._send(op='advertise', topic=topic, type=msg_type)

    def publish(self, topic, msg_type, msg):
        self.advertise(topic, msg_type)
        self._send(op='publish', topic=topic, msg=msg)

    def close(self):
        if self.ws:
            self.ws.close()
            self.ws = None

    def _send(self, **message):
        if not self.ws:
            raise ConnectionError('not connected to Posty')
        self.ws.send(json.dumps(message))

    def _read_forever(self, ws):
        try:
            while True:
                self._dispatch(json.loads(ws.receive()))  # json accepts rosbridge's bare NaN/Infinity
        except (ConnectionError, OSError, ValueError) as e:
            print(f'rosbridge: connection ended ({e})', file=sys.stderr)
        with self.changed:
            if self.ws is ws:
                self.ws = None
            for event, _ in self.replies.values():
                event.set()  # wake any waiting service call; it will see no reply
            self.changed.notify_all()

    def _dispatch(self, m):
        op = m.get('op')
        if op == 'publish':
            with self.changed:
                self.latest[m['topic']] = m['msg']
                self.received[m['topic']] = time.time()
                self.changed.notify_all()
        elif op == 'service_response' and m.get('id') in self.replies:
            event, reply = self.replies[m['id']]
            reply.append(m)
            event.set()
        elif op in ('action_feedback', 'action_result') and self.on_action:
            self.on_action(op, m.get('id'), m)

    def wait_for(self, topic, timeout_s):
        """The latest message on a subscribed topic, waiting up to timeout_s for the first one."""
        with self.changed:
            self.changed.wait_for(lambda: topic in self.latest or not self.ws, timeout_s)
            return self.latest.get(topic)

    def wait_for_newer(self, topic, after, timeout_s):
        """The first message on a topic that arrives after time `after` (time.time()), or the latest after timeout_s."""
        with self.changed:
            self.changed.wait_for(lambda: self.received.get(topic, 0) > after or not self.ws, timeout_s)
            return self.latest.get(topic)

    def call_service(self, service, srv_type, timeout_s=5.0):
        call_id = f'call:{next(self.ids)}'
        event, reply = threading.Event(), []
        self.replies[call_id] = (event, reply)
        try:
            self._send(op='call_service', id=call_id, service=service, type=srv_type, args={})
            event.wait(timeout_s)
        finally:
            del self.replies[call_id]
        if not reply:
            raise TimeoutError(f'Posty did not answer {service}')
        if reply[0].get('result') is False:
            raise RuntimeError(f'{service} failed: {reply[0].get("values")}')
        return reply[0].get('values') or {}

    def send_action_goal(self, action, action_type, args):
        goal_id = f'goal:{next(self.ids)}'
        self._send(op='send_action_goal', id=goal_id, action=action, action_type=action_type,
                   args=args, feedback=True)
        return goal_id

    def cancel_action_goal(self, action, goal_id):
        self._send(op='cancel_action_goal', id=goal_id, action=action)
