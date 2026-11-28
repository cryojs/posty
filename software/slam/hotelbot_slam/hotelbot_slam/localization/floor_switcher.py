"""Switch the robot to another floor's map after an elevator ride.

During deliveries the robot does not build maps. It localizes with AMCL in a
map saved earlier (see mapping/save_floor_map.py). Each floor has its own map,
so when the elevator doors open on a new floor we:
  1. tell the map server to load that floor's map, and
  2. tell AMCL where the robot is on it. The robot is standing at the elevator
     door, whose position on every floor is written in building.yaml.

Run (after localization.launch.py):
    ros2 run hotelbot_slam switch_floor --floor 2 --building config/building.yaml
"""

import argparse
import math
import os

import rclpy
import yaml
from geometry_msgs.msg import PoseWithCovarianceStamped
from nav2_msgs.srv import LoadMap

from ..ros_utils import call

# How unsure we are about the door pose. AMCL spreads its particles this much.
DOOR_POSITION_STD_M = 0.25
DOOR_HEADING_STD_RAD = math.radians(10)


def load_building(path):
    with open(os.path.expanduser(path)) as f:
        building = yaml.safe_load(f)
    maps_dir = os.path.expanduser(building['maps_dir'])
    floors = {}
    for name, floor in building['floors'].items():
        floors[str(name)] = {
            'map_yaml': os.path.join(maps_dir, f'floor_{name}', 'map.yaml'),
            'elevator_door': tuple(floor['elevator_door']),  # x, y, yaw in that floor's map
        }
    return floors


def initial_pose_msg(x, y, yaw):
    msg = PoseWithCovarianceStamped()
    msg.header.frame_id = 'map'  # stamp left at zero: "as of the latest data", whatever the clock
    msg.pose.pose.position.x, msg.pose.pose.position.y = x, y
    msg.pose.pose.orientation.z, msg.pose.pose.orientation.w = math.sin(yaw / 2), math.cos(yaw / 2)
    msg.pose.covariance[0] = msg.pose.covariance[7] = DOOR_POSITION_STD_M ** 2
    msg.pose.covariance[35] = DOOR_HEADING_STD_RAD ** 2
    return msg


def switch_floor(node, floor):
    response = call(node, LoadMap, '/map_server/load_map', LoadMap.Request(map_url=floor['map_yaml']))
    if response.result != LoadMap.Response.RESULT_SUCCESS:
        raise RuntimeError(f"map_server could not load {floor['map_yaml']} (code {response.result})")

    # AMCL listens on /initialpose, the same topic RViz's "2D Pose Estimate" button uses.
    publisher = node.create_publisher(PoseWithCovarianceStamped, '/initialpose', 1)
    msg = initial_pose_msg(*floor['elevator_door'])
    for _ in range(50):  # wait up to 5 s for AMCL to connect so the message is not lost
        if publisher.get_subscription_count() > 0:
            break
        rclpy.spin_once(node, timeout_sec=0.1)
    publisher.publish(msg)
    rclpy.spin_once(node, timeout_sec=0.2)


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--floor', required=True)
    parser.add_argument('--building', required=True, help='path to building.yaml')
    args = parser.parse_args()

    floors = load_building(args.building)
    if args.floor not in floors:
        raise SystemExit(f'Floor {args.floor} is not in {args.building}. Known: {sorted(floors)}')

    rclpy.init()
    node = rclpy.create_node('floor_switcher')
    try:
        switch_floor(node, floors[args.floor])
        print(f'Now on floor {args.floor}')
    finally:
        node.destroy_node()
        rclpy.try_shutdown()
