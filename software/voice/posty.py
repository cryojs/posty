"""What Posty can do when you talk to it: deliver, report where it is, stop, go home,
and go to whatever you're pointing at in the control room.

Each command does exactly what the control room does for the same button
(src/robot/RosbridgeRobotClient.ts), over the same rosbridge connection:

  deliver / home   Nav2 goal on /navigate_to_pose, in map coordinates
  there            the spot under the mouse (or the trip picked) in the control room, from /web/context
  where            /web/pose (map) -> floor plan -> nearest named place
  stop             cancel our goal + /drive/stop (stops and turns the motors off)

Every command, and Posty's answer, is also published on /web/voice so the
control room can show what was said (the logbook, the "heard" banner). While
VoiceOS has us running, /web/voiceos says so every few seconds, so the control
room can show that VoiceOS is connected.

Voice never turns the motors on. A person does that in the control room, the
same safety rule as everywhere else on the robot.
"""

import json
import math
import threading
import time

import glance
from context import CONTEXT_TOPIC, ScreenContext, is_deictic, mentions_pointer
from places import HOME, LANDMARK, Alignment, Places, spoken
from rosbridge import Rosbridge

NAV_ACTION, NAV_TYPE = '/navigate_to_pose', 'nav2_msgs/action/NavigateToPose'
TRIGGER = 'std_srvs/srv/Trigger'
SUBSCRIPTIONS = {'/web/pose': 'std_msgs/msg/String', '/web/alignment': 'std_msgs/msg/String',
                 '/web/landmarks': 'std_msgs/msg/String',
                 '/drive/state': 'std_msgs/msg/String', CONTEXT_TOPIC: 'std_msgs/msg/String'}
VOICE_TOPIC, PRESENCE_TOPIC, STRING = '/web/voice', '/web/voiceos', 'std_msgs/msg/String'
PRESENCE_EVERY_S = 3.0
MOTORS_RECHECK_S = 0.6  # how long to wait for a fresher /drive/state before saying the motors are off
CRUISE_M_S = 0.4  # roughly Nav2's cruising speed (config/nav2.yaml), for "about 2 min"
SUCCEEDED, CANCELED = 4, 5  # action_msgs/GoalStatus

# words in a transcript that make it worth telling VoiceOS's agent what's on screen
HOOK_WORDS = ('posty', 'postie', 'posti', 'robot', 'deliver', 'there', 'here', 'this', 'that', 'pointing',
              'cursor', 'mouse', 'map', 'send it', 'room', 'hall', 'lobby', 'atrium', 'corridor')


def json_topic(msg):
    """The JSON inside a std_msgs/String message, or None."""
    return json.loads(msg['data']) if msg else None


