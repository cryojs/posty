import math

import pytest

from hotelbot_slam.odometry.kinematics import WheelGeometry, body_motion, integrate, rpm_to_distance

WHEELS = WheelGeometry(wheel_diameter_m=0.2, track_width_m=0.5)


def drive(left_rpm, right_rpm, seconds, steps=1000):
    pose = (0.0, 0.0, 0.0)
    dt = seconds / steps
    for _ in range(steps):
        d_l, d_r = rpm_to_distance(left_rpm, dt, WHEELS), rpm_to_distance(right_rpm, dt, WHEELS)
        pose = integrate(pose, *body_motion(d_l, d_r, WHEELS.track_width_m))
    return pose


def test_one_wheel_turn_rolls_one_circumference():
    assert math.isclose(rpm_to_distance(60, 1.0, WHEELS), math.pi * 0.2)


def test_equal_wheels_drive_straight():
    x, y, theta = drive(30, 30, 10)
    assert math.isclose(x, 5 * math.pi * 0.2) and abs(y) < 1e-9 and abs(theta) < 1e-9


def test_opposite_wheels_spin_in_place():
    # each wheel travels a quarter of the turning circle (circumference pi * track) -> 90 degrees
    quarter = math.pi * WHEELS.track_width_m / 4
    rpm = quarter / (math.pi * 0.2) * 60  # rolls `quarter` meters in 1 s
    x, y, theta = drive(-rpm, rpm, 1.0)
    assert abs(x) < 1e-9 and abs(y) < 1e-9 and math.isclose(theta, math.pi / 2)


def test_arc_step_matches_many_small_steps():
    single = integrate((0, 0, 0), 2.0, 1.0)
    many = (0.0, 0.0, 0.0)
    for _ in range(10000):
        many = integrate(many, 2.0 / 10000, 1.0 / 10000)
    assert all(math.isclose(a, b, abs_tol=1e-6) for a, b in zip(single, many))


# --- odometry from the ESP32's signed Hall counts ---------------------------

from hotelbot_slam.odometry.encoder_odometry import DriveGeometry, EncoderOdometry  # noqa: E402

GEOMETRY = DriveGeometry()
TICK = GEOMETRY.meters_per_tick('left')


def state(ms, left, right, boot='b1', session='s1', faults=()):
    return {'sample_ms': ms, 'left_count': left, 'right_count': right, 'boot': boot,
            'session': session, 'faults': list(faults)}


def test_counts_integrate_into_forward_motion():
    odo = EncoderOdometry(GEOMETRY)
    for i in range(11):
        odo.update(state(1000 + 40 * i, 3 * i, 3 * i))
    assert odo.pose[0] == pytest.approx(30 * TICK)
    assert odo.unavailable is None


def test_new_boot_session_or_fault_restarts_the_baseline_without_moving():
    odo = EncoderOdometry(GEOMETRY)
    odo.update(state(1000, 0, 0))
    odo.update(state(1040, 3, 3))
    x = odo.pose[0]
    assert odo.update(state(1080, 9000, 9000, boot='b2')) is None          # rebooted
    assert odo.update(state(1120, 9003, 9003, boot='b2', session='s2')) is None  # new session
    assert odo.update(state(1160, 9006, 9006, boot='b2', session='s2', faults=['left_hall'])) is None
    assert odo.pose[0] == x


def test_gaps_and_jumps_are_not_integrated():
    odo = EncoderOdometry(GEOMETRY)
    odo.update(state(1000, 0, 0))
    assert odo.update(state(1500, 30, 30)) is None   # 0.5 s gap
    assert odo.update(state(1540, 5000, 5000)) is None  # impossible in 40 ms
    assert odo.pose == (0.0, 0.0, 0.0)


def test_bad_geometry_is_refused():
    with pytest.raises(ValueError):
        DriveGeometry(left_ticks_per_rev=0)
    with pytest.raises(ValueError):
        DriveGeometry(right_encoder_sign=0)
