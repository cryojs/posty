"""Remote control through the lidar collision check, with the real launch wiring. Needs ROS 2 and Nav2.

Starts esp32_bridge + collision_monitor_teleop the way the robot does (launch_helpers.py),
against the mock ESP32 on a pseudo-terminal, then puts a pretend wall in front of the
lidar and checks what reaches the wheels.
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
from nav_msgs.msg import Odometry
from sensor_msgs.msg import LaserScan
from std_srvs.srv import Trigger

from test_esp32_bridge_node import PtyEsp32, call, spin_for

DOMAIN = '122'
LAUNCH = Path(__file__).resolve().parent / 'teleop_safety.launch.py'
FAR = 8.0


class Robot:
    """A test node: fake lidar, remote control, and what comes out the other side."""

    def __init__(self, node):
        self.node = node
        self.wall_ahead = None  # metres from base_link to a wall straight ahead, or None
        self.lidar_on = True
        self.safe, self.odom = [], []
        self.scan_pub = node.create_publisher(LaserScan, 'scan', 10)
        self.teleop_pub = node.create_publisher(Twist, 'cmd_vel_teleop', 10)
        node.create_subscription(Twist, 'cmd_vel_teleop_safe',
                                 lambda m: self.safe.append((time.monotonic(), m.linear.x, m.angular.z)), 50)
        node.create_subscription(Odometry, 'odom', self.odom.append, 50)
        node.create_timer(0.1, self.publish_scan)

    def publish_scan(self):
        if not self.lidar_on:
            return
        scan = LaserScan()
        scan.header.frame_id = 'base_laser'
        scan.header.stamp = self.node.get_clock().now().to_msg()
        scan.angle_min, scan.angle_max = -math.pi, math.pi
        scan.angle_increment = 2 * math.pi / 360
        scan.range_min, scan.range_max = 0.02, 12.0
        ranges = []
        for i in range(360):
            angle = scan.angle_min + i * scan.angle_increment
            hit = FAR
            if self.wall_ahead is not None and abs(angle) < math.radians(40):
                hit = min(FAR, self.wall_ahead / math.cos(angle))
            ranges.append(hit)
        scan.ranges = ranges
        self.scan_pub.publish(scan)

    def drive(self, linear, angular=0.0, seconds=2.0):
        """Hold a remote-control command; returns (seconds in, v, w) for everything the monitor let through.

        After a stop, the monitor publishes zeros for stop_pub_timeout (1 s) and then goes
        quiet, and esp32_bridge treats the quiet as zero too.
        """
        twist = Twist()
        twist.linear.x, twist.angular.z = linear, angular
        first = len(self.safe)
        start = next_send = time.monotonic()
        while time.monotonic() - start < seconds:
            if time.monotonic() >= next_send:
                self.teleop_pub.publish(twist)
                next_send += 0.1
            rclpy.spin_once(self.node, timeout_sec=0.01)
        return [(t - start, v, w) for t, v, w in self.safe[first:]]

    def x(self):
        return self.odom[-1].pose.pose.position.x


@pytest.fixture
def robot():
    esp32 = PtyEsp32()
    env = dict(os.environ, ROS_DOMAIN_ID=DOMAIN)
    launch = subprocess.Popen(['ros2', 'launch', str(LAUNCH), f'esp32_port:={esp32.port}'],
                              env=env, start_new_session=True)
    os.environ['ROS_DOMAIN_ID'] = DOMAIN
    rclpy.init()
    node = rclpy.create_node('collision_test')
    try:
        bot = Robot(node)
        spin_for(node, 6.0)  # bridge handshake + lifecycle manager activating the monitor
        assert call(node, node.create_client(Trigger, 'drive/arm')).success, 'could not arm the mock ESP32'
        yield bot
    finally:
        node.destroy_node()
        rclpy.try_shutdown()
        launch.send_signal(signal.SIGINT)
        try:
            launch.wait(timeout=15)
        except subprocess.TimeoutExpired:
            os.killpg(launch.pid, signal.SIGKILL)
        esp32.unplug()


def after(out, seconds):
    """The speeds let through once the command had been held this long."""
    speeds = [v for t, v, _ in out if t >= seconds]
    assert speeds, f'nothing came out of collision_monitor_teleop after {seconds} s: {out}'
    return speeds


def test_remote_control_is_collision_checked(robot):
    # Nothing in the way: the command goes through unchanged and the wheels turn.
    start = robot.x()
    assert all(abs(v - 0.2) < 1e-6 for v in after(robot.drive(0.2), 0.4))
    assert robot.x() - start > 0.1, 'the robot did not move with a clear path'

    # A wall 0.5 m ahead (0.27 m from the front edge): slowed, but still moving.
    robot.wall_ahead = 0.5
    speeds = after(robot.drive(0.3), 0.4)
    assert all(0.05 < v < 0.29 for v in speeds), f'expected a slowdown, got {speeds}'

    # 0.3 m ahead is inside the 15 cm stop margin: driving into it is refused...
    robot.wall_ahead = 0.3
    speeds = after(robot.drive(0.2), 0.4)
    assert all(v == 0.0 for v in speeds), f'expected a stop, got {speeds}'
    held = robot.x()
    robot.drive(0.2, seconds=1.5)
    assert abs(robot.x() - held) < 0.02, 'the wheels kept turning towards the wall'

    # ...but backing away from it is allowed.
    speeds = after(robot.drive(-0.2), 0.4)
    assert all(v < -0.1 for v in speeds), f'reversing away should be allowed, got {speeds}'


def test_lidar_going_quiet_stops_remote_control(robot):
    assert all(v > 0.1 for v in after(robot.drive(0.2), 0.4))
    robot.lidar_on = False
    speeds = after(robot.drive(0.2, seconds=3.0), 1.6)  # source_timeout is 1 s
    assert all(v == 0.0 for v in speeds), f'a dead lidar should stop the robot, got {speeds}'
