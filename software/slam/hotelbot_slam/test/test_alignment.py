import math

import numpy as np

from hotelbot_slam.alignment.align_maps import convert_destinations, fit_plan_to_slam
from hotelbot_slam.geometry import apply_similarity

# A SLAM map rotated 90 degrees and shifted from the plan, with the plan's scale 2% too large.
TRUTH = (1 / 1.02, math.radians(90), -16.88, 6.47 / 1.02)


def landmarks(noise_m=0.0):
    rng = np.random.default_rng(1)
    plan = {'north_lobby': [6.47, 16.88], 'atrium': [53.06, 14.46], 'south_corridor': [111.14, 18.21]}
    return {n: {'plan': p, 'slam': (apply_similarity(TRUTH, [p])[0] + rng.normal(0, noise_m, 2)).tolist()}
            for n, p in plan.items()}


def test_exact_landmarks_recover_the_transform():
    transform, errors = fit_plan_to_slam(landmarks())
    assert np.allclose(transform, TRUTH, atol=1e-9)
    assert max(errors.values()) < 1e-6


def test_noisy_landmarks_report_their_leftover_error():
    _, errors = fit_plan_to_slam(landmarks(noise_m=0.1))
    assert 0 < max(errors.values()) < 0.5


def test_destinations_move_into_the_slam_frame():
    transform, _ = fit_plan_to_slam(landmarks())
    out = convert_destinations({'north_lobby': {'x_m': 6.47, 'y_m': 16.88}}, transform)
    assert np.allclose(out['north_lobby'], apply_similarity(TRUTH, [[6.47, 16.88]])[0], atol=1e-3)
