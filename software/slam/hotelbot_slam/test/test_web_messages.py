import json
import math

import pytest

from hotelbot_slam.web.messages import alignment_json, pose_json, scan_json, yaw_from_quaternion


def test_yaw_round_trips_through_a_quaternion():
    for yaw in (0.0, 1.0, -2.5, math.pi - 1e-6):
        assert yaw_from_quaternion(0, 0, math.sin(yaw / 2), math.cos(yaw / 2)) == pytest.approx(yaw)


def test_scan_json_is_strict_json_without_infinities():
    text = scan_json(1.0, 2.0, 0.5, -math.pi, 0.1, 12.0, [1.234567, math.inf, math.nan, 13.0, 0.0])
    data = json.loads(text)  # would fail on Infinity / NaN in strict parsers
    assert data['ranges'] == [1.235, None, None, None, None]
    assert 'Infinity' not in text and 'NaN' not in text


def test_pose_json_rounds():
    assert json.loads(pose_json(1.23456, -2.0, 0.123456, 5.0)) == {'x': 1.235, 'y': -2.0, 'theta': 0.1235, 'stamp': 5.0}


def test_alignment_defaults_to_identity(tmp_path):
    assert json.loads(alignment_json('')) == {'scale': 1.0, 'theta_rad': 0.0, 'tx_m': 0.0, 'ty_m': 0.0, 'aligned': False}
    path = tmp_path / 'alignment.json'
    path.write_text(json.dumps({'plan_to_slam': {'scale': 0.99, 'theta_rad': 0.3, 'tx_m': -4, 'ty_m': 2}}))
    assert json.loads(alignment_json(str(path)))['aligned'] is True
