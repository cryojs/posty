"""navigation.launch.py comes up on the ENG map, and Nav2's commands pass through the collision check.

Needs ROS 2 and Nav2. No ESP32 or lidar: static transforms stand in for odometry
and localization, and the test publishes the lidar scans itself.
"""

import math
import os
import signal
import subprocess
import time
from pathlib import Path

import pytest
import rclpy
from geometry_msgs.msg import Twist
from lifecycle_msgs.srv import GetState
from sensor_msgs.msg import LaserScan

DOMAIN = '123'
MAP = Path(__file__).resolve().parents[3] / 'map' / 'eng_lg.yaml'
NAV2_NODES = ['map_server', 'amcl', 'controller_server', 'smoother_server', 'planner_server',
              'behavior_server', 'velocity_smoother', 'collision_monitor_nav', 'bt_navigator']


def start(*cmd):
    return subprocess.Popen(list(cmd), env=dict(os.environ, ROS_DOMAIN_ID=DOMAIN), start_new_session=True)


def stop(process):
    process.send_signal(signal.SIGINT)
    try:
        process.wait(timeout=20)
    except subprocess.TimeoutExpired:
        os.killpg(process.pid, signal.SIGKILL)


@pytest.fixture
def nav2():
    processes = [
        start('ros2', 'run', 'tf2_ros', 'static_transform_publisher', '--x', '10', '--y', '17',
              '--frame-id', 'map', '--child-frame-id', 'odom'),
        start('ros2', 'run', 'tf2_ros', 'static_transform_publisher',
              '--frame-id', 'odom', '--child-frame-id', 'base_link'),
        start('ros2', 'launch', 'hotelbot_slam', 'navigation.launch.py', f'map:={MAP}', 'start_odometry:=false'),
    ]
    os.environ['ROS_DOMAIN_ID'] = DOMAIN
    rclpy.init()
    node = rclpy.create_node('navigation_test')
    yield node
    node.destroy_node()
    rclpy.try_shutdown()
    for process in reversed(processes):
        stop(process)


def lifecycle_state(node, name):
    client = node.create_client(GetState, f'{name}/get_state')
    if not client.wait_for_service(timeout_sec=1.0):
        return 'no service'
    future = client.call_async(GetState.Request())
    rclpy.spin_until_future_complete(node, future, timeout_sec=2.0)
    return future.result().current_state.label if future.result() else 'no answer'


def scan_message(node):
    scan = LaserScan()
    scan.header.frame_id = 'base_laser'
    scan.header.stamp = node.get_clock().now().to_msg()
    scan.angle_min, scan.angle_max = -math.pi, math.pi
    scan.angle_increment = 2 * math.pi / 360
    scan.range_min, scan.range_max = 0.02, 12.0
    scan.ranges = [8.0] * 360
    return scan


def test_nav2_comes_up_and_is_collision_checked(nav2):
    deadline = time.monotonic() + 60
    states = {}
    while time.monotonic() < deadline:
        states = {name: lifecycle_state(nav2, name) for name in NAV2_NODES}
        if all(state == 'active' for state in states.values()):
            break
        time.sleep(1.0)
    assert all(state == 'active' for state in states.values()), f'Nav2 did not come up: {states}'

    # What the velocity smoother would send reaches esp32_bridge's /cmd_vel through the monitor.
    scans = nav2.create_publisher(LaserScan, 'scan', 10)
    smoothed = nav2.create_publisher(Twist, 'cmd_vel_smoothed', 10)
    out = []
    nav2.create_subscription(Twist, 'cmd_vel', lambda m: out.append(m.linear.x), 10)
    twist = Twist()
    twist.linear.x = 0.3
    end = time.monotonic() + 3.0
    while time.monotonic() < end:
        scans.publish(scan_message(nav2))
        smoothed.publish(twist)
        rclpy.spin_once(nav2, timeout_sec=0.1)
    assert out and abs(out[-1] - 0.3) < 1e-6, f'Nav2 commands did not reach /cmd_vel: {out[-5:]}'
