"""2D pose math shared by every part of the SLAM code.

A pose is (x, y, theta): position in meters and heading in radians,
counter-clockwise from +x (ROS convention). We store poses as plain tuples or
numpy rows so they are easy to print and test.

Two operations do almost all the work:
  compose(a, b)  "start at a, then move by b (measured in a's own frame)"
  between(a, b)  "how do I get from a to b, measured in a's frame" (the inverse of compose)
"""

import math

import numpy as np


def wrap_angle(theta):
    """Map any angle into [-pi, pi)."""
    return (theta + math.pi) % (2 * math.pi) - math.pi


def compose(a, b):
    """Pose b expressed in pose a's frame -> pose in the world frame."""
    ax, ay, ath = a
    bx, by, bth = b
    c, s = math.cos(ath), math.sin(ath)
    return (ax + c * bx - s * by, ay + s * bx + c * by, wrap_angle(ath + bth))


def inverse(a):
    """The pose that undoes a: compose(a, inverse(a)) == (0, 0, 0)."""
    x, y, th = a
    c, s = math.cos(th), math.sin(th)
    return (-c * x - s * y, s * x - c * y, wrap_angle(-th))


def between(a, b):
    """Relative motion from a to b, measured in a's frame."""
    return compose(inverse(a), b)


def fit_similarity(source, target, allow_scale=True):
    """Best rotation + translation (+ optional uniform scale) mapping source points onto target.

    This is Umeyama's least-squares method (1991). Used to line up two maps from
    matching landmark points, and to align an estimated trajectory with ground truth.

    source, target: (N, 2) arrays of matching points, N >= 2.
    Returns (scale, theta, tx, ty) so that target ~= scale * R(theta) @ source + t.
    """
    src = np.asarray(source, dtype=float)
    dst = np.asarray(target, dtype=float)
    if src.shape != dst.shape or src.shape[0] < 2:
        raise ValueError('need at least two matching points')
    mu_s, mu_d = src.mean(axis=0), dst.mean(axis=0)
    s_c, d_c = src - mu_s, dst - mu_d
    cov = d_c.T @ s_c / len(src)
    u, sing, vt = np.linalg.svd(cov)
    flip = np.diag([1.0, np.sign(np.linalg.det(u @ vt))])  # forbid reflections
    rot = u @ flip @ vt
    var_s = (s_c ** 2).sum() / len(src)
    scale = float(np.trace(np.diag(sing) @ flip) / var_s) if allow_scale else 1.0
    t = mu_d - scale * rot @ mu_s
    return scale, math.atan2(rot[1, 0], rot[0, 0]), float(t[0]), float(t[1])


def apply_similarity(transform, points):
    """Apply (scale, theta, tx, ty) from fit_similarity to (N, 2) points."""
    scale, theta, tx, ty = transform
    c, s = math.cos(theta), math.sin(theta)
    pts = np.asarray(points, dtype=float)
    return scale * pts @ np.array([[c, s], [-s, c]]) + np.array([tx, ty])
