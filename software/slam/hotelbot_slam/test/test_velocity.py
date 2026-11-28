"""Smoothed velocity from wheel odometry (odometry/velocity.py) and its web JSON. No ROS needed."""

import json
import math

import pytest

from hotelbot_slam.odometry.encoder_odometry import DriveGeometry, EncoderOdometry
from hotelbot_slam.odometry.velocity import STALE_S, VelocityEstimator
from hotelbot_slam.web.messages import velocity_json

GEOMETRY = DriveGeometry()
TICK = GEOMETRY.meters_per_tick('left')  # about 5.8 mm
TRACK = GEOMETRY.track_width_m


def state(ms, left, right, boot='b1', session='s1', faults=()):
    return {'sample_ms': ms, 'left_count': left, 'right_count': right, 'boot': boot,
            'session': session, 'faults': list(faults)}


def run(counts, window_s=0.4):
    """Feeds (left, right) counts 40 ms apart through odometry and velocity like esp32_bridge does."""
    odo, vel = EncoderOdometry(GEOMETRY), VelocityEstimator(TRACK, window_s)
    t = 0.0
    for i, (left, right) in enumerate(counts):
        t = i * 0.04
        if odo.update(state(1000 + 40 * i, left, right)) is not None:
            vel.add(t, *odo.step)
        elif odo.unavailable is not None:
            vel.reset(odo.unavailable)
    return vel, t


def test_steady_forward_speed():
    # 1 tick per 40 ms on each wheel = TICK / 0.04 m/s
    vel, t = run([(i, i) for i in range(30)])
    v = vel.snapshot(t)
    assert v['valid'] and v['reason'] is None
    assert v['linear_mps'] == pytest.approx(TICK / 0.04)
    assert v['left_mps'] == pytest.approx(v['right_mps'])
    assert v['angular_radps'] == pytest.approx(0, abs=1e-12)


def test_averaging_smooths_tick_quantization():
    # true speed 1.5 ticks per sample: single samples read 1 or 2 ticks, the window reads 1.5
    counts = [(i * 3 // 2, i * 3 // 2) for i in range(40)]
    vel, t = run(counts)
    assert vel.snapshot(t)['linear_mps'] == pytest.approx(1.5 * TICK / 0.04, rel=0.1)


def test_spin_in_place():
    vel, t = run([(-i, i) for i in range(30)])
    v = vel.snapshot(t)
    assert v['linear_mps'] == pytest.approx(0, abs=1e-12)
    assert v['angular_radps'] == pytest.approx(2 * TICK / 0.04 / TRACK)  # + is counter-clockwise (left)


def test_stopped_robot_reads_zero_once_the_window_passes():
    moving = [(i, i) for i in range(20)]
    vel, t = run(moving + [(19, 19)] * 15)  # 0.6 s stopped, longer than the 0.4 s window
    v = vel.snapshot(t)
    assert v['valid'] and v['linear_mps'] == 0


def test_window_only_keeps_recent_samples():
    vel = VelocityEstimator(TRACK, window_s=0.4)
    for i in range(100):
        vel.add(i * 0.04, 0.04, 0.01, 0.01)
    assert vel.span == pytest.approx(0.4, abs=0.04)
    assert len(vel.samples) <= 11


def test_distance_counts_forward_and_back():
    vel = VelocityEstimator(TRACK)
    vel.add(0.0, 0.04, 0.01, 0.01)
    vel.add(0.04, 0.04, -0.02, -0.02)
    vel.add(0.08, 0.04, -0.01, 0.01)  # turning on the spot: no distance
    assert vel.snapshot(0.08)['distance_m'] == pytest.approx(0.03)


def test_invalid_with_a_reason_after_a_fault_and_keeps_the_distance():
    counts = [(i, i) for i in range(20)]
    vel, t = run(counts)
    distance = vel.snapshot(t)['distance_m']
    odo_fault = EncoderOdometry(GEOMETRY)
    odo_fault.update(state(1000, 0, 0, faults=['left_hall']))
    vel.reset(odo_fault.unavailable)
    v = vel.snapshot(t)
    assert not v['valid'] and 'encoder fault' in v['reason']
    assert v['linear_mps'] == 0 and v['distance_m'] == distance


def test_stale_when_samples_stop():
    vel, t = run([(i, i) for i in range(20)])
    assert vel.snapshot(t + STALE_S / 2)['valid']
    v = vel.snapshot(t + STALE_S + 0.01)
    assert not v['valid'] and v['reason'] and v['linear_mps'] == 0


def test_invalid_before_any_odometry():
    v = VelocityEstimator(TRACK).snapshot(0.0)
    assert not v['valid'] and v['reason'] == 'Waiting for wheel odometry.' and v['distance_m'] == 0


def test_bad_settings_are_refused():
    with pytest.raises(ValueError):
        VelocityEstimator(0)
    with pytest.raises(ValueError):
        VelocityEstimator(TRACK, window_s=0)


def test_web_json_has_every_documented_field():
    vel, t = run([(i, i) for i in range(30)])
    msg = json.loads(velocity_json(vel.snapshot(t), 0.4, 1234.5))
    assert set(msg) == {'valid', 'reason', 'linear_mps', 'angular_radps', 'left_mps', 'right_mps',
                        'distance_m', 'window_s', 'stamp'}
    assert msg['valid'] is True and msg['window_s'] == 0.4 and msg['stamp'] == 1234.5
    assert msg['linear_mps'] == round(TICK / 0.04, 3)


def test_web_json_never_says_minus_zero():
    snap = {'valid': True, 'reason': None, 'linear_mps': -1e-9, 'angular_radps': -0.0,
            'left_mps': -0.0001, 'right_mps': 0.0, 'distance_m': 0.0}
    text = velocity_json(snap, 0.4, 0.0)
    assert '-0.0' not in text
    assert all(not math.copysign(1, v) < 0 for v in json.loads(text).values() if isinstance(v, float))
