"""What Posty can do when you talk to it: deliver, report where it is, stop, go home.

Each command does exactly what the control room does for the same button
(src/robot/RosbridgeRobotClient.ts), over the same rosbridge connection:

  deliver / home   Nav2 goal on /navigate_to_pose, in map coordinates
  where            /web/pose (map) -> floor plan -> nearest named place
  stop             cancel our goal + /drive/stop (stops and turns the motors off)

Every command, and Posty's answer, is also published on /web/voice so the
control room can show what was said (the logbook, the "heard" banner).

Voice never turns the motors on. A person does that in the control room, the
same safety rule as everywhere else on the robot.
"""

import json
import math
import threading
import time

from places import HOME, Alignment, Places, spoken
from rosbridge import Rosbridge

NAV_ACTION, NAV_TYPE = '/navigate_to_pose', 'nav2_msgs/action/NavigateToPose'
TRIGGER = 'std_srvs/srv/Trigger'
SUBSCRIPTIONS = {'/web/pose': 'std_msgs/msg/String', '/web/alignment': 'std_msgs/msg/String',
                 '/drive/state': 'std_msgs/msg/String'}
VOICE_TOPIC, STRING = '/web/voice', 'std_msgs/msg/String'
SUCCEEDED, CANCELED = 4, 5  # action_msgs/GoalStatus


def json_topic(msg):
    """The JSON inside a std_msgs/String message, or None."""
    return json.loads(msg['data']) if msg else None


class Posty:
    def __init__(self, url, places=None):
        self.ros = Rosbridge(url)
        self.ros.on_action = self._on_action
        self.places = places or Places()
        self.trip = None  # our current/last delivery: {'place', 'goal_id', 'state', 'remaining_m'}
        self.lock = threading.Lock()

    # --- connection ---------------------------------------------------------

    def _link(self):
        """Connect on first use, and again after the robot restarts."""
        if not self.ros.connected:
            self.ros.connect(SUBSCRIPTIONS)
            self.ros.advertise(VOICE_TOPIC, STRING)  # early, so the first command isn't lost
            self.ros.wait_for('/web/alignment', 1.0)  # latched: arrives right away when it exists
        return self.ros

    def _alignment(self):
        return Alignment(**(json_topic(self.ros.latest.get('/web/alignment')) or {}))

    def _pose_on_plan(self):
        """(x, y) of the robot on the floor plan, or None if it is not localized yet."""
        pose = json_topic(self._link().wait_for('/web/pose', 1.5))
        return self._alignment().to_plan(pose['x'], pose['y']) if pose else None

    def _motors(self):
        return json_topic(self._link().wait_for('/drive/state', 1.5)) or {}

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
        result = {}
        if not failed:
            try:
                result = json.loads(reply)
            except ValueError:
                pass
        event = {'tool': tool, 'said': arguments.get('destination'), 'ok': not failed,
                 'reply': result.get('message', reply) if not failed else reply,
                 'place': result.get('destination'), 'stamp': time.time()}
        try:
            self._link().publish(VOICE_TOPIC, STRING, {'data': json.dumps(event)})
        except (ConnectionError, OSError):
            pass

    # --- commands -----------------------------------------------------------

    def deliver_to(self, destination, label=None):
        key = self.places.find(destination)
        name = label or spoken(key)
        motors = self._motors()
        if not motors.get('armed'):
            raise RuntimeError("Posty's motors are off. Someone has to turn them on in the control "
                               'room first, then ask again.')
        gx, gy = self.places.points[key]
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
        return {'message': f'On my way to {name}, about {distance:.0f} m away.', 'destination': name,
                'distance_m': round(distance, 1)}

    def go_home(self):
        return self.deliver_to(HOME, label='home (the north lobby)')

    def where(self):
        here = self._pose_on_plan()
        motors = self._motors()
        status = {'motors_on': bool(motors.get('armed'))}
        if here is None:
            status['message'] = "Posty doesn't know where it is yet: it isn't localized on the map."
            return status
        place, off_by = self.places.nearest(*here)
        where = f'at {spoken(place)}' if off_by < 2.0 else f'near {spoken(place)} ({off_by:.0f} m away)'
        status.update(x_m=round(here[0], 2), y_m=round(here[1], 2), nearest_place=spoken(place))
        trip = dict(self.trip) if self.trip else None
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
        return status

    def stop(self):
        ros = self._link()
        with self.lock:
            if self.trip and self.trip['state'] == 'driving':
                ros.cancel_action_goal(NAV_ACTION, self.trip['goal_id'])
                self.trip['state'] = 'cancelled'
        ros.call_service('/drive/stop', TRIGGER)
        return {'message': 'Stopped, and the motors are off. Turn them back on in the control room '
                           'to drive again.'}

    def destinations(self):
        names = self.places.names()
        return {'message': 'Posty can go to: ' + ', '.join(names) + '.', 'destinations': names}
