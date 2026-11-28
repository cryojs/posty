"""ROS 2 node: ESP32 wheel speeds -> /odom and the odom -> base_link transform.

slam_toolbox and AMCL both need this transform. It answers "how far has the
robot moved since it started, according to the wheels". SLAM then publishes a
second transform, map -> odom, that corrects the wheels' drift. Together they
give map -> odom -> base_link: where the robot is on the map.

Run:  ros2 run hotelbot_slam wheel_odometry --ros-args --params-file config/robot.yaml
"""

import math

import rclpy
from geometry_msgs.msg import TransformStamped
from nav_msgs.msg import Odometry
from rclpy.node import Node
from tf2_ros import TransformBroadcaster

from .esp32_telemetry import parse_log_line
from .kinematics import WheelGeometry, body_motion, integrate, rpm_to_distance

MAX_GAP_S = 0.5  # longer gaps mean we lost data; skip rather than guess the motion


def yaw_to_quaternion(yaw):
    return 0.0, 0.0, math.sin(yaw / 2), math.cos(yaw / 2)


class WheelOdometryNode(Node):
    def __init__(self):
        super().__init__('wheel_odometry')
        self.geometry = WheelGeometry(
            self.declare_parameter('wheel_diameter_m', 0.165).value,
            self.declare_parameter('track_width_m', 0.50).value)
        self.odom_frame = self.declare_parameter('odom_frame', 'odom').value
        self.base_frame = self.declare_parameter('base_frame', 'base_link').value
        self.port = self.declare_parameter('serial_port', '/dev/ttyUSB0').value
        self.baud = self.declare_parameter('baud', 115200).value

        self.serial, self.buffer = None, ''
        self.pose = (0.0, 0.0, 0.0)
        self.last = None  # previous WheelSample
        self.odom_pub = self.create_publisher(Odometry, 'odom', 10)
        self.tf_pub = TransformBroadcaster(self)
        self.create_timer(0.01, self.read_serial)
        self.create_timer(1.0, self.connect)  # (re)connects whenever the ESP32 is missing
        self.connect()

    def connect(self):
        """Open the serial port and ask the firmware to stream wheel speeds."""
        import serial  # pyserial; imported here so the math above is testable without it
        if self.serial is not None:
            return
        try:
            self.serial = serial.Serial(self.port, self.baud, timeout=0)
            self.serial.write(b'log on\n')
            self.buffer, self.last = '', None
            self.get_logger().info(f'Reading wheel speeds from {self.port}')
        except serial.SerialException as e:
            self.get_logger().error(f'Cannot open {self.port}: {e}. Retrying every second.',
                                    throttle_duration_sec=10.0)

    def read_serial(self):
        import serial
        if self.serial is None:
            return
        try:
            self.buffer += self.serial.read(4096).decode('ascii', errors='ignore')
        except serial.SerialException as e:  # USB cable bumped, ESP32 reset...
            self.get_logger().error(f'Lost the ESP32 ({e}). Reconnecting.')
            self.serial.close()
            self.serial = None
            return
        *lines, self.buffer = self.buffer.split('\n')
        for line in lines:
            sample = parse_log_line(line)
            if sample:
                self.on_sample(sample)

    def on_sample(self, sample):
        previous, self.last = self.last, sample
        if previous is None:
            return
        dt = (sample.esp32_ms - previous.esp32_ms) / 1000.0
        if not 0 < dt <= MAX_GAP_S:
            self.get_logger().warn(f'Skipping odometry step with dt={dt:.3f}s')
            return
        d_left = rpm_to_distance(sample.left_rpm, dt, self.geometry)
        d_right = rpm_to_distance(sample.right_rpm, dt, self.geometry)
        d_forward, d_theta = body_motion(d_left, d_right, self.geometry.track_width_m)
        self.pose = integrate(self.pose, d_forward, d_theta)
        self.publish(d_forward / dt, d_theta / dt)

    def publish(self, v, w):
        stamp = self.get_clock().now().to_msg()  # the Pi's clock, shared with the lidar
        x, y, yaw = self.pose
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
        # Rough uncertainty for consumers that read it (x, y, yaw on the diagonal).
        odom.pose.covariance[0] = odom.pose.covariance[7] = 0.01
        odom.pose.covariance[35] = 0.03
        self.odom_pub.publish(odom)


def main():
    rclpy.init()
    node = WheelOdometryNode()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        if node.serial is not None:
            node.serial.close()
        node.destroy_node()
        rclpy.try_shutdown()
