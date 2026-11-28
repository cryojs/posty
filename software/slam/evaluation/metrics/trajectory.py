"""How far off is the estimated path? Three standard ways to measure it.

ATE  (absolute trajectory error): at each moment, the distance between where SLAM
     thinks the robot is and where it really is. One number for "how wrong is
     the map overall". Needs ground truth, so simulation only.
RPE  (relative pose error): drive a fixed distance (say 10 m); how wrong is the
     estimated motion over that stretch? This is drift, independent of where
     the errors started. (Sturm et al. 2012, the TUM benchmark.)
Relation error (Kuemmerle et al. 2009): like RPE, but between pairs of moments
     that experts matched by hand in real recorded datasets. This is how the
     Freiburg 2D SLAM benchmark scores algorithms, so our numbers can be compared
     with their published tables. Translation and rotation are reported separately.
"""

import math

import numpy as np

from hotelbot_slam.geometry import apply_similarity, between, compose, fit_similarity, wrap_angle


def lookup(times, table_times, table_values):
    """Rows of table_values at the given times (nearest timestamp; ours match exactly)."""
    idx = np.searchsorted(table_times, times).clip(1, len(table_times) - 1)
    idx -= (times - table_times[idx - 1]) < (table_times[idx] - times)
    return table_values[idx]


def ate(est_xy, true_xy, align=False):
    """Position error statistics (m). align=True first rotates/shifts est onto truth."""
    est = apply_similarity(fit_similarity(est_xy, true_xy, allow_scale=False), est_xy) if align else est_xy
    err = np.linalg.norm(est - true_xy, axis=1)
    return {'rmse_m': float(np.sqrt((err ** 2).mean())), 'mean_m': float(err.mean()),
            'max_m': float(err.max()), 'final_m': float(err[-1])}


def rpe(est, truth, segment_m=10.0):
    """Drift over every stretch of `segment_m` meters driven (est, truth: N x 3 poses)."""
    driven = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(truth[:, :2], axis=0), axis=1))])
    trans, rot = [], []
    for i in range(len(truth)):
        j = np.searchsorted(driven, driven[i] + segment_m)
        if j >= len(truth):
            break
        de, dt = between(est[i], est[j]), between(truth[i], truth[j])
        trans.append(math.hypot(de[0] - dt[0], de[1] - dt[1]))
        rot.append(abs(wrap_angle(de[2] - dt[2])))
    trans, rot = np.array(trans), np.degrees(rot)
    return {'segment_m': segment_m, 'trans_mean_m': float(trans.mean()), 'trans_max_m': float(trans.max()),
            'trans_pct': float(100 * trans.mean() / segment_m), 'rot_mean_deg': float(rot.mean()),
            'rot_max_deg': float(rot.max())}


def relation_error(relations, pose_at):
    """Kuemmerle et al. 2009, Eq. 4, with absolute errors (their Tables 1 and 2).

    relations: rows (t1, t2, dx, dy, dtheta), the hand-checked true motion from t1 to t2
               in the robot's frame at t1. pose_at(t) returns our estimated pose at time t.
    """
    trans, rot = [], []
    for t1, t2, dx, dy, dth in relations:
        est = between(pose_at(t1), pose_at(t2))
        err = between((dx, dy, dth), est)  # the paper's  delta_est (-) delta_true
        trans.append(math.hypot(err[0], err[1]))
        rot.append(abs(err[2]))
    trans, rot = np.array(trans), np.degrees(rot)
    if not len(trans):
        return {'relations': 0}
    # The paper reports mean +- std; we add the median because a few failed relations
    # (e.g. across one bad loop closure) can dominate a mean over a few hundred.
    return {'relations': len(trans), 'trans_m': float(trans.mean()), 'trans_std_m': float(trans.std()),
            'trans_median_m': float(np.median(trans)), 'trans_max_m': float(trans.max()),
            'rot_deg': float(rot.mean()), 'rot_std_deg': float(rot.std()),
            'rot_median_deg': float(np.median(rot)), 'rot_max_deg': float(rot.max())}


def final_poses(online, final_xy, window=5):
    """Full final poses from final node positions.

    slam_toolbox reports where each graph node ended up after the last
    optimization, but only its position. We recover the heading by looking at
    how the node and its neighbours moved between the online and final
    estimates: the rotation that best maps those online positions onto their
    final positions is how much that part of the path turned.
    """
    out = np.empty((len(online), 3))
    for i in range(len(online)):
        lo, hi = max(0, i - window), min(len(online), i + window + 1)
        turn = fit_similarity(online[lo:hi, :2], final_xy[lo:hi], allow_scale=False)[1]
        out[i] = (*final_xy[i], wrap_angle(online[i, 2] + turn))
    return out


def pose_between_nodes(node_times, node_poses, odom_times, odom_poses):
    """Estimated pose at any time: last SLAM node before t, plus the odometry since then.

    slam_toolbox only estimates poses at the scans it adds to its graph. To get a pose
    at another moment we start from the latest graph node and add the wheel motion
    from that node's time to the requested time.
    """
    def pose_at(t):
        # The 0.1 ms tolerance makes a node count as "at t" despite float rounding of timestamps.
        k = max(0, np.searchsorted(node_times, t + 1e-4, side='right') - 1)
        odom_k = lookup(np.array([node_times[k]]), odom_times, odom_poses)[0]
        odom_t = lookup(np.array([t]), odom_times, odom_poses)[0]
        return compose(tuple(node_poses[k]), between(tuple(odom_k), tuple(odom_t)))
    return pose_at
