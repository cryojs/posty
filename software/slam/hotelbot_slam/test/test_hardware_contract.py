"""Check the Pi bridge and its settings against the hardware sources in this repo.

The drive firmware (hardware/firmware/pi-drive-controller) and the motor-mount
CAD (hardware/models/motor-mount) live next to this package. If either changes
in a way the bridge depends on, these tests fail instead of the robot
misbehaving. They are skipped when the package is used outside the monorepo.
"""

import json
import re
from pathlib import Path

import pytest
import yaml

from hotelbot_slam.drive import protocol_v1 as wire
from hotelbot_slam.odometry.encoder_odometry import DriveGeometry

PACKAGE = Path(__file__).resolve().parents[1]
REPO = PACKAGE.parents[2]
HARDWARE = REPO / 'hardware'
FIRMWARE = HARDWARE / 'firmware' / 'pi-drive-controller'

pytestmark = pytest.mark.skipif(not FIRMWARE.is_dir(), reason='hardware/ not checked out next to software/')


def source(name):
    return (FIRMWARE / 'src' / name).read_text()


def constant(text, name):
    return re.search(rf'{name}\s*=\s*([0-9.]+)', text).group(1)


def bridge_params():
    return yaml.safe_load((PACKAGE / 'config' / 'robot.yaml').read_text())['esp32_bridge']['ros__parameters']


def test_timing_and_frame_limits_match_the_firmware():
    protocol = source('protocol.h')
    assert int(constant(protocol, 'kMaxFrame')) == wire.COMMAND_LIMIT
    assert int(constant(protocol, 'kWatchdogMs')) / 1000 == wire.WATCHDOG_S
    assert int(constant(protocol, 'kStatePeriodMs')) / 1000 == wire.STATE_PERIOD_S
    assert int(constant(source('drive_config.h'), 'kSerialBaud')) == wire.BAUD


def test_message_and_field_names_match_the_firmware():
    wire_cpp = source('wire.cpp')
    for name in ('hello', 'arm', 'stop', 'set_wheel_speeds', 'left_deg_s', 'right_deg_s'):
        assert f'"{name}"' in wire_cpp
    state_format = re.search(r'\{\\"type\\":\\"state\\".*?\\n"', wire_cpp, re.S).group(0)
    for field in ('session', 'boot', 'sample_ms', 'left_count', 'right_count', 'left_deg_s', 'right_deg_s',
                  'armed', 'ready', 'mode', 'last_seq', 'move_id', 'move_status', 'faults'):
        assert f'\\"{field}\\"' in state_format, field
    assert '\\"max_wheel_deg_s\\"' in wire_cpp and '\\"capabilities\\"' in wire_cpp


def test_fault_and_error_names_match_the_firmware():
    fault_names = set(re.findall(r'\{\w+, "([a-z_]+)"\}', source('wire.cpp')))
    assert fault_names == set(wire.FAULTS)
    errors = set(re.findall(r'error\("([a-z_]+)"\)', source('protocol.cpp')))
    # the codes the bridge reacts to must be ones the firmware can send
    assert {'session', 'fresh_session_required', 'cannot_arm', 'speed_limit'} <= errors


def test_mock_esp32_reports_the_firmware_speed_limit():
    from hotelbot_slam.drive.mock_esp32 import MockEsp32
    rpm = float(constant(source('drive_config.h'), 'kMaxWheelRpm'))
    assert MockEsp32().max == rpm * 6


def test_wheel_geometry_matches_motor_mount_cad():
    cad = json.loads((HARDWARE / 'models' / 'motor-mount' / 'parameters.json').read_text())
    params = bridge_params()
    for side in ('left', 'right'):
        assert params[f'{side}_wheel_radius_m'] == pytest.approx(cad['wheel_diameter'] / 2000)
    # wheel_center_x is the distance from the chassis centre line to each wheel's centre
    assert params['track_width_m'] == pytest.approx(2 * cad['wheel_center_x'] / 1000)


def test_tick_counts_match_the_devkit_calibration():
    config = source('drive_config.h')
    devkit = config[config.index('#if CONFIG_IDF_TARGET_ESP32'):config.index('#elif')]
    wheels = re.findall(r'WheelConfig k(Left|Right)Wheel\{([^}]*)\}', devkit)
    params = bridge_params()
    for side, fields in wheels:
        transitions = int(fields.split(',')[5])
        assert params[f'{side.lower()}_ticks_per_rev'] == transitions
        assert params[f'{side.lower()}_encoder_sign'] == 1  # the firmware already reports forward positive


def test_defaults_match_robot_yaml():
    params = bridge_params()
    for name, value in vars(DriveGeometry()).items():
        assert params[name] == value, name


def test_hotelbot_pi_odometry_template_uses_the_same_fields():
    template = json.loads((HARDWARE / 'firmware' / 'raspberry-pi' / 'slam' / 'wheel_geometry.example.json').read_text())
    shared = set(template) - {'lidar'}
    assert shared <= set(DriveGeometry.__dataclass_fields__)
