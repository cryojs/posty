"""Line up a SLAM map with the floor-plan map so named destinations still work.

The floor-plan map (software/map/eng_lg.yaml) has its origin at the building's
north corner. A SLAM map has its origin wherever the robot started mapping,
rotated however the robot was facing. Same building, different coordinates.

To connect them, stand the robot on a few spots you can find on both maps
(the north lobby, the atrium, a corridor corner...), note its pose on the SLAM
map (`ros2 topic echo /amcl_pose`), and list the pairs in a YAML file:

    landmarks:
      north_lobby: {plan: [6.47, 16.88], slam: [0.02, -0.05]}
      atrium:      {plan: [53.06, 14.46], slam: [46.5, -2.1]}
      south_end:   {plan: [111.14, 18.21], slam: [104.6, 1.6]}

From the pairs we fit the rotation, shift and scale between the maps
(geometry.fit_similarity). Scale is fitted too because the floor plan's scale
was only estimated. Three or more spread-out landmarks are recommended, so the
fit can report how well they agree.

    ros2 run hotelbot_slam align_maps --landmarks landmarks.yaml \
        --destinations software/map/destinations.json --out destinations_slam.json
"""

import argparse
import json
import math

import numpy as np
import yaml

from ..geometry import apply_similarity, fit_similarity


def fit_plan_to_slam(landmarks):
    """Return the plan -> SLAM transform and each landmark's leftover error in meters."""
    names = list(landmarks)
    plan = np.array([landmarks[n]['plan'] for n in names], dtype=float)
    slam = np.array([landmarks[n]['slam'] for n in names], dtype=float)
    transform = fit_similarity(plan, slam, allow_scale=len(names) >= 3)
    errors = np.linalg.norm(apply_similarity(transform, plan) - slam, axis=1)
    return transform, dict(zip(names, errors.round(3).tolist()))


def convert_destinations(destinations, transform):
    """Plan-frame destinations (as in destinations.json) -> SLAM-frame {name: [x, y]}."""
    names = list(destinations)
    plan = np.array([[destinations[n]['x_m'], destinations[n]['y_m']] for n in names])
    slam = apply_similarity(transform, plan).round(3)
    return {n: slam[i].tolist() for i, n in enumerate(names)}


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--landmarks', required=True)
    parser.add_argument('--destinations', required=True, help='software/map/destinations.json')
    parser.add_argument('--out', required=True)
    args = parser.parse_args()

    with open(args.landmarks) as f:
        landmarks = yaml.safe_load(f)['landmarks']
    with open(args.destinations) as f:
        destinations = json.load(f)['destinations']

    transform, errors = fit_plan_to_slam(landmarks)
    scale, theta, tx, ty = transform
    print(f'plan -> SLAM: rotate {math.degrees(theta):.2f} deg, shift ({tx:.2f}, {ty:.2f}) m, scale {scale:.4f}')
    print(f'leftover error per landmark (m): {errors}')
    if scale != 1.0 and abs(scale - 1) > 0.03:
        print('Warning: the plan scale is off by more than 3%. Check build_map.py METERS_PER_PIXEL.')

    with open(args.out, 'w') as f:
        json.dump({'frame': 'SLAM map frame', 'plan_to_slam': dict(zip(
            ['scale', 'theta_rad', 'tx_m', 'ty_m'], transform)),
            'destinations': convert_destinations(destinations, transform)}, f, indent=2)
    print(f'Wrote {args.out}')
