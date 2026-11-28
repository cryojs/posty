"""Pictures of a simulated run, for the report and for debugging.

    python plots.py ~/hotelslam_runs/bags/baseline ~/hotelslam_runs/slam/baseline
writes overview.png into the SLAM run folder:
  top:    the SLAM map (black) over the real building (grey), with the true path
          (green), SLAM's path (blue) and wheel odometry alone (red). The SLAM map
          and path are placed with the best overall rotation + shift, like the
          "aligned" metrics; odometry is drawn from the true start.
  bottom: position error along the drive: SLAM aligned (solid), SLAM raw (dashed)
          and odometry alone (red)
"""

import argparse
import json
import os

import matplotlib

matplotlib.use('Agg')
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402

from evaluate_sim import in_start_frame, load, map_to_world  # noqa: E402
from hotelbot_slam.geometry import apply_similarity  # noqa: E402
from metrics.map_quality import load_wall_points  # noqa: E402
from metrics.trajectory import lookup  # noqa: E402
from simulator.make_bag import MAP_DIR  # noqa: E402
from simulator.world import GridWorld  # noqa: E402


def to_world(start, xy):
    x, y, th = start
    c, s = np.cos(th), np.sin(th)
    return xy @ np.array([[c, s], [-s, c]]) + np.array([x, y])


def overview(bag_dir, slam_dir, out_name='overview.png'):
    meta = json.load(open(os.path.join(bag_dir, 'meta.json')))
    start = tuple(meta['start_pose'])
    world = GridWorld(os.path.join(MAP_DIR, 'eng_lg.yaml'))
    truth = load(os.path.join(bag_dir, 'ground_truth.csv'))
    odom = load(os.path.join(bag_dir, 'odometry.csv'))
    est = load(os.path.join(slam_dir, 'poses.csv'))
    fit = map_to_world(bag_dir, slam_dir)

    fig, (top, bottom) = plt.subplots(2, 1, figsize=(16, 9), gridspec_kw={'height_ratios': [2, 1]})
    extent = [world.origin[0], world.origin[0] + world.width * world.resolution,
              world.origin[1], world.origin[1] + world.height * world.resolution]
    top.imshow(world.blocked, origin='lower', extent=extent, cmap='Greys', alpha=0.35)
    map_yaml = os.path.join(slam_dir, 'maps', 'floor_1', 'map.yaml')
    if os.path.exists(map_yaml):
        walls = apply_similarity(fit, load_wall_points(map_yaml))
        top.scatter(walls[:, 0], walls[:, 1], s=0.15, c='black', label='SLAM map')
    top.plot(truth[:, 1], truth[:, 2], 'g-', lw=1, label='true path')
    top.plot(*to_world(start, odom[:, 1:3]).T, 'r-', lw=0.7, alpha=0.6, label='wheel odometry only')
    top.plot(*apply_similarity(fit, est[:, 1:3]).T, 'b-', lw=1, label='SLAM (online), aligned')
    top.set_xlim(extent[0] - 5, extent[1] + 5)
    top.set_ylim(extent[2] - 10, extent[3] + 10)
    top.set_aspect('equal')
    top.legend(loc='upper right', fontsize=8)
    turned = np.degrees(fit[1] - start[2])
    top.set_title(f"{meta['scenario']}: {meta['settings']['description']}  (SLAM map turned {turned:.1f} deg overall)")

    truth_map = in_start_frame(start, truth[:, 1:])
    true_at = lookup(est[:, 0], truth[:, 0], truth_map)
    odom_at = lookup(est[:, 0], odom[:, 0], odom[:, 1:])
    t = est[:, 0] - est[0, 0]
    true_world = lookup(est[:, 0], truth[:, 0], truth[:, 1:3])
    bottom.plot(t, np.linalg.norm(apply_similarity(fit, est[:, 1:3]) - true_world, axis=1), 'b-',
                label='SLAM error (aligned)')
    bottom.plot(t, np.linalg.norm(est[:, 1:3] - true_at[:, :2], axis=1), 'b--', alpha=0.5, label='SLAM error (raw)')
    bottom.plot(t, np.linalg.norm(odom_at[:, :2] - true_at[:, :2], axis=1), 'r-', alpha=0.6, label='odometry error')
    bottom.set_yscale('log')
    bottom.set_xlabel('time (s)')
    bottom.set_ylabel('position error (m)')
    bottom.legend(fontsize=8)
    bottom.grid(alpha=0.3)
    fig.tight_layout()
    path = os.path.join(slam_dir, out_name)
    fig.savefig(path, dpi=110)
    plt.close(fig)
    return path


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('bag_dir')
    parser.add_argument('slam_dir')
    args = parser.parse_args()
    print(overview(args.bag_dir, args.slam_dir))


if __name__ == '__main__':
    main()
