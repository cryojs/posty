"""Run the real wheel_odometry node against a fake ESP32 (a pseudo-terminal) and check /odom.

The fake ESP32 streams the same CSV the firmware prints after `log on`: both
wheels at 60 RPM for 2 s (straight), then opposite directions (spin in place).
"""

import math
import os
import pty
import select
import subprocess
import time

import pytest
import rclpy
from nav_msgs.msg import Odometry

DIAMETER, TRACK = 0.2, 0.5
CIRCUMFERENCE = math.pi * DIAMETER


def esp32_lines():
    ms = 1000
    yield 'Motor PWM ready.'
    yield 'ms,l_target_rpm,l_measured_rpm,l_pwm,r_target_rpm,r_measured_rpm,r_pwm'
    for _ in range(21):  # 2 s straight at 60 RPM = 2 wheel turns
        yield f'{ms},60.0,60.0,20,60.0,60.0,20'
        ms += 100
    spin_rpm = (math.pi * TRACK / 4) / CIRCUMFERENCE * 60  # a quarter turn of the robot in 1 s
    for _ in range(10):
        yield f'{ms},0,{-spin_rpm:.4f},20,0,{spin_rpm:.4f},20'
        ms += 100


@pytest.fixture
def fake_esp32():
    controller, device = pty.openpty()
    yield controller, os.ttyname(device)
    for fd in (controller, device):
        try:
            os.close(fd)
        except OSError:
            pass  # a test may already have "unplugged" it


def start_node(port):
    env = dict(os.environ, ROS_DOMAIN_ID='120')
    return subprocess.Popen(['ros2', 'run', 'hotelbot_slam', 'wheel_odometry', '--ros-args',
                             '-p', f'serial_port:={port}', '-p', f'wheel_diameter_m:={DIAMETER}',
                             '-p', f'track_width_m:={TRACK}'], env=env)


def stop_node(node):
    node.terminate()
    node.wait(timeout=10)


def test_odometry_node_integrates_esp32_telemetry(fake_esp32):
    controller, port = fake_esp32
    node = start_node(port)
    os.environ['ROS_DOMAIN_ID'] = '120'
    rclpy.init()
    listener = rclpy.create_node('odom_listener')
    received = []
    listener.create_subscription(Odometry, 'odom', received.append, 100)
    try:
        ready, _, _ = select.select([controller], [], [], 10.0)  # wait for the node to start
        assert ready and node.poll() is None, 'wheel_odometry did not start'
        assert b'log on' in os.read(controller, 100), 'node should ask the firmware to stream telemetry'
        for line in esp32_lines():
            os.write(controller, (line + '\r\n').encode())
            rclpy.spin_once(listener, timeout_sec=0.02)
        end = time.monotonic() + 2.0
        while time.monotonic() < end:
            rclpy.spin_once(listener, timeout_sec=0.05)
    finally:
        stop_node(node)
        listener.destroy_node()
        rclpy.try_shutdown()

    assert received, 'no /odom messages'
    last = received[-1].pose.pose
    yaw = 2 * math.atan2(last.orientation.z, last.orientation.w)
    assert last.position.x == pytest.approx(2 * CIRCUMFERENCE, abs=1e-3)
    assert last.position.y == pytest.approx(0.0, abs=1e-3)
    assert yaw == pytest.approx(math.pi / 2, abs=1e-3)


def test_node_survives_the_esp32_being_unplugged(fake_esp32):
    controller, port = fake_esp32
    node = start_node(port)
    try:
        ready, _, _ = select.select([controller], [], [], 10.0)
        assert ready, 'wheel_odometry did not start'
        os.close(controller)  # unplug
        time.sleep(2.0)
        assert node.poll() is None, 'node crashed when the ESP32 disappeared'
    finally:
        stop_node(node)


def test_node_waits_for_a_missing_esp32():
    node = start_node('/dev/does-not-exist')
    try:
        time.sleep(4.0)
        assert node.poll() is None, 'node should keep retrying instead of exiting'
    finally:
        stop_node(node)
