import math

import numpy as np
import pytest

from hotelbot_slam.geometry import apply_similarity, between, compose, fit_similarity, inverse, wrap_angle


def close(a, b, tol=1e-9):
    return all(abs(wrap_angle(x - y) if i == 2 else x - y) < tol for i, (x, y) in enumerate(zip(a, b)))


def test_wrap_angle_stays_in_range():
    for theta in np.linspace(-20, 20, 101):
        wrapped = wrap_angle(theta)
        assert -math.pi <= wrapped < math.pi
        assert math.isclose(math.cos(wrapped), math.cos(theta), abs_tol=1e-12)


def test_compose_moves_in_the_poses_own_frame():
    facing_left = (1.0, 2.0, math.pi / 2)
    assert close(compose(facing_left, (1.0, 0.0, 0.0)), (1.0, 3.0, math.pi / 2))


def test_inverse_and_between_undo_compose():
    a, b = (1.0, -2.0, 0.7), (-3.0, 0.5, -2.9)
    assert close(compose(a, inverse(a)), (0, 0, 0))
    assert close(compose(a, between(a, b)), b)


@pytest.mark.parametrize('scale', [1.0, 1.05])
def test_fit_similarity_recovers_a_known_transform(scale):
    rng = np.random.default_rng(0)
    src = rng.uniform(-50, 50, (6, 2))
    truth = (scale, 0.4, 3.0, -7.0)
    scale_est, theta, tx, ty = fit_similarity(src, apply_similarity(truth, src))
    assert np.allclose((scale_est, theta, tx, ty), truth, atol=1e-9)


def test_fit_similarity_without_scale_keeps_scale_one():
    src = np.array([[0, 0], [10, 0], [0, 5]], dtype=float)
    assert fit_similarity(src, src * 2, allow_scale=False)[0] == 1.0
