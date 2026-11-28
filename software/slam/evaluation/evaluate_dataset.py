"""Score a run on a Freiburg benchmark dataset with Kuemmerle's relation error.

    python evaluate_dataset.py ~/hotelslam_runs/bags/intel intel.relations ~/hotelslam_runs/slam/intel
writes metrics.json into the SLAM run folder.

We score three trajectories (each with odometry filling the gaps between graph nodes):
  online         what slam_toolbox estimated at each scan, as it went: what the
                 robot would have used live, before later loop closures fixed it
  final          the graph after the last optimization; this is what the
                 published benchmark numbers measure, and what the saved map is drawn from
  odometry_only  the robot's raw odometry, as a "no SLAM" reference

The published numbers have a SLAM pose for every scan. slam_toolbox (async, as
on our robot) skips scans when it is busy, so most relations fall between two
graph nodes and would partly measure the odometry used to bridge the gap. The
headline comparison therefore uses only relations whose two scans both became
graph nodes ("node relations"); the "all relations" numbers include the bridging.
"""

import argparse
import json
import os

import numpy as np

from evaluate_sim import load
from metrics.trajectory import final_poses, lookup, pose_between_nodes, relation_error


def is_node(times, node_times, tolerance_s=1e-3):
    """True where a time matches a graph node's scan time (timestamps differ by float rounding)."""
    return np.abs(lookup(times, node_times, node_times) - times) < tolerance_s


def evaluate(bag_dir, relations_path, slam_dir):
    relations = np.loadtxt(relations_path)[:, [0, 1, 2, 3, 7]]  # t1 t2 dx dy (dz roll pitch) dyaw
    odom = load(os.path.join(bag_dir, 'odometry.csv'))
    est = load(os.path.join(slam_dir, 'poses.csv'))
    stats = json.load(open(os.path.join(slam_dir, 'stats.json')))
    meta = json.load(open(os.path.join(bag_dir, 'meta.json')))

    # Relations before SLAM's first node cannot be scored.
    usable = relations[relations[:, :2].min(axis=1) >= est[0, 0]]
    slam_pose = pose_between_nodes(est[:, 0], est[:, 1:], odom[:, 0], odom[:, 1:])

    graph = load(os.path.join(slam_dir, 'graph_final.csv'))
    final = final_poses(est[:, 1:], graph[:, 1:3]) if len(graph) == len(est) else None

    def odom_pose(t):
        return tuple(lookup(np.array([t]), odom[:, 0], odom[:, 1:])[0])

    final_pose = pose_between_nodes(est[:, 0], final, odom[:, 0], odom[:, 1:]) if final is not None else None
    on_nodes = usable[is_node(usable[:, 0], est[:, 0]) & is_node(usable[:, 1], est[:, 0])]

    def score(relations):
        out = {'online': relation_error(relations, slam_pose),
               'odometry_only': relation_error(relations, odom_pose)}
        if final_pose:
            out['final'] = relation_error(relations, final_pose)
        return out

    result = {'dataset': meta['dataset'], 'nodes': len(est), 'scans': meta['scans'],
              'relations_total': len(relations), 'node_relations': score(on_nodes),
              'all_relations': score(usable)}
    if stats.get('cpu_s'):
        result['cpu'] = {'cpu_s': stats['cpu_s'], 'ms_per_node': round(1000 * stats['cpu_s'] / len(est), 1),
                         'pct_of_one_core_at_real_speed': round(100 * stats['cpu_s'] / meta['duration_s'], 1)}
    with open(os.path.join(slam_dir, 'metrics.json'), 'w') as f:
        json.dump(result, f, indent=2)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('bag_dir')
    parser.add_argument('relations')
    parser.add_argument('slam_dir')
    args = parser.parse_args()
    print(json.dumps(evaluate(args.bag_dir, args.relations, args.slam_dir), indent=2))


if __name__ == '__main__':
    main()
