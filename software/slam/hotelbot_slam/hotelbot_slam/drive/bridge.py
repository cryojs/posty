"""The Pi side of the drive link: velocity commands in, protocol v1 frames out.

Pure logic with an injected clock, so it is tested without ROS or a serial port
(test_drive_bridge.py runs it against mock_esp32.MockEsp32). The esp32_bridge
node owns the port and calls port_opened / on_bytes / tick.

Safety rules, from the Pi design brief (hardware/raspberry-pi-design-brief.md):
- The robot starts disarmed. Only request_arm() (a person pressing "enable
  motors") arms it. A stop, a fault, stale feedback or a reconnect disarms it,
  and it stays disarmed until someone arms it again.
- While armed, wheel targets stream at 25 Hz, zero when nothing is commanding,
  so the ESP32's 250 ms watchdog only fires if the Pi really goes away.
- Remote control (/cmd_vel_teleop) wins over Nav2 (/cmd_vel) while it is fresh.
  A command source that goes quiet for command_timeout_s counts as zero.
"""

import math
from dataclasses import dataclass, field

from . import protocol_v1 as wire

HELLO_RETRY_S = 0.5
ARM_RETRY_S = 0.3
ARM_TRIES = 3
FEEDBACK_STALE_S = 0.15  # the bench tool's FEEDBACK_TIMEOUT: ~4 missed states
RESYNC_AFTER_S = 1.0     # no state at all for this long: start a fresh session
SPEED_MARGIN = 0.98      # stay just inside the firmware's speed_limit check


@dataclass(frozen=True)
class DriveLimits:
    max_linear_mps: float = 0.5
    max_angular_radps: float = 1.5
    teleop_max_linear_mps: float = 0.35   # lower until the teleop collision check is tested on the robot
    teleop_max_angular_radps: float = 1.2
    command_timeout_s: float = 0.5


@dataclass
class Command:
    v: float = 0.0
    w: float = 0.0
    at: float = float('-inf')


def clamp(x, limit):
    return max(-limit, min(limit, x))


def wheel_deg_s(v, w, geometry, max_wheel_deg_s):
    """Body twist -> (left, right) wheel speeds in deg/s, scaled together to fit the limit."""
    half = w * geometry.track_width_m / 2
    left = math.degrees((v - half) / geometry.left_wheel_radius_m)
    right = math.degrees((v + half) / geometry.right_wheel_radius_m)
    limit = max_wheel_deg_s * SPEED_MARGIN
    peak = max(abs(left), abs(right))
    if peak > limit:
        left, right = left * limit / peak, right * limit / peak
    return left, right


@dataclass
class Link:
    session: str = ''
    seq: int = 0
    handshaken: bool = False
    boot: str = ''
    max_wheel_deg_s: float = wire.LEGACY_MAX_WHEEL_DEG_S
    hello_at: float = float('-inf')
    opened_at: float = 0.0
    state: dict = None
    state_at: float = float('-inf')
    stop_at: float = float('-inf')
    errors: list = field(default_factory=list)


