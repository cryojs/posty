"""Convert a classic 2D SLAM benchmark log (CARMEN .clf) into a ROS 2 bag.

The Freiburg SLAM benchmark (Kuemmerle et al. 2009) provides real robot
recordings (Intel Research Lab, ACES building, MIT CSAIL, Freiburg building 79)
plus hand-checked "relations": the true motion between pairs of moments. We
replay them through our exact mapping setup and score the result against
those relations, so our numbers can be compared with the published tables.

Each FLASER line holds one laser scan plus the odometry pose at that moment:
    FLASER n r1 ... rn  x y theta  odom_x odom_y odom_theta  timestamp host logger_time
The scanners cover 180 degrees in front of the robot.

    python -m datasets.carmen_to_bag intel.clf --out ~/hotelslam_runs/bags/intel
writes bag/ (/scan + /tf), odometry.csv and meta.json.
"""

import argparse
import csv
import json
import math
import os
import shutil

from rclpy.serialization import serialize_message
from sensor_msgs.msg import LaserScan

from simulator.make_bag import odom_tf, open_bag, stamp

NO_RETURN_M = 50.0  # these logs report "nothing hit" as ~80 m; treat anything this far as no return


def read_flaser(path):
    """Yield (timestamp, ranges, odom_pose) for every FLASER line."""
    with open(path) as f:
        for line in f:
            if not line.startswith('FLASER'):
                continue
            fields = line.split()
            n = int(fields[1])
            ranges = [float(r) for r in fields[2:2 + n]]
            odom = tuple(float(v) for v in fields[2 + n + 3:2 + n + 6])
            yield float(fields[2 + n + 6]), ranges, odom


def scan_msg(t, ranges):
    n = len(ranges)
    step = math.pi / (n - 1 if n % 2 else n)  # 181/361 beams span 180 deg inclusive; 180/360 do not
    msg = LaserScan()
    msg.header.stamp, msg.header.frame_id = stamp(t), 'laser'
    msg.angle_min, msg.angle_increment = -math.pi / 2, step
    msg.angle_max = -math.pi / 2 + step * (n - 1)
    msg.range_min, msg.range_max = 0.05, NO_RETURN_M
    msg.ranges = [r if 0.05 < r < NO_RETURN_M else math.inf for r in ranges]
    return msg


def convert(clf_path, out_dir):
    shutil.rmtree(out_dir, ignore_errors=True)
    os.makedirs(out_dir)
    writer = open_bag(os.path.join(out_dir, 'bag'))
    odom_rows = []
    for t, ranges, odom in read_flaser(clf_path):
        ns = int(t * 1e9)
        # Odometry first, so the transform for this scan already exists when the scan arrives.
        writer.write('/tf', serialize_message(odom_tf(t, odom)), ns)
        writer.write('/scan', serialize_message(scan_msg(t, ranges)), ns)
        odom_rows.append((t, *odom))
    writer.close()
    with open(os.path.join(out_dir, 'odometry.csv'), 'w', newline='') as f:
        csv.writer(f).writerows([('t', 'x', 'y', 'theta'), *odom_rows])
    meta = {'dataset': os.path.basename(clf_path), 'scans': len(odom_rows),
            'duration_s': round(odom_rows[-1][0] - odom_rows[0][0], 1), 'settings': {'laser_x': 0.0}}
    with open(os.path.join(out_dir, 'meta.json'), 'w') as f:
        json.dump(meta, f, indent=2)
    return meta


def main():
    parser = argparse.ArgumentParser(description='Convert a CARMEN .clf log to a ROS 2 bag.')
    parser.add_argument('clf')
    parser.add_argument('--out', required=True)
    args = parser.parse_args()
    print(convert(args.clf, os.path.expanduser(args.out)))


if __name__ == '__main__':
    main()
