"""Test deliveries: localize with AMCL in a map that SLAM built earlier.

This is the second half of how the robot works. First a mapping drive builds
and saves the floor map (run_slam.py does that on a simulated drive). Then, on
a different drive, the robot only localizes in that saved map. We run our real
localization.launch.py and switch_floor tool, then compare AMCL's estimate
with where the robot truly was on that map.

    python run_localization.py --mapping-bag ~/hotelslam_runs/bags/baseline \
        --mapping-run ~/hotelslam_runs/results/scenarios/baseline_run0 \
        --delivery-bag ~/hotelslam_runs/bags/delivery_run --out ~/hotelslam_runs/results/localization/nominal

--start-error "0.3,5" gives AMCL a starting pose 0.3 m and 5 degrees off,
like a robot that is roughly but not exactly at the elevator door.
"""

import argparse
import json
import math
import os
import subprocess
import tempfile
import time

import numpy as np
import rclpy
import yaml
from geometry_msgs.msg import PoseWithCovarianceStamped

from evaluate_sim import load, map_to_world
from hotelbot_slam.geometry import compose, wrap_angle
from metrics.trajectory import lookup
from run_slam import start, stop, wait_until_active, yaw_of


def world_to_map(transform, poses):
    """Move true (building-frame) poses onto the SLAM map using the inverse of map_to_world."""
    _, theta, tx, ty = transform
    c, s = math.cos(theta), math.sin(theta)
    xy = (poses[:, :2] - [tx, ty]) @ np.array([[c, -s], [s, c]])
    return np.column_stack([xy, [wrap_angle(p - theta) for p in poses[:, 2]]])


def localization_errors(amcl, truth_on_map):
    err = np.linalg.norm(amcl[:, 1:3] - truth_on_map[:, :2], axis=1)
    heading = np.degrees(np.abs([wrap_angle(a - b) for a, b in zip(amcl[:, 3], truth_on_map[:, 2])]))
    settled = np.nonzero(err < 0.2)[0]
    return {'updates': len(err), 'mean_m': float(err.mean()), 'median_m': float(np.median(err)),
            'p95_m': float(np.percentile(err, 95)), 'max_m': float(err.max()),
            'pct_time_over_0.3m': float(100 * (err > 0.3).mean()),
            'heading_mean_deg': float(heading.mean()), 'heading_max_deg': float(heading.max()),
            'seconds_to_first_below_0.2m': float(amcl[settled[0], 0] - amcl[0, 0]) if len(settled) else None}


def run(mapping_bag, mapping_run, delivery_bag, out, start_error, rate):
    os.makedirs(out, exist_ok=True)
    map_yaml = os.path.join(mapping_run, 'maps', 'floor_1', 'map.yaml')
    transform = map_to_world(mapping_bag, mapping_run)
    truth = load(os.path.join(delivery_bag, 'ground_truth.csv'))
    truth_on_map = world_to_map(transform, truth[:, 1:])
    laser_x = json.load(open(os.path.join(delivery_bag, 'meta.json')))['settings']['laser_x']

    # Starting pose for AMCL: the true start, pushed off by the requested error.
    dist, deg = start_error
    door = compose(tuple(truth_on_map[0]), (dist * math.cos(1.0), dist * math.sin(1.0), math.radians(deg)))
    building = {'maps_dir': os.path.join(mapping_run, 'maps'),
                'floors': {1: {'elevator_door': [float(v) for v in door]}}}
    building_path = tempfile.NamedTemporaryFile('w', suffix='.yaml', delete=False).name
    with open(building_path, 'w') as f:
        yaml.safe_dump(building, f)

    launch = start(['ros2', 'launch', 'hotelbot_slam', 'localization.launch.py', f'map:={map_yaml}',
                    'use_sim_time:=true', 'start_odometry:=false', 'laser_frame:=laser', f'laser_x:={laser_x}'],
                   os.path.join(out, 'localization.log'))
    rclpy.init()
    node = rclpy.create_node('amcl_recorder')
    poses = []
    node.create_subscription(PoseWithCovarianceStamped, '/amcl_pose', lambda m: poses.append(
        (m.header.stamp.sec + m.header.stamp.nanosec * 1e-9, m.pose.pose.position.x,
         m.pose.pose.position.y, yaw_of(m.pose.pose.orientation))), 100)
    try:
        wait_until_active(node, 'amcl')  # map_server and AMCL come up through the lifecycle manager
        switch = subprocess.run(['ros2', 'run', 'hotelbot_slam', 'switch_floor', '--floor', '1',
                                 '--building', building_path], capture_output=True, text=True)
        player = start(['ros2', 'bag', 'play', os.path.join(delivery_bag, 'bag'), '--clock', '100', '--delay', '3',
                        '--rate', str(rate)], os.path.join(out, 'play.log'))
        while player.poll() is None:
            rclpy.spin_once(node, timeout_sec=0.1)
        end = time.monotonic() + 3
        while time.monotonic() < end:
            rclpy.spin_once(node, timeout_sec=0.1)
    finally:
        stop(launch)
        node.destroy_node()
        rclpy.try_shutdown()

    result = {'start_error': {'m': dist, 'deg': deg}, 'switch_floor_ok': switch.returncode == 0,
              'switch_floor_output': (switch.stdout + switch.stderr).strip()[-300:]}
    if poses:
        amcl = np.array(poses)
        result.update(localization_errors(amcl, lookup(amcl[:, 0], truth[:, 0], truth_on_map)))
    else:
        result['error'] = 'AMCL published no poses'
    np.savetxt(os.path.join(out, 'amcl_poses.csv'), np.array(poses).reshape(-1, 4), delimiter=',',
               header='t,x,y,theta', comments='')
    with open(os.path.join(out, 'metrics.json'), 'w') as f:
        json.dump(result, f, indent=2)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--mapping-bag', required=True)
    parser.add_argument('--mapping-run', required=True)
    parser.add_argument('--delivery-bag', required=True)
    parser.add_argument('--out', required=True)
    parser.add_argument('--start-error', default='0.3,5', help='meters,degrees')
    parser.add_argument('--rate', type=float, default=2.0)
    args = parser.parse_args()
    error = tuple(float(v) for v in args.start_error.split(','))
    print(json.dumps(run(args.mapping_bag, args.mapping_run, args.delivery_bag, args.out, error, args.rate),
                     indent=2))


if __name__ == '__main__':
    main()