class DriveBridge:
    def __init__(self, geometry, limits=DriveLimits(), new_session=wire.new_session):
        self.geometry, self.limits, self.new_session = geometry, limits, new_session
        self.splitter = wire.LineSplitter()
        self.commands = {'teleop': Command(), 'nav': Command()}
        self.connected = False
        self.link = Link()
        self.want_armed = False
        self.arm_tries = 0
        self.arm_at = float('-inf')
        self.fresh_session_for_arm = False
        self.was_armed = False
        self.problem = ''
        self.source = 'idle'

    # --- port events ----------------------------------------------------

    def port_opened(self, now):
        self.connected = True
        self.splitter = wire.LineSplitter()
        self._new_session(now)
        self._disarmed_by_link('')

    def port_lost(self):
        self.connected = False
        self.link = Link()
        self._disarmed_by_link('The ESP32 USB link was lost. Enable the motors again once it is back.')

    def _new_session(self, now):
        self.link = Link(session=self.new_session(), opened_at=now)

    def _disarmed_by_link(self, problem):
        if self.want_armed and problem:
            self.problem = problem
        self.want_armed = False
        self.was_armed = False

    # --- operator and Nav2 inputs --------------------------------------

    def on_command(self, source, v, w, now):
        if source == 'teleop':
            v, w = clamp(v, self.limits.teleop_max_linear_mps), clamp(w, self.limits.teleop_max_angular_radps)
        self.commands[source] = Command(clamp(v, self.limits.max_linear_mps),
                                        clamp(w, self.limits.max_angular_radps), now)

    def request_arm(self):
        """A person asked to enable the motors. Returns a message for them."""
        if not self.connected:
            return False, 'The ESP32 is not connected.'
        self.want_armed, self.problem = True, ''
        self.arm_tries, self.arm_at = 0, float('-inf')
        state = self.link.state
        # Latched faults (a link timeout, a cleared Hall fault) only clear with a fresh session.
        self.fresh_session_for_arm = bool(state and state['faults'] and not state['armed'])
        return True, 'Enabling the motors.'

    def request_stop(self, now, reason='Stopped by the operator.'):
        """Stop and disarm now. Returns frames to send immediately."""
        self.want_armed = False
        self.problem = reason
        return self._stop_frames(now)

    # --- ESP32 input ----------------------------------------------------

    def on_bytes(self, data, now):
        """Bytes read from the port. Returns the fresh valid state messages (for odometry)."""
        states = []
        for line in self.splitter.feed(data):
            message = wire.decode(line)
            if message is None or message.get('session') != self.link.session:
                continue
            kind = message.get('type')
            if kind == 'hello_ack':
                limit = wire.hello_ack_limit(message)
                if limit is not None and not self.link.handshaken:
                    self.link.handshaken, self.link.boot, self.link.max_wheel_deg_s = True, message['boot'], limit
                    self.link.seq = 0
            elif kind == 'error':
                self._on_error(message.get('code'), message.get('seq'), now)
            elif kind == 'state' and self.link.handshaken and wire.valid_state(message):
                if message['boot'] != self.link.boot:
                    continue
                previous = self.link.state
                if previous and message['sample_ms'] <= previous['sample_ms']:
                    continue
                self.link.state, self.link.state_at = message, now
                self._on_state(message)
                states.append(message)
        return states

    def _on_error(self, code, seq, now):
        if not wire.identifier(code):
            return
        self.link.errors = (self.link.errors + [code])[-5:]
        if code in ('session', 'fresh_session_required'):
            # The ESP32 dropped our session (watchdog, reboot, or another client): start over.
            self._new_session(now)
            self._disarmed_by_link('The ESP32 ended the drive session. Enable the motors again.')
        elif code == 'cannot_arm' and self.want_armed:
            state = self.link.state
            faults = ', '.join(state['faults']) if state and state['faults'] else ''
            moving = state and max(abs(state['left_deg_s']), abs(state['right_deg_s'])) > 8
            self.want_armed = False
            self.problem = ('The ESP32 refused to arm: ' + (faults or ('the wheels are still turning'
                            if moving else 'it is not ready')) + '.')
        elif code == 'speed_limit':
            self.problem = 'A wheel speed was over the ESP32 limit.'

    def _on_state(self, state):
        if state['armed']:
            self.was_armed = True
            self.arm_tries = 0
        elif self.was_armed:
            # The ESP32 disarmed by itself: a fault or its watchdog.
            self.was_armed = False
            if self.want_armed:
                self.want_armed = False
                faults = ', '.join(state['faults'])
                self.problem = f'The ESP32 stopped the motors ({faults}).' if faults else 'The ESP32 stopped the motors.'

    # --- output ---------------------------------------------------------

    def _frame(self, kind, **fields):
        self.link.seq += 1
        return wire.encode({'type': kind, 'session': self.link.session, 'seq': self.link.seq, **fields})

    def _stop_frames(self, now):
        if not (self.connected and self.link.handshaken):
            return []
        self.link.stop_at = now
        return [self._frame('stop')]

    def active_command(self, now):
        for source in ('teleop', 'nav'):
            c = self.commands[source]
            if now - c.at <= self.limits.command_timeout_s:
                return source, c
        return 'idle', Command()

    def tick(self, now):
        """Frames to send now. Call at 25 Hz (every 40 ms)."""
        self.source, command = self.active_command(now)
        if not self.connected:
            return []
        link = self.link
        if not link.handshaken:
            if now - link.hello_at >= HELLO_RETRY_S:
                link.hello_at = now
                return [wire.encode({'type': 'hello', 'v': wire.VERSION, 'session': link.session})]
            return []

        state, age = link.state, now - link.state_at
        if state is None or age > FEEDBACK_STALE_S:
            if age > RESYNC_AFTER_S and now - link.opened_at > RESYNC_AFTER_S:
                self._new_session(now)  # the ESP32 went quiet (rebooted?): handshake again
                self._disarmed_by_link('Lost feedback from the ESP32. Enable the motors again.')
                return []
            if self.want_armed and state is not None:
                self.want_armed = False
                self.problem = 'Wheel feedback went stale, so the motors were stopped.'
            return self._stop_frames(now) if state is not None and state['armed'] else []

        if not self.want_armed:
            # Still armed after a stop request (or armed by someone else): stop again until it shows.
            if state['armed'] and now - link.stop_at >= ARM_RETRY_S:
                return self._stop_frames(now)
            return []

        if not state['armed']:
            if self.fresh_session_for_arm:
                self.fresh_session_for_arm = False
                self._new_session(now)
                self.want_armed = True  # keep going: arm once the new session is up
                return []
            if now - self.arm_at < ARM_RETRY_S:
                return []
            if self.arm_tries >= ARM_TRIES:
                self.want_armed = False
                self.problem = 'The ESP32 did not confirm arming.'
                return []
            self.arm_tries += 1
            self.arm_at = now
            return [self._frame('arm')]

        left, right = wheel_deg_s(command.v, command.w, self.geometry, link.max_wheel_deg_s)
        return [self._frame('set_wheel_speeds', left_deg_s=round(left, 2), right_deg_s=round(right, 2))]

    def status(self, now):
        """What the web app shows (published as JSON on drive/state)."""
        state = self.link.state
        fresh = state is not None and now - self.link.state_at <= FEEDBACK_STALE_S
        return {
            'connected': self.connected,
            'handshaken': self.link.handshaken,
            'feedback': fresh,
            'armed': bool(fresh and state['armed']),
            'arming': self.want_armed and not (fresh and state['armed']),
            'ready': bool(fresh and state['ready']),
            'faults': list(state['faults']) if fresh else [],
            'problem': self.problem,
            'source': self.source,
            'max_wheel_deg_s': self.link.max_wheel_deg_s,
        }