class Posty:
    def __init__(self, url, places=None):
        self.url = url
        self.ros = Rosbridge(url)
        self.ros.on_action = self._on_action
        self.places = places or Places()
        self.trip = None  # our current/last delivery: {'place', 'goal_id', 'state', 'remaining_m', 'started'}
        self.lock = threading.Lock()
        self.link_lock = threading.Lock()

    # --- connection ---------------------------------------------------------

    def _link(self):
        """Connect on first use, and again after the robot restarts."""
        with self.link_lock:
            if not self.ros.connected:
                self.ros.connect(SUBSCRIPTIONS)
                self.ros.advertise(VOICE_TOPIC, STRING)  # early, so the first command isn't lost
                self.ros.advertise(PRESENCE_TOPIC, STRING)
                self.ros.wait_for('/web/alignment', 1.0)  # latched: arrives right away when it exists
                self.ros.wait_for('/web/landmarks', 1.0)  # latched too
        self._sync_places()
        return self.ros

    def _sync_places(self):
        """Pick up landmarks saved in the control room (or forgotten) since we last looked."""
        msg = self.ros.latest.get('/web/landmarks')
        key = (msg and msg.get('data'), json.dumps(self.ros.latest.get('/web/alignment')))
        if msg and key != self.places.landmark_json:
            self.places.landmark_json = key
            try:
                landmarks = json_topic(msg).get('landmarks', [])
            except (ValueError, AttributeError):
                return
            self.places.set_landmarks(landmarks, self._alignment())

    def _try_link(self):
        """Connect if we can (to learn the landmarks); naming a room still works when we can't."""
        try:
            self._link()
        except (ConnectionError, OSError, TimeoutError):
            pass

    def keep_in_touch(self, tools, stop=None):
        """Background: stay connected, and say on /web/voiceos that VoiceOS is running us.

        Staying connected also keeps /web/context fresh, so the transcript hook
        (500 ms budget) never has to wait for the robot.
        """
        stop = stop or threading.Event()
        started = time.time()
        while not stop.is_set():
            try:
                self._link().publish(PRESENCE_TOPIC, STRING, {'data': json.dumps(
                    {'online': True, 'app': 'VoiceOS', 'tools': tools, 'since': started, 'stamp': time.time()})})
            except (ConnectionError, OSError, TimeoutError):
                pass  # robot not up yet; try again next round
            stop.wait(PRESENCE_EVERY_S)

    def _alignment(self):
        return Alignment(**(json_topic(self.ros.latest.get('/web/alignment')) or {}))

    def _pose_on_plan(self):
        """(x, y) of the robot on the floor plan, or None if it is not localized yet."""
        pose = json_topic(self._link().wait_for('/web/pose', 1.5))
        return self._alignment().to_plan(pose['x'], pose['y']) if pose else None

    def _motors(self):
        return json_topic(self._link().wait_for('/drive/state', 1.5)) or {}

    def screen(self, connect=True):
        """What the control room is showing (see context.py). connect=False never blocks."""
        if connect:
            self._link()
        return ScreenContext.from_message(self.ros.latest.get(CONTEXT_TOPIC), self.ros.received.get(CONTEXT_TOPIC))

    def _on_action(self, op, goal_id, m):
        with self.lock:
            if not self.trip or self.trip['goal_id'] != goal_id:
                return
            if op == 'action_feedback':
                self.trip['remaining_m'] = (m.get('values') or {}).get('distance_remaining')
            else:
                status = m.get('status')
                self.trip['state'] = {SUCCEEDED: 'arrived', CANCELED: 'cancelled'}.get(status, 'failed')

    def announce(self, tool, arguments, reply, failed):
        """Tell the control room what was asked and what Posty said back (on /web/voice).

        reply is the tool's result as JSON, or the error read back to the user.
        Best effort: if the robot can't be reached, there's nobody to tell.
        """
        if tool.startswith('voiceos_hook_'):
            return  # VoiceOS's own plumbing, not something anyone said to Posty
        result = {}
        if not failed:
            try:
                result = json.loads(reply)
            except ValueError:
                pass
        event = {'tool': tool, 'said': arguments.get('destination') or arguments.get('target'), 'ok': not failed,
                 'reply': result.get('message', reply) if not failed else reply,
                 'place': result.get('destination'), 'via': 'voiceos', 'stamp': time.time()}
        if result.get('pointed'):
            event['pointed'] = result['pointed']
        try:
            self._link().publish(VOICE_TOPIC, STRING, {'data': json.dumps(event)})
        except (ConnectionError, OSError):
            pass

    # --- commands -----------------------------------------------------------

    def _check_motors(self):
        if not self._motors().get('armed'):
            # we stay connected, so this may be from before someone pressed "turn on" a moment ago:
            # give the drive a moment to say otherwise before refusing
            fresh = self.ros.wait_for_newer('/drive/state', time.time(), MOTORS_RECHECK_S)
            if (json_topic(fresh) or {}).get('armed'):
                return
            raise RuntimeError("Posty's motors are off. Someone has to turn them on in the control "
                               'room first, then ask again.')

    def _drive(self, gx, gy, name):
        """Nav2 goal to a floor-plan point. Returns the distance in meters."""
        here = self._pose_on_plan() or (gx, gy)
        heading = math.atan2(gy - here[1], gx - here[0])  # arrive facing the way it drove, like the control room
        alignment = self._alignment()
        mx, my = alignment.to_map(gx, gy)
        yaw = heading + alignment.theta
        with self.lock:
            if self.trip and self.trip['state'] == 'driving':
                self.ros.cancel_action_goal(NAV_ACTION, self.trip['goal_id'])
            goal_id = self.ros.send_action_goal(NAV_ACTION, NAV_TYPE, {
                'pose': {'header': {'frame_id': 'map'},
                         'pose': {'position': {'x': mx, 'y': my, 'z': 0.0},
                                  'orientation': {'x': 0.0, 'y': 0.0, 'z': math.sin(yaw / 2),
                                                  'w': math.cos(yaw / 2)}}},
                'behavior_tree': ''})
            distance = math.dist(here, (gx, gy))
            self.trip = {'place': name, 'goal_id': goal_id, 'state': 'driving', 'remaining_m': distance,
                         'started': time.time()}
        return distance

    @staticmethod
    def _trip_result(name, distance, pointed=None):
        seconds = distance / CRUISE_M_S
        eta = f'{max(1, round(seconds / 60))} min' if seconds >= 45 else f'{max(5, round(seconds))} s'
        result = {'message': f'On my way to {name}, about {distance:.0f} m away.', 'destination': name,
                  'distance_m': round(distance, 1)}
        if pointed:
            result['pointed'] = pointed
        result.update(glance.card(glance.header(f'Posty → {name}', 'on the way', icon='pin'),
                                  glance.stats(('distance', f'{distance:.0f} m'), ('about', eta),
                                               ('motors', 'on', 'good'))))
        return result

    def deliver_to(self, destination, label=None):
        self._try_link()
        # "there", "this room", or a sentence with "here"/"that"/"cursor" and no place in it: the pointer
        if is_deictic(destination) or (mentions_pointer(destination) and not self.places.named_in(destination)):
            return self.go_there()
        key = self.places.find(destination)
        name = label or spoken(key)
        self._check_motors()
        gx, gy = self.places.points[key]
        return self._trip_result(name, self._drive(gx, gy, name))

    def go_there(self, target='pointer'):
        """Drive to what the person is pointing at on the control-room map, or the trip they picked."""
        picked = str(target or '').lower().strip() in ('picked', 'selected', 'clicked', 'it', 'trip')
        spot = self.screen().target(self.places, prefer='picked' if picked else 'pointer')
        self._check_motors()
        gx, gy = self.places.points[spot.place_key] if spot.is_place else (spot.x, spot.y)
        return self._trip_result(spot.name, self._drive(gx, gy, spot.name), pointed=spot.how)

    def go_home(self):
        self._try_link()
        if HOME in self.places.points:
            if self.places.find('home').startswith(LANDMARK):  # a landmark called home is the dock
                return self.deliver_to('home', label='home')
            return self.deliver_to(HOME, label='home (the north lobby)')
        # the robot's own map with no rooms on it: home is a landmark called home, else where mapping started
        try:
            return self.deliver_to('home', label='home')
        except ValueError:
            self._check_motors()
            gx, gy = self._alignment().to_plan(0.0, 0.0)
            return self._trip_result('home (where mapping started)', self._drive(gx, gy, 'home'))

    def whats_on_screen(self):
        screen = self.screen()
        result = {'message': screen.describe(self.places), **screen.summary(self.places)}
        pairs = [(k.replace('_', ' '), str(v)) for k, v in result.items() if k not in ('message', 'control_room_open')]
        result.update(glance.card(glance.header('Control room', 'open' if screen.open else 'not open', icon='globe'),
                                  glance.key_value(*pairs) if pairs else None))
        return result

    def where(self):
        here = self._pose_on_plan()
        motors = self._motors()
        status = {'motors_on': bool(motors.get('armed'))}
        motors_badge = ('motors on', 'good') if status['motors_on'] else ('motors off', 'bad')
        if here is None:
            status['message'] = "Posty doesn't know where it is yet: it isn't localized on the map."
            status.update(glance.card(glance.header('Posty', 'not localized', icon='pin'), glance.badges(motors_badge)))
            return status
        place, off_by = self.places.nearest(*here)
        where = f'at {spoken(place)}' if off_by < 2.0 else f'near {spoken(place)} ({off_by:.0f} m away)'
        status.update(x_m=round(here[0], 2), y_m=round(here[1], 2), nearest_place=spoken(place))
        trip = dict(self.trip) if self.trip else None
        left = None
        if trip and trip['state'] == 'driving':
            left = trip['remaining_m']
            doing = f"driving to {trip['place']}" + (f', {left:.0f} m to go' if left is not None else '')
            status['delivering_to'] = trip['place']
        elif trip and trip['state'] == 'arrived' and time.time() - trip['started'] < 600:
            doing = f"delivered to {trip['place']}"
        else:
            doing = 'waiting'
        motor_note = '' if status['motors_on'] else ' Its motors are off.'
        status['message'] = f'Posty is {where}, {doing}.{motor_note}'
        status.update(glance.card(
            glance.header(f'Posty · {spoken(place)}', doing.split(',')[0], icon='pin'),
            glance.stats(('to go', f'{left:.0f} m' if left is not None else '-'),
                         ('heading to', status.get('delivering_to', '-')),
                         ('motors', 'on' if status['motors_on'] else 'off', motors_badge[1]))))
        return status

    def stop(self):
        ros = self._link()
        with self.lock:
            if self.trip and self.trip['state'] == 'driving':
                ros.cancel_action_goal(NAV_ACTION, self.trip['goal_id'])
                self.trip['state'] = 'cancelled'
        ros.call_service('/drive/stop', TRIGGER)
        return {'message': 'Stopped, and the motors are off. Turn them back on in the control room '
                           'to drive again.',
                **glance.card(glance.header('Posty stopped', 'motors off', icon='x'),
                              glance.badges(('stopped', 'bad'), ('turn on in control room', 'neutral')))}

    def destinations(self):
        self._try_link()
        names = self.places.names()
        more = [(f'+ {len(names) - 5} more', ', '.join(names[5:]))] if len(names) > 5 else []
        return {'message': 'Posty can go to: ' + ', '.join(names) + '.', 'destinations': names,
                **glance.card(glance.header("Posty's places", f'{len(names)} places', icon='list'),
                              glance.rows([(n, None) for n in names[:5]] + more))}

    # --- VoiceOS hooks ------------------------------------------------------

    def hook_transcript(self, transcript='', frontmostApp=None, **_):
        """VoiceOS's transcript hook: before its agent picks a tool, tell it what's on screen.

        So "take this there" arrives with "the mouse is pointing at Room B". It has
        500 ms, so it only reads what's already here (keep_in_touch keeps it fresh).
        Returning {} lets the transcript through untouched.
        """
        text = (transcript or '').lower()
        if not any(w in text for w in HOOK_WORDS):
            return {}
        screen = self.screen(connect=False)
        if not screen.open:
            return {}
        note = ('Posty delivery robot control room, what the user sees right now: ' + screen.describe(self.places)
                + ' When the user says "there", "here", "this room" or "where I\'m pointing", call send_posty_there.'
                + ' "Send it" or "go ahead" means the picked trip: send_posty_there with target "picked".')
        return {'additionalContext': note}
