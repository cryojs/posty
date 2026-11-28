"""A pretend drive ESP32 that speaks protocol v1, for tests and for running the stack without a robot.

It follows hardware/firmware/pi-drive-controller/src/protocol.cpp: sessions and
sequence numbers, arm only when ready and stopped, the 250 ms watchdog that
latches link_timeout and needs a fresh session, and a state message every 40 ms.
The wheels follow their targets with a short lag and the Hall counts integrate
from the wheel speeds.

Run it on a pseudo-terminal and point the bridge at the printed path:
    ros2 run hotelbot_slam mock_esp32
    ros2 launch hotelbot_slam robot.launch.py esp32_port:=/dev/pts/N ...
"""

import json
import math

from . import protocol_v1 as wire

TICKS_PER_REV = 90
STOPPED_DEG_S = 8.0
WHEEL_LAG_S = 0.15


class MockEsp32:
    def __init__(self, boot='mockboot1', max_wheel_deg_s=1200.0, calibrated=True):
        self.boot, self.max = boot, max_wheel_deg_s
        self.session, self.needs_hello = '', True
        self.last_seq, self.last_command_at = 0, 0.0
        self.armed, self.mode = False, 'idle'
        self.targets = [0.0, 0.0]
        self.speeds = [0.0, 0.0]
        self.position_deg = [0.0, 0.0]
        self.current_faults = set() if calibrated else {'uncalibrated'}
        self.latched = set()
        self.last_state_at = None
        self.now = 0.0
        self.received = []  # every accepted or rejected command, for tests

    # --- what the firmware does -----------------------------------------

    def faults(self):
        return self.current_faults | self.latched

    def ready(self):
        return bool(self.session) and not self.needs_hello and not self.faults()

    def halt(self):
        self.armed, self.mode, self.targets = False, 'idle', [0.0, 0.0]

    def stopped(self):
        return all(abs(s) <= STOPPED_DEG_S for s in self.speeds)

    def advance(self, now):
        dt = max(0.0, now - self.now)
        self.now = now
        k = 1 - math.exp(-dt / WHEEL_LAG_S) if dt else 0.0
        for i in (0, 1):
            self.speeds[i] += (self.targets[i] - self.speeds[i]) * k
            self.position_deg[i] += self.speeds[i] * dt
        if self.armed:
            if self.current_faults:
                self.latched |= self.current_faults
                self.halt()
            elif now - self.last_command_at >= wire.WATCHDOG_S:
                self.latched.add('link_timeout')
                self.halt()
                self.needs_hello = True

    def error(self, message, code):
        return {'type': 'error', 'session': message.get('session'), 'boot': self.boot,
                'seq': message.get('seq', 0) if isinstance(message.get('seq'), int) else 0, 'code': code}

    def accept(self, message, now):
        self.advance(now)
        self.received.append(message)
        kind, session = message.get('type'), message.get('session')
        if kind == 'hello':
            if message.get('v') != 1:
                self.halt()
                self.needs_hello = True
                return self.error(message, 'version')
            if session == self.session:
                if self.needs_hello:
                    return self.error(message, 'fresh_session_required')
                return self.hello_ack()
            self.halt()
            self.session, self.needs_hello, self.last_seq, self.latched = session, False, 0, set()
            return self.hello_ack()
        if self.needs_hello or not self.session or session != self.session:
            return self.error(message, 'session')
        seq = message.get('seq')
        if kind == 'stop' and seq == self.last_seq and not self.armed:
            return self.state()
        if not isinstance(seq, int) or seq <= self.last_seq:
            return self.error(message, 'stale_sequence')
        if kind == 'stop':
            self.halt()
        elif kind == 'arm':
            if self.armed or not self.ready() or not self.stopped():
                return self.error(message, 'cannot_arm')
            self.armed = True
        elif kind == 'set_wheel_speeds':
            if not self.armed:
                return self.error(message, 'cannot_drive')
            left, right = message.get('left_deg_s'), message.get('right_deg_s')
            if not all(wire.finite(x) and abs(x) <= self.max for x in (left, right)):
                return self.error(message, 'speed_limit')
            self.targets, self.mode = [float(left), float(right)], 'speed'
        else:
            return self.error(message, 'position_disabled')
        self.last_seq, self.last_command_at = seq, now
        return self.state()

    def hello_ack(self):
        return {'type': 'hello_ack', 'v': 1, 'session': self.session, 'boot': self.boot,
                'capabilities': ['set_wheel_speeds'], 'max_wheel_deg_s': self.max}

    def counts(self):
        return [int(round(p * TICKS_PER_REV / 360)) for p in self.position_deg]

    def state(self):
        left, right = self.counts()
        return {'type': 'state', 'session': self.session, 'boot': self.boot,
                'sample_ms': int(self.now * 1000), 'left_count': left, 'right_count': right,
                'left_deg_s': round(self.speeds[0], 2), 'right_deg_s': round(self.speeds[1], 2),
                'armed': self.armed, 'ready': self.ready(), 'mode': self.mode,
                'last_seq': self.last_seq or None, 'move_id': None, 'move_status': None,
                'faults': sorted(self.faults())}

    # --- byte-level interface, like the serial port ----------------------

    def receive(self, data, now):
        """Bytes from the Pi -> reply bytes."""
        out = b''
        for line in data.split(b'\n'):
            if not line:
                continue
            message = wire.decode(line)
            if message is None:
                continue
            out += (json.dumps(self.accept(message, now)) + '\n').encode('ascii')
        return out

    def tick(self, now):
        """Periodic state, every 40 ms once a session exists."""
        self.advance(now)
        if self.session and (self.last_state_at is None or now - self.last_state_at >= wire.STATE_PERIOD_S):
            self.last_state_at = now
            return (json.dumps(self.state()) + '\n').encode('ascii')
        return b''


def main():
    """Serve the mock on a pseudo-terminal until Ctrl+C."""
    import os
    import pty
    import select
    import time
    controller, device = pty.openpty()
    print(f'Mock ESP32 on {os.ttyname(device)}  (esp32_port:={os.ttyname(device)})', flush=True)
    mock, start = MockEsp32(), time.monotonic()
    try:
        while True:
            readable, _, _ = select.select([controller], [], [], 0.01)
            now = time.monotonic() - start
            if readable:
                os.write(controller, mock.receive(os.read(controller, 4096), now))
            os.write(controller, mock.tick(now))
    except KeyboardInterrupt:
        pass
