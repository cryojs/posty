"""Run the real esp32_bridge node against the mock ESP32 on a pseudo-terminal. Needs ROS 2.

Arms it through drive/arm, drives with /cmd_vel_teleop, and checks /odom and drive/state.
"""

import json
import os
import pty
import select
import subprocess
import threading
import time

import pytest
import rclpy
from geometry_msgs.msg import Twist
from nav_msgs.msg import Odometry
from std_msgs.msg import String
from std_srvs.srv import Trigger

from hotelbot_slam.drive.mock_esp32 import MockEsp32

DOMAIN = '121'


class PtyEsp32:
    """MockEsp32 served on a pseudo-terminal from a background thread."""

    def __init__(self):
        self.controller, self.device = pty.openpty()
        self.port = os.ttyname(self.device)
        self.mock, self.start = MockEsp32(), time.monotonic()
        self.running = True
        self.thread = threading.Thread(target=self.serve, daemon=True)
        self.thread.start()

    def serve(self):
        while self.running:
            try:
                readable, _, _ = select.select([self.controller], [], [], 0.005)
                now = time.monotonic() - self.start
                if readable:
                    os.write(self.controller, self.mock.receive(os.read(self.controller, 4096), now))
                os.write(self.controller, self.mock.tick(now))
            except OSError:
                return

    def unplug(self):
        self.running = False
        self.thread.join(timeout=1)
        for fd in (self.controller, self.device):
            try:
                os.close(fd)
            except OSError:
                pass


@pytest.fixture
def esp32():
    fake = PtyEsp32()
    yield fake
    fake.unplug()


@pytest.fixture
def ros():
    os.environ['ROS_DOMAIN_ID'] = DOMAIN
    rclpy.init()
    node = rclpy.create_node('bridge_test')
    yield node
    node.destroy_node()
    rclpy.try_shutdown()


def start_bridge(port):
    env = dict(os.environ, ROS_DOMAIN_ID=DOMAIN)
    return subprocess.Popen(['ros2', 'run', 'hotelbot_slam', 'esp32_bridge', '--ros-args',
                             '-p', f'serial_port:={port}'], env=env)


def spin_for(node, seconds, every=None):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if every:
            every()
        rclpy.spin_once(node, timeout_sec=0.02)


def call(node, client):
    assert client.wait_for_service(timeout_sec=10), f'{client.srv_name} not available'
    future = client.call_async(Trigger.Request())
    rclpy.spin_until_future_complete(node, future, timeout_sec=5)
    return future.result()


def test_arm_drive_and_odometry(esp32, ros):
    bridge = start_bridge(esp32.port)
    odom, states, velocity = [], [], []
    ros.create_subscription(Odometry, 'odom', odom.append, 50)
    ros.create_subscription(String, 'drive/state', lambda m: states.append(json.loads(m.data)), 10)
    ros.create_subscription(String, 'web/velocity', lambda m: velocity.append(json.loads(m.data)), 10)
    teleop = ros.create_publisher(Twist, 'cmd_vel_teleop', 10)
    try:
        spin_for(ros, 3.0)
        assert states and states[-1]['handshaken'] and not states[-1]['armed'], 'should start disarmed'
        assert not esp32.mock.armed
        assert call(ros, ros.create_client(Trigger, 'drive/arm')).success
        spin_for(ros, 0.5)
        assert esp32.mock.armed

        forward = Twist()
        forward.linear.x = 0.2
        spin_for(ros, 2.0, every=lambda: teleop.publish(forward))
        assert odom and odom[-1].pose.pose.position.x > 0.2
        assert states[-1]['source'] == 'teleop'
        assert velocity and velocity[-1]['valid'], velocity[-1:] or 'no /web/velocity'
        assert 0.1 < velocity[-1]['linear_mps'] <= 0.25
        assert velocity[-1]['distance_m'] > 0.2

        assert call(ros, ros.create_client(Trigger, 'drive/stop')).success
        spin_for(ros, 0.5, every=lambda: teleop.publish(forward))
        assert not esp32.mock.armed
    finally:
        bridge.terminate()
        bridge.wait(timeout=10)


def test_survives_being_unplugged(esp32):
    bridge = start_bridge(esp32.port)
    try:
        time.sleep(3.0)
        esp32.unplug()
        time.sleep(2.0)
        assert bridge.poll() is None, 'the bridge crashed when the ESP32 disappeared'
    finally:
        bridge.terminate()
        bridge.wait(timeout=10)


def test_waits_for_a_missing_esp32():
    bridge = start_bridge('/dev/does-not-exist')
    try:
        time.sleep(4.0)
        assert bridge.poll() is None, 'the bridge should keep retrying instead of exiting'
    finally:
        bridge.terminate()
        bridge.wait(timeout=10)
