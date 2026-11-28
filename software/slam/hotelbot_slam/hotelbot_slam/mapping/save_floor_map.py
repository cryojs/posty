"""Save the map slam_toolbox has built so far, as one floor of the building.

Run this at the end of a mapping drive, while mapping.launch.py is still running:

    ros2 run hotelbot_slam save_floor_map --floor 1 --maps-dir ~/hotelbot_maps

It writes two things into <maps-dir>/floor_<n>/:
  map.pgm + map.yaml       the occupancy grid image. AMCL and Nav2 use this for deliveries.
  map.posegraph + .data    slam_toolbox's full pose graph, so mapping can be resumed
                           later to extend or fix the floor without starting over.

We write map.pgm/map.yaml ourselves from the /map topic instead of calling
slam_toolbox's save_map service. That service launches a separate map_saver
program, which failed intermittently in our tests; reading /map directly has
no moving parts.
"""

import argparse
import math
import os

import numpy as np
import rclpy
import yaml
from nav_msgs.msg import OccupancyGrid
from rclpy.qos import DurabilityPolicy, QoSProfile, ReliabilityPolicy
from slam_toolbox.srv import SerializePoseGraph

from ..ros_utils import call

# The standard ROS map image encoding (same thresholds as nav2's map_saver).
OCCUPIED_THRESH, FREE_THRESH = 0.65, 0.25
WALL, FREE, UNKNOWN = 0, 254, 205


def wait_for_map(node, timeout_s=15.0):
    latest = []
    qos = QoSProfile(depth=1, durability=DurabilityPolicy.TRANSIENT_LOCAL, reliability=ReliabilityPolicy.RELIABLE)
    node.create_subscription(OccupancyGrid, '/map', latest.append, qos)
    end = node.get_clock().now().nanoseconds + timeout_s * 1e9
    while not latest and node.get_clock().now().nanoseconds < end:
        rclpy.spin_once(node, timeout_sec=0.1)
    if not latest:
        raise RuntimeError('no /map received. Is slam_toolbox running and has it seen a scan?')
    return latest[-1]


def grid_to_image(msg):
    """OccupancyGrid (row 0 at the bottom, values -1..100) -> PGM pixels (row 0 at the top)."""
    occ = np.array(msg.data, dtype=np.int16).reshape(msg.info.height, msg.info.width)
    image = np.full(occ.shape, UNKNOWN, dtype=np.uint8)
    image[(occ >= 0) & (occ < FREE_THRESH * 100)] = FREE
    image[occ > OCCUPIED_THRESH * 100] = WALL
    return np.flipud(image)


def write_map(msg, base):
    image = grid_to_image(msg)
    with open(base + '.pgm', 'wb') as f:
        f.write(f'P5\n{image.shape[1]} {image.shape[0]}\n255\n'.encode())
        f.write(image.tobytes())
    o = msg.info.origin
    yaw = 2 * math.atan2(o.orientation.z, o.orientation.w)
    meta = {'image': os.path.basename(base) + '.pgm', 'mode': 'trinary', 'resolution': msg.info.resolution,
            'origin': [o.position.x, o.position.y, yaw], 'negate': 0,
            'occupied_thresh': OCCUPIED_THRESH, 'free_thresh': FREE_THRESH}
    with open(base + '.yaml', 'w') as f:
        yaml.safe_dump(meta, f, default_flow_style=None)


def save_floor(node, maps_dir, floor):
    folder = os.path.join(os.path.expanduser(maps_dir), f'floor_{floor}')
    os.makedirs(folder, exist_ok=True)
    base = os.path.join(folder, 'map')

    write_map(wait_for_map(node), base)
    serialize = SerializePoseGraph.Request(filename=base)
    if call(node, SerializePoseGraph, '/slam_toolbox/serialize_map',
            serialize).result != SerializePoseGraph.Response.RESULT_SUCCESS:
        raise RuntimeError('serialize_map failed to write the pose graph')
    return folder


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--floor', required=True, help='floor number or name, e.g. 1')
    parser.add_argument('--maps-dir', default='~/hotelbot_maps')
    args = parser.parse_args()

    rclpy.init()
    node = rclpy.create_node('save_floor_map')
    try:
        folder = save_floor(node, args.maps_dir, args.floor)
        print(f'Saved floor {args.floor} to {folder}')
    finally:
        node.destroy_node()
        rclpy.try_shutdown()
