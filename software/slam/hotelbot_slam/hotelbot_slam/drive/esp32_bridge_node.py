"""ROS 2 node: the Pi's only link to the drive ESP32 (protocol v1, see protocol_v1.py).

Owns the serial port. Publishes wheel odometry from the ESP32's signed Hall
counts and drives the wheels from velocity commands.

    in   cmd_vel          geometry_msgs/Twist   Nav2 (after the velocity smoother)
         cmd_vel_teleop   geometry_msgs/Twist   remote control from the web app; wins while fresh
    out  odom             nav_msgs/Odometry     and the odom -> base_link transform
         drive/state      std_msgs/String       JSON: connected, armed, faults, problem, source...
         web/velocity     std_msgs/String       JSON: smoothed velocity for the web app, 10 Hz (docs/velocity.md)
    srv  drive/arm        std_srvs/Trigger      a person enables the motors
         drive/stop       std_srvs/Trigger      stop and disarm

The motors stay disarmed until drive/arm is called (the control room's "enable
motors" button). Stops, faults, stale feedback and reconnects disarm them again.

Run:  ros2 run hotelbot_slam esp32_bridge --ros-args --params-file config/robot.yaml
Only one program may use the ESP32 port. Stop the HotelBot bench dashboard first:
    sudo systemctl stop hotelbot-wheel-bench
"""

import json
import math
import time

import rclpy
from geometry_msgs.msg import TransformStamped, Twist
from nav_msgs.msg import Odometry
from rclpy.node import Node
from rclpy.qos import DurabilityPolicy, QoSProfile
from std_msgs.msg import String
from std_srvs.srv import Trigger
from tf2_ros import TransformBroadcaster

from ..odometry.encoder_odometry import DriveGeometry, EncoderOdometry
from ..odometry.velocity import VelocityEstimator
from ..web.messages import velocity_json
from . import protocol_v1 as wire
from .bridge import DriveBridge, DriveLimits


def yaw_to_quaternion(yaw):
    return 0.0, 0.0, math.sin(yaw / 2), math.cos(yaw / 2)


def covariance(diagonal):
    matrix = [0.0] * 36
    matrix[::7] = diagonal
    return matrix


