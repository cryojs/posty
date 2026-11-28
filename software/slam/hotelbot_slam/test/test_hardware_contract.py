"""Check the odometry settings and parser against the hardware sources in this repo.

The firmware (hardware/firmware/drive-controller) and the motor-mount CAD
(hardware/models/motor-mount) live next to this package. If either changes in a
way the odometry node depends on, these tests fail instead of the robot drifting.
They are skipped when the package is used outside the monorepo checkout.
"""

import json
import re
from pathlib import Path

import pytest
import yaml

from hotelbot_slam.odometry.esp32_telemetry import LOG_COLUMNS, parse_log_line

PACKAGE = Path(__file__).resolve().parents[1]
REPO = PACKAGE.parents[2]
HARDWARE = REPO / 'hardware'
FIRMWARE = HARDWARE / 'firmware' / 'drive-controller'

pytestmark = pytest.mark.skipif(not HARDWARE.is_dir(), reason='hardware/ not checked out next to software/')


def firmware_source():
    return (FIRMWARE / 'src' / 'main.cpp').read_text()


def odometry_params():
    config = yaml.safe_load((PACKAGE / 'config' / 'robot.yaml').read_text())
    return config['wheel_odometry']['ros__parameters']


def test_parser_columns_match_firmware_log_header():
    header = re.search(r'Serial\.println\("(ms,[^"]*)"\)', firmware_source()).group(1)
    assert tuple(header.split(',')) == LOG_COLUMNS


def test_parser_reads_a_line_in_the_firmware_format():
    # The basic telemetry printf is the one 7-field format that starts with %lu.
    fmt = re.search(r'Serial\.printf\("(%lu(?:,%[^,"\\]+){6})\\n"', firmware_source()).group(1)
    values = {'%lu': '123456', '%.1f': '-12.5', '%d': '18'}
    line = ','.join(values[spec] for spec in fmt.split(','))
    sample = parse_log_line(line)
    assert sample is not None
    assert (sample.esp32_ms, sample.left_rpm, sample.right_rpm) == (123456, -12.5, -12.5)


def test_pid_telemetry_lines_are_ignored():
    assert parse_log_line('PID,1,0.0,0.0,0,0.0,0.0,0,0,0,0,0,0,0') is None


def test_baud_matches_firmware_serial_monitor():
    ini = (FIRMWARE / 'platformio.ini').read_text()
    monitor = int(re.search(r'monitor_speed\s*=\s*(\d+)', ini).group(1))
    assert 'Serial.begin(%d)' % monitor in firmware_source()
    assert odometry_params()['baud'] == monitor


def test_wheel_geometry_matches_motor_mount_cad():
    cad = json.loads((HARDWARE / 'models' / 'motor-mount' / 'parameters.json').read_text())
    params = odometry_params()
    assert params['wheel_diameter_m'] == pytest.approx(cad['wheel_diameter'] / 1000)
    # wheel_center_x is the distance from the chassis centre line to each wheel's centre
    assert params['track_width_m'] == pytest.approx(2 * cad['wheel_center_x'] / 1000)
