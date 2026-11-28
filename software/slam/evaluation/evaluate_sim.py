"""Score one simulated run: trajectory error, drift, map accuracy and CPU use.

    python evaluate_sim.py ~/hotelslam_runs/bags/baseline ~/hotelslam_runs/slam/baseline
writes metrics.json into the SLAM run folder.

Everything is compared in SLAM's map frame. That frame starts where the robot
started, so we move the ground truth into it with the true start pose.

Each error is reported twice:
  raw      as SLAM produced it
  aligned  after the best rotation + shift of SLAM's path onto the true path.
           A map that is only rotated as a whole (SLAM cannot know which way
           is north) navigates perfectly well, so `aligned` is the number that
           matters for the robot; `raw` shows how much the map turned overall.
"""

import argparse
import json
import os

import numpy as np

from hotelbot_slam.geometry import between, fit_similarity
from metrics.map_quality import map_quality
from metrics.trajectory import ate, lookup, rpe
from simulator.make_bag import MAP_DIR
from simulator.world import GridWorld


def load(path):
    return np.loadtxt(path, delimiter=',', skiprows=1, ndmin=2)


def in_start_frame(start, rows):
    return np.array([between(start, tuple(r)) for r in rows])


def map_to_world(bag_dir, slam_dir):
    """Best rotation + shift taking this run's SLAM map frame onto the true building frame.

    Fitted between the final graph node positions (what the map is drawn from)
    and the true positions at the same moments.
    """
    truth = load(os.path.join(bag_dir, 'ground_truth.csv'))
    est = load(os.path.join(slam_dir, 'poses.csv'))
    graph = load(os.path.join(slam_dir, 'graph_final.csv'))
    drawn_from = graph[:, 1:3] if len(graph) == len(est) else est[:, 1:3]
    return fit_similarity(drawn_from, lookup(est[:, 0], truth[:, 0], truth[:, 1:3]), allow_scale=False)


def evaluate(bag_dir, slam_dir):
    meta = json.load(open(os.path.join(bag_dir, 'meta.json')))
    stats = json.load(open(os.path.join(slam_dir, 'stats.json')))
    start = tuple(meta['start_pose'])
    truth = load(os.path.join(bag_dir, 'ground_truth.csv'))
    odom = load(os.path.join(bag_dir, 'odometry.csv'))
    est = load(os.path.join(slam_dir, 'poses.csv'))

    truth_t, truth_map = truth[:, 0], in_start_frame(start, truth[:, 1:])
    true_at_nodes = lookup(est[:, 0], truth_t, truth_map)
    odom_at_nodes = lookup(est[:, 0], odom[:, 0], odom[:, 1:])

    result = {
        'scenario': meta['scenario'], 'distance_m': meta['distance_m'], 'nodes': len(est),
        'online': {'ate': ate(est[:, 1:3], true_at_nodes[:, :2]),
                   'ate_aligned': ate(est[:, 1:3], true_at_nodes[:, :2], align=True),
                   'rpe_10m': rpe(est[:, 1:], true_at_nodes)},
        'odometry_only': {'ate': ate(odom_at_nodes[:, :2], true_at_nodes[:, :2]),
                          'rpe_10m': rpe(odom_at_nodes, true_at_nodes)},
    }

    # Graph nodes after the final optimization, matched to poses.csv by order (ids count up from 0).
    graph = load(os.path.join(slam_dir, 'graph_final.csv'))
    if len(graph) == len(est):
        result['final'] = {'ate': ate(graph[:, 1:3], true_at_nodes[:, :2]),
                           'ate_aligned': ate(graph[:, 1:3], true_at_nodes[:, :2], align=True)}
    else:
        result['final'] = {'error': f'{len(graph)} graph nodes vs {len(est)} poses; cannot pair them'}

    map_yaml = os.path.join(slam_dir, 'maps', 'floor_1', 'map.yaml')
    if os.path.exists(map_yaml):
        world = GridWorld(os.path.join(MAP_DIR, 'eng_lg.yaml'))
        observed = np.load(os.path.join(bag_dir, 'observed_walls.npy'))
        best_fit = map_to_world(bag_dir, slam_dir)
        result['map'] = {'raw': map_quality(map_yaml, world, (1.0, start[2], start[0], start[1]), observed),
                         'aligned': map_quality(map_yaml, world, best_fit, observed),
                         'map_rotation_deg': round(float(np.degrees(best_fit[1] - start[2])), 2)}

    real_time_s = meta['duration_s']
    if stats.get('cpu_s'):
        result['cpu'] = {'cpu_s': stats['cpu_s'], 'ms_per_node': round(1000 * stats['cpu_s'] / len(est), 1),
                         'pct_of_one_core_at_real_speed': round(100 * stats['cpu_s'] / real_time_s, 1)}
    with open(os.path.join(slam_dir, 'metrics.json'), 'w') as f:
        json.dump(result, f, indent=2)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('bag_dir')
    parser.add_argument('slam_dir')
    args = parser.parse_args()
    print(json.dumps(evaluate(args.bag_dir, args.slam_dir), indent=2))


if __name__ == '__main__':
    main()
