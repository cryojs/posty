"""Checks on the test harness itself: if a metric or the simulator is wrong, every result is wrong.

    cd software/slam/evaluation && python -m pytest -q tests
"""

import math

import numpy as np
import pytest

from hotelbot_slam.geometry import between, compose, wrap_angle
from metrics.trajectory import ate, final_poses, pose_between_nodes, relation_error, rpe
from simulator.robot import OdometryErrors, WheelOdometry, follow_path
from simulator.world import Lidar, ray_circle


def square_path(n=400, side=10.0):
    """Poses driving around a 10 m square, counter-clockwise."""
    poses, pose = [], (0.0, 0.0, 0.0)
    for i in range(n):
        poses.append(pose)
        turn = math.pi / 2 if (i + 1) % (n // 4) == 0 else 0.0
        pose = compose(pose, (4 * side / n, 0.0, turn))
    return np.array(poses)


class TinyWorld:
    """A 10 x 10 m room with walls on all sides, 0.1 m cells, origin at (0, 0)."""
    resolution, origin, height, width = 0.1, np.zeros(2), 100, 100

    def __init__(self):
        self.blocked = np.zeros((100, 100), dtype=bool)
        self.blocked[[0, -1], :] = self.blocked[:, [0, -1]] = True

    def to_cell(self, xy):
        cr = np.floor((np.asarray(xy) - self.origin) / self.resolution).astype(int)
        return cr[..., 1], cr[..., 0]

    def is_blocked(self, xy):
        r, c = self.to_cell(xy)
        inside = (r >= 0) & (r < 100) & (c >= 0) & (c < 100)
        out = np.ones(np.shape(r), dtype=bool)
        out[inside] = self.blocked[r[inside], c[inside]]
        return out


def test_perfect_estimate_scores_zero():
    truth = square_path()
    assert ate(truth[:, :2], truth[:, :2])['rmse_m'] == 0
    assert rpe(truth, truth)['trans_mean_m'] == 0


def test_alignment_forgives_a_rotated_copy_but_raw_error_does_not():
    truth = square_path()
    rotated = np.array([compose((1.0, 2.0, 0.3), tuple(p)) for p in truth])
    assert ate(rotated[:, :2], truth[:, :2], align=True)['rmse_m'] < 1e-9
    assert ate(rotated[:, :2], truth[:, :2])['rmse_m'] > 1.0
    assert rpe(rotated, truth)['trans_mean_m'] < 1e-9  # relative motion is unchanged by a global rotation


def test_relation_error_measures_a_known_offset():
    truth = square_path()
    shifted = truth.copy()
    shifted[200:, 0] += 0.5  # the estimate jumps 0.5 m sideways halfway round
    relations = [(i, i + 10, *between(tuple(truth[i]), tuple(truth[i + 10]))) for i in range(len(truth) - 10)]

    assert relation_error(relations, lambda t: tuple(truth[int(t)]))['trans_m'] < 1e-9
    result = relation_error(relations, lambda t: tuple(shifted[int(t)]))
    assert result['trans_max_m'] == pytest.approx(0.5, abs=1e-6)  # only relations spanning the jump are off


def test_odometry_fills_gaps_between_graph_nodes():
    truth = square_path()
    times = np.arange(len(truth), dtype=float)
    nodes = np.arange(0, len(truth), 25)
    pose_at = pose_between_nodes(times[nodes], truth[nodes], times, truth)
    for t in (0, 13, 137, 399):
        assert np.allclose(pose_at(t), truth[t], atol=1e-9)


def test_a_node_a_hair_after_t_still_counts_as_the_node_at_t():
    truth = square_path()
    times = np.arange(len(truth), dtype=float)
    nodes = np.arange(0, len(truth), 25)
    bad_odometry = truth * 0  # if the gap were bridged with this, the pose would be far off
    pose_at = pose_between_nodes(times[nodes] + 1e-7, truth[nodes], times, bad_odometry)
    assert np.allclose(pose_at(100.0), truth[100], atol=1e-9)


def test_final_poses_recover_heading_of_a_rotated_graph():
    online = square_path()
    final = np.array([compose((0.0, 0.0, 0.2), tuple(p)) for p in online])
    assert np.allclose(final_poses(online, final[:, :2])[:, 2], final[:, 2], atol=1e-9)


def test_lidar_measures_distance_to_walls():
    lidar = Lidar(beams=4, noise_std=0.0)  # beams at -180, -90, 0, +90 degrees
    ranges, _ = lidar.scan(TinyWorld(), (5.0, 5.0, 0.0))
    assert np.allclose(ranges, [4.9, 4.9, 4.9, 4.9], atol=0.05)


def test_people_block_beams():
    assert ray_circle(np.array([-3.0, 0.0]), np.array([[1.0, 0.0], [0.0, 1.0]]), 0.5).tolist() == [2.5, math.inf]


def test_perfect_odometry_matches_the_true_path():
    path = np.array([[0, 0], [5, 0], [5, 5], [0, 5]], dtype=float)
    odom = WheelOdometry(OdometryErrors(0, 0, 0), np.random.default_rng(0))
    start, worst = None, 0.0
    for true_pose, forward, turn in follow_path(path):
        start = start or true_pose
        x, y, th = compose(start, odom.pose)
        worst = max(worst, abs(x - true_pose[0]), abs(y - true_pose[1]), abs(wrap_angle(th - true_pose[2])))
        odom.step(forward * 0.02, turn * 0.02, 0.02)
    assert worst < 1e-6