class Esp32Bridge(Node):
    def __init__(self):
        super().__init__('esp32_bridge')
        p = self.declare_parameter
        defaults = DriveGeometry()
        self.geometry = DriveGeometry(**{name: type(getattr(defaults, name))(p(name, getattr(defaults, name)).value)
                                         for name in DriveGeometry.__dataclass_fields__})
        limits_default = DriveLimits()
        limits = DriveLimits(**{name: float(p(name, getattr(limits_default, name)).value)
                                for name in DriveLimits.__dataclass_fields__})
        self.port = p('serial_port', '/dev/ttyUSB0').value
        self.odom_frame = p('odom_frame', 'odom').value
        self.base_frame = p('base_frame', 'base_link').value
        self.velocity_window_s = float(p('velocity_window_s', 0.4).value)

        self.serial = None
        self.bridge = DriveBridge(self.geometry, limits)
        self.odometry = EncoderOdometry(self.geometry)
        self.velocity = VelocityEstimator(self.geometry.track_width_m, self.velocity_window_s)
        self.reported = None

        self.odom_pub = self.create_publisher(Odometry, 'odom', 10)
        self.velocity_pub = self.create_publisher(String, 'web/velocity', 10)
        self.tf_pub = TransformBroadcaster(self)
        latched = QoSProfile(depth=1, durability=DurabilityPolicy.TRANSIENT_LOCAL)
        self.state_pub = self.create_publisher(String, 'drive/state', latched)
        self.last_state, self.last_state_at = None, 0.0
        self.create_subscription(Twist, 'cmd_vel', lambda m: self.on_twist('nav', m), 10)
        self.create_subscription(Twist, 'cmd_vel_teleop', lambda m: self.on_twist('teleop', m), 10)
        self.create_service(Trigger, 'drive/arm', self.on_arm)
        self.create_service(Trigger, 'drive/stop', self.on_stop)

        self.create_timer(0.01, self.read_serial)
        self.create_timer(wire.STATE_PERIOD_S, self.tick)
        self.create_timer(1.0, self.connect)
        self.create_timer(0.1, self.publish_velocity)
        self.connect()

    # --- serial port ------------------------------------------------------

    def connect(self):
        import serial  # pyserial; imported here so the rest is testable without it
        if self.serial is not None:
            return
        try:
            self.serial = serial.Serial(self.port, wire.BAUD, timeout=0, write_timeout=0.05)
        except serial.SerialException as e:
            self.report(f'Cannot open {self.port}: {e}. Retrying every second.')
            return
        self.bridge.port_opened(time.monotonic())
        self.odometry.rebaseline('Waiting for the ESP32 handshake.')
        self.get_logger().info(f'Opened the drive ESP32 on {self.port}')

    def lost(self, error):
        self.get_logger().error(f'Lost the ESP32 ({error}). Reconnecting.')
        try:
            self.serial.close()
        except Exception:  # noqa: BLE001  already gone
            pass
        self.serial = None
        self.bridge.port_lost()
        self.odometry.rebaseline('The ESP32 USB link was lost.')
        self.velocity.reset('The ESP32 USB link was lost.')

    def write(self, frames):
        import serial
        if self.serial is None or not frames:
            return
        try:
            self.serial.write(b''.join(frames))
        except (serial.SerialException, OSError) as e:
            self.lost(e)

    def read_serial(self):
        import serial
        if self.serial is None:
            return
        try:
            data = self.serial.read(4096)
        except (serial.SerialException, OSError) as e:
            self.lost(e)
            return
        if not data:
            return
        for state in self.bridge.on_bytes(data, time.monotonic()):
            velocity = self.odometry.update(state)
            self.report(self.odometry.unavailable)
            if velocity is not None:
                self.publish_odometry(*velocity)
                self.velocity.add(time.monotonic(), *self.odometry.step)
            elif self.odometry.unavailable is not None:
                self.velocity.reset(self.odometry.unavailable)

    def report(self, reason):
        if reason != self.reported:
            self.reported = reason
            if reason is None:
                self.get_logger().info('Publishing wheel odometry.')
            else:
                self.get_logger().warn(reason)

    # --- driving ------------------------------------------------------------

    def on_twist(self, source, msg):
        self.bridge.on_command(source, msg.linear.x, msg.angular.z, time.monotonic())

    def tick(self):
        now = time.monotonic()
        self.write(self.bridge.tick(now))
        status = self.bridge.status(now)
        if status != self.last_state or now - self.last_state_at >= 1.0:
            if self.last_state and status['problem'] and status['problem'] != self.last_state['problem']:
                self.get_logger().warn(status['problem'])
            self.last_state, self.last_state_at = status, now
            self.state_pub.publish(String(data=json.dumps(status)))

    def on_arm(self, _request, response):
        response.success, response.message = self.bridge.request_arm()
        return response

    def on_stop(self, _request, response):
        self.write(self.bridge.request_stop(time.monotonic()))
        response.success, response.message = True, 'Stopped. Enable the motors to drive again.'
        return response

    # --- odometry -------------------------------------------------------

    def publish_odometry(self, v, w):
        stamp = self.get_clock().now().to_msg()  # the Pi's clock, shared with the lidar
        x, y, yaw = self.odometry.pose
        qx, qy, qz, qw = yaw_to_quaternion(yaw)

        tf = TransformStamped()
        tf.header.stamp, tf.header.frame_id, tf.child_frame_id = stamp, self.odom_frame, self.base_frame
        tf.transform.translation.x, tf.transform.translation.y = x, y
        r = tf.transform.rotation
        r.x, r.y, r.z, r.w = qx, qy, qz, qw
        self.tf_pub.sendTransform(tf)

        odom = Odometry()
        odom.header.stamp, odom.header.frame_id, odom.child_frame_id = stamp, self.odom_frame, self.base_frame
        odom.pose.pose.position.x, odom.pose.pose.position.y = x, y
        odom.pose.pose.orientation = r
        odom.twist.twist.linear.x, odom.twist.twist.angular.z = v, w
        # Nominal commissioning variances (as in the HotelBot Pi odometry). Measure before fusing.
        odom.pose.covariance = covariance((0.0025, 0.0025, 1e6, 1e6, 1e6, 0.01))
        odom.twist.covariance = covariance((0.0225, 1e6, 1e6, 1e6, 1e6, 0.09))
        self.odom_pub.publish(odom)

    def publish_velocity(self):
        """Smoothed velocity for the web app, 10 times a second, valid or not (docs/velocity.md)."""
        snapshot = self.velocity.snapshot(time.monotonic())
        stamp = self.get_clock().now().nanoseconds / 1e9
        self.velocity_pub.publish(String(data=velocity_json(snapshot, self.velocity_window_s, stamp)))


def main():
    rclpy.init()
    node = Esp32Bridge()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        if node.serial is not None:
            node.write(node.bridge.request_stop(time.monotonic(), 'The bridge shut down.'))
            node.serial.close()
        node.destroy_node()
        rclpy.try_shutdown()
