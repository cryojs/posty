"""ROS 2 node: publish what the web control room needs as small JSON topics.

See messages.py for the topics. Start it with rosbridge (robot.launch.py does both):
    ros2 run hotelbot_slam web_bridge --ros-args -p alignment_file:=$HOME/hotelbot_maps/floor_1/alignment.json \
        -p landmarks_file:=$HOME/hotelbot_maps/floor_1/landmarks.json
Landmarks (named spots on the SLAM map) are in landmarks.py.
"""

import rclpy
from rclpy.duration import Duration
from rclpy.node import Node
from rclpy.qos import DurabilityPolicy, QoSProfile, qos_profile_sensor_data
from rclpy.time import Time
from sensor_msgs.msg import LaserScan
from std_msgs.msg import String
from tf2_ros import Buffer, TransformException, TransformListener

from .landmarks import Landmarks
from .messages import alignment_json, pose_json, scan_json, yaw_from_quaternion


class WebBridge(Node):
    def __init__(self):
        super().__init__('web_bridge')
        self.map_frame = self.declare_parameter('map_frame', 'map').value
        self.base_frame = self.declare_parameter('base_frame', 'base_link').value
        pose_hz = self.declare_parameter('pose_rate_hz', 10.0).value
        self.scan_period = 1.0 / self.declare_parameter('scan_rate_hz', 5.0).value
        alignment_file = self.declare_parameter('alignment_file', '').value
        landmarks_file = self.declare_parameter('landmarks_file', '').value

        self.tf = Buffer()
        self.tf_listener = TransformListener(self.tf, self)
        latched = QoSProfile(depth=1, durability=DurabilityPolicy.TRANSIENT_LOCAL)
        self.pose_pub = self.create_publisher(String, 'web/pose', 10)
        self.scan_pub = self.create_publisher(String, 'web/scan', 5)
        self.alignment_pub = self.create_publisher(String, 'web/alignment', latched)
        self.alignment_pub.publish(String(data=alignment_json(alignment_file)))
        self.landmarks = Landmarks(landmarks_file)
        self.landmarks_pub = self.create_publisher(String, 'web/landmarks', latched)
        self.landmarks_pub.publish(String(data=self.landmarks.json()))
        self.create_subscription(String, 'web/landmark_edit', self.on_landmark_edit, 10)
        if self.landmarks.problem:
            self.get_logger().warn(f'Landmarks: {self.landmarks.problem}. Starting with none.')
        self.get_logger().info(f'{len(self.landmarks.items)} landmarks, saved in {landmarks_file or "(memory only)"}')
        self.last_scan = None
        self.create_subscription(LaserScan, 'scan', self.on_scan, qos_profile_sensor_data)
        self.create_timer(1.0 / pose_hz, self.publish_pose)

    def lookup(self, frame, stamp=None):
        """(x, y, yaw) of `frame` on the map, or None while localization is not running yet."""
        try:
            t = self.tf.lookup_transform(self.map_frame, frame, stamp or Time(),
                                         timeout=Duration(seconds=0.05 if stamp else 0.0))
        except TransformException:
            return None
        p, q = t.transform.translation, t.transform.rotation
        return p.x, p.y, yaw_from_quaternion(q.x, q.y, q.z, q.w)

    def publish_pose(self):
        pose = self.lookup(self.base_frame)
        if pose:
            stamp = self.get_clock().now().nanoseconds / 1e9
            self.pose_pub.publish(String(data=pose_json(*pose, stamp)))

    def on_landmark_edit(self, msg):
        try:
            self.get_logger().info('Landmarks: ' + self.landmarks.edit(msg.data))
        except (ValueError, OSError) as e:
            self.get_logger().warn(f'Landmark edit refused: {e}')
            return
        self.landmarks_pub.publish(String(data=self.landmarks.json()))

    def on_scan(self, scan):
        now = self.get_clock().now()
        if self.last_scan is not None and (now - self.last_scan).nanoseconds / 1e9 < self.scan_period:
            return
        pose = self.lookup(scan.header.frame_id, Time.from_msg(scan.header.stamp)) \
            or self.lookup(scan.header.frame_id)
        if pose is None:
            return
        self.last_scan = now
        self.scan_pub.publish(String(data=scan_json(*pose, scan.angle_min, scan.angle_increment,
                                                    scan.range_max, scan.ranges)))


def main():
    rclpy.init()
    node = WebBridge()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()
