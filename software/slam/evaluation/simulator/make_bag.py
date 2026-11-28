"""Turn a scenario into a ROS 2 bag that looks like a recording from the real robot.

The bag contains exactly what slam_toolbox gets on the robot:
  /scan  sensor_msgs/LaserScan, 10 Hz, frame `laser`
  /tf    odom -> base_link from (imperfect) wheel odometry, 20 Hz
Next to it we save, for scoring:
  ground_truth.csv     true pose at every scan (world frame); the robot never knows this
  odometry.csv         the wheel-odometry pose at every scan (same as in /tf)
  observed_walls.npy   wall cells the lidar actually saw (for map recall)
  meta.json            scenario settings, start pose, distance driven

    python -m simulator.make_bag baseline --out ~/hotelslam_runs/bags
"""

import argparse
import csv
import json
import math
import os
import shutil
from dataclasses import asdict

import numpy as np
import rosbag2_py
from builtin_interfaces.msg import Time
from geometry_msgs.msg import TransformStamped
from rclpy.serialization import serialize_message
from sensor_msgs.msg import LaserScan
from tf2_msgs.msg import TFMessage

from hotelbot_slam.geometry import compose

from .people import Crowd
from .robot import WheelOdometry, follow_path
from .routes import inflate, plan_route
from .scenarios import SCENARIOS
from .world import GridWorld, Lidar

HERE = os.path.dirname(os.path.abspath(__file__))
MAP_DIR = os.path.normpath(os.path.join(HERE, '..', '..', '..', 'map'))
SIM_DT, ODOM_PERIOD, SCAN_PERIOD = 0.02, 0.05, 0.1
T0 = 1000.0  # bag time of the first message; avoids special-casing time zero


def stamp(t):
    return Time(sec=int(t), nanosec=int(round((t % 1) * 1e9)) % 1_000_000_000)


def odom_tf(t, pose):
    tf = TransformStamped()
    tf.header.stamp, tf.header.frame_id, tf.child_frame_id = stamp(t), 'odom', 'base_link'
    tf.transform.translation.x, tf.transform.translation.y = pose[0], pose[1]
    tf.transform.rotation.z, tf.transform.rotation.w = math.sin(pose[2] / 2), math.cos(pose[2] / 2)
    return TFMessage(transforms=[tf])


def scan_msg(t, ranges, lidar):
    msg = LaserScan()
    msg.header.stamp, msg.header.frame_id = stamp(t), 'laser'
    msg.angle_min = float(lidar.angles[0])
    msg.angle_increment = float(lidar.angles[1] - lidar.angles[0])
    msg.angle_max = float(lidar.angles[-1])
    msg.scan_time, msg.range_min, msg.range_max = SCAN_PERIOD, lidar.min_range, lidar.max_range
    msg.ranges = ranges.tolist()
    return msg


def open_bag(path):
    writer = rosbag2_py.SequentialWriter()
    writer.open(rosbag2_py.StorageOptions(uri=path, storage_id='mcap'),
                rosbag2_py.ConverterOptions('cdr', 'cdr'))
    for i, (name, kind) in enumerate([('/scan', 'sensor_msgs/msg/LaserScan'), ('/tf', 'tf2_msgs/msg/TFMessage')]):
        writer.create_topic(rosbag2_py.TopicMetadata(id=i, name=name, type=kind, serialization_format='cdr'))
    return writer


def simulate(name, out_dir):
    sc = SCENARIOS[name]
    rng = np.random.default_rng(sc.seed)
    world = GridWorld(os.path.join(MAP_DIR, 'eng_lg.yaml'))
    with open(os.path.join(MAP_DIR, 'destinations.json')) as f:
        places = json.load(f)['destinations']
    route = plan_route(world, [(places[s]['x_m'], places[s]['y_m']) for s in sc.stops])
    lidar = Lidar(noise_std=sc.lidar_noise_std, dropout=sc.beam_dropout)
    crowd = Crowd(world, ~inflate(world, 0.3), sc.people, rng)
    odom = WheelOdometry(sc.odometry, rng)
    mount = (sc.laser_x, 0.0, sc.laser_yaw)

    folder = os.path.join(out_dir, name)
    shutil.rmtree(folder, ignore_errors=True)
    os.makedirs(folder)
    writer = open_bag(os.path.join(folder, 'bag'))
    truth_rows, odom_rows, seen_cells = [], [], set()
    t, next_odom, next_scan, start, driven = 0.0, 0.0, 0.0, None, 0.0

    for true_pose, forward, turn in follow_path(route, SIM_DT, sc.speed):
        start = start or true_pose
        odom_pose = odom.pose  # odometry starts at (0, 0, 0) exactly where the robot starts
        if t >= next_odom:
            writer.write('/tf', serialize_message(odom_tf(T0 + t, odom_pose)), int((T0 + t) * 1e9))
            next_odom += ODOM_PERIOD
        if t >= next_scan:
            next_scan += SCAN_PERIOD
            ranges, walls = lidar.scan(world, compose(true_pose, mount), crowd.obstacles(), rng)
            seen_cells.update(zip(*map(np.ndarray.tolist, world.to_cell(walls))))
            truth_rows.append((T0 + t, *true_pose))
            odom_rows.append((T0 + t, *odom_pose))
            if rng.random() >= sc.scan_drop_rate:
                writer.write('/scan', serialize_message(scan_msg(T0 + t, ranges, lidar)), int((T0 + t) * 1e9))
        # Move everything forward one step.
        odom.step(forward * SIM_DT, turn * SIM_DT, SIM_DT)
        crowd.step(SIM_DT)
        driven += abs(forward) * SIM_DT
        t += SIM_DT
    writer.close()

    with open(os.path.join(folder, 'ground_truth.csv'), 'w', newline='') as f:
        csv.writer(f).writerows([('t', 'x', 'y', 'theta'), *truth_rows])
    with open(os.path.join(folder, 'odometry.csv'), 'w', newline='') as f:
        csv.writer(f).writerows([('t', 'x', 'y', 'theta'), *odom_rows])
    np.save(os.path.join(folder, 'observed_walls.npy'), np.array(sorted(seen_cells), dtype=np.int32))
    meta = {'scenario': name, 'settings': asdict(sc), 'start_pose': list(start),
            'distance_m': round(driven, 1), 'duration_s': round(t, 1), 'scans': len(truth_rows)}
    with open(os.path.join(folder, 'meta.json'), 'w') as f:
        json.dump(meta, f, indent=2)
    return meta


def main():
    parser = argparse.ArgumentParser(description='Simulate a scenario into a ROS 2 bag.')
    parser.add_argument('scenarios', nargs='+', choices=sorted(SCENARIOS))
    parser.add_argument('--out', default=os.path.expanduser('~/hotelslam_runs/bags'))
    args = parser.parse_args()
    for name in args.scenarios:
        meta = simulate(name, args.out)
        print(f"{name}: {meta['distance_m']} m in {meta['duration_s']} s, {meta['scans']} scans")


if __name__ == '__main__':
    main()
