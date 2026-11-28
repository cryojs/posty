"""The drive bridge against a pretend ESP32: the Python mock, and the real firmware protocol code (conftest.py)."""

import json
import math

import pytest

from hotelbot_slam.drive.bridge import DriveBridge, DriveLimits, wheel_deg_s
from hotelbot_slam.odometry.encoder_odometry import DriveGeometry, EncoderOdometry

GEOMETRY = DriveGeometry()
STEP = 0.04


class Rig:
    """Bridge + mock ESP32 + odometry, stepped at 25 Hz on a fake clock."""

    def __init__(self, mock, limits=DriveLimits()):
        counter = iter(range(1, 1000))
        self.bridge = DriveBridge(GEOMETRY, limits, new_session=lambda: f'session{next(counter)}')
        self.mock = mock
        self.odometry = EncoderOdometry(GEOMETRY)
        self.now = 0.0
        self.link_up = True
        self.bridge.port_opened(self.now)

    def deliver(self, frames):
        if self.link_up:
            for frame in frames:
                self.feed(self.mock.receive(frame, self.now))

    def feed(self, data):
        for state in self.bridge.on_bytes(data, self.now):
            self.odometry.update(state)

    def run(self, seconds, v=None, w=0.0, source='teleop'):
        for _ in range(int(round(seconds / STEP))):
            self.now += STEP
            if v is not None:
                self.bridge.on_command(source, v, w, self.now)
            if self.link_up:
                self.feed(self.mock.tick(self.now))
            else:
                self.mock.advance(self.now)  # the firmware loop (and its watchdog) keeps running
            self.deliver(self.bridge.tick(self.now))

    def arm(self):
        ok, _ = self.bridge.request_arm()
        assert ok
        self.run(0.4)
        return self.bridge.status(self.now)


def kinds(mock):
    return [m['type'] for m in mock.received]


def test_handshakes_but_stays_disarmed_on_its_own(make_esp32):
    rig = Rig(make_esp32())
    rig.run(2.0, v=0.3)
    status = rig.bridge.status(rig.now)
    assert status['handshaken'] and status['feedback'] and not status['armed']
    assert 'arm' not in kinds(rig.mock) and 'set_wheel_speeds' not in kinds(rig.mock)


def test_arming_then_driving_straight_moves_the_odometry_forward(make_esp32):
    rig = Rig(make_esp32())
    rig.run(0.5)
    assert rig.arm()['armed']
    rig.run(2.0, v=0.3)
    x, y, yaw = rig.odometry.pose
    assert x == pytest.approx(0.3 * 2.0, abs=0.12)  # minus the wheel lag at the start
    assert abs(y) < 0.01 and abs(yaw) < 0.01


def test_spinning_left_turns_counterclockwise(make_esp32):
    rig = Rig(make_esp32())
    rig.run(0.5)
    rig.arm()
    rig.run(1.0, v=0.0, w=1.0)
    assert rig.odometry.pose[2] > 0.6
    assert math.hypot(*rig.odometry.pose[:2]) < 0.02


def test_streams_zero_when_commands_stop_so_the_watchdog_stays_quiet(make_esp32):
    rig = Rig(make_esp32())
    rig.run(0.5)
    rig.arm()
    rig.run(0.5, v=0.3)
    rig.run(1.5)  # nothing commanding: targets go to zero but the link stays armed
    assert rig.mock.armed and rig.mock.targets == [0.0, 0.0]
    assert rig.bridge.status(rig.now)['source'] == 'idle'


def test_remote_control_overrides_nav_and_is_speed_limited(make_esp32):
    rig = Rig(make_esp32())
    rig.run(0.5)
    rig.arm()
    rig.bridge.on_command('nav', 0.5, 0.0, rig.now)
    rig.run(0.2, v=2.0, source='teleop')
    left, right = rig.mock.targets
    assert rig.bridge.status(rig.now)['source'] == 'teleop'
    assert left == pytest.approx(wheel_deg_s(0.35, 0.0, GEOMETRY, 1200)[0], rel=0.01)


def test_operator_stop_disarms_and_stays_disarmed(make_esp32):
    rig = Rig(make_esp32())
    rig.run(0.5)
    rig.arm()
    rig.deliver(rig.bridge.request_stop(rig.now))
    rig.run(1.0, v=0.3)
    assert not rig.mock.armed
    assert not rig.bridge.status(rig.now)['armed']


def test_unplugging_stops_the_motors_and_reconnecting_does_not_rearm(make_esp32):
    rig = Rig(make_esp32())
    rig.run(0.5)
    rig.arm()
    rig.run(0.3, v=0.3)
    rig.link_up = False          # cable out: the ESP32 hears nothing
    rig.run(0.5, v=0.3)
    assert not rig.mock.armed and 'link_timeout' in rig.mock.faults()
    rig.link_up = True           # cable back
    rig.run(2.0, v=0.3)
    assert not rig.mock.armed
    status = rig.bridge.status(rig.now)
    assert not status['armed'] and status['problem']
    assert rig.arm()['armed']    # a person enables it again: fresh session, then arm


def test_refuses_to_arm_an_uncalibrated_board_and_says_why(make_esp32):
    rig = Rig(make_esp32(calibrated=False))
    rig.run(0.5)
    rig.bridge.request_arm()
    rig.run(1.5)
    status = rig.bridge.status(rig.now)
    assert not status['armed'] and 'uncalibrated' in status['problem']
    assert 'set_wheel_speeds' not in kinds(rig.mock)


def test_esp32_reboot_starts_a_new_session_and_odometry_baseline(make_esp32):
    rig = Rig(make_esp32())
    rig.run(0.5)
    rig.arm()
    rig.run(1.0, v=0.3)
    x_before = rig.odometry.pose[0]
    rig.mock = make_esp32(boot='boot2')  # rebooted: new boot ID, counts back to zero
    rig.run(2.0, v=0.3)
    assert rig.bridge.status(rig.now)['handshaken'] and not rig.bridge.status(rig.now)['armed']
    assert rig.odometry.pose[0] == pytest.approx(x_before, abs=0.02)  # no jump from the count reset


def test_wheel_speeds_keep_their_ratio_inside_the_limit():
    left, right = wheel_deg_s(10.0, 3.0, GEOMETRY, 240)
    assert max(abs(left), abs(right)) <= 240
    raw = wheel_deg_s(10.0, 3.0, GEOMETRY, 1e9)
    assert right / left == pytest.approx(raw[1] / raw[0])


def test_frames_fit_the_firmware_limit(make_esp32):
    rig = Rig(make_esp32())
    rig.run(0.5)
    rig.arm()
    rig.run(0.2, v=-0.49, w=-1.49)
    for message in rig.mock.received:
        assert len(json.dumps(message, separators=(',', ':'))) <= 240
