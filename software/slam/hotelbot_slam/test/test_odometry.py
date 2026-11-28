import math

from hotelbot_slam.odometry.esp32_telemetry import parse_log_line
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


def test_parse_telemetry_line():
    sample = parse_log_line('123456,30.0,29.4,18,30.0,-30.1,19\r\n')
    assert (sample.esp32_ms, sample.left_rpm, sample.right_rpm) == (123456, 29.4, -30.1)


def test_parse_ignores_header_status_and_partial_lines():
    for line in ['ms,l_target_rpm,l_measured_rpm,l_pwm,r_target_rpm,r_measured_rpm,r_pwm',
                 'Motor PWM ready.', 'PID,1,2,3,4,5,6,7,8,9,10,11,12,13', '1234,3.0,2.', '']:
        assert parse_log_line(line) is None
