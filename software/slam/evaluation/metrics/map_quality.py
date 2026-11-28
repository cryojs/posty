"""How good is the map itself? Compare the walls SLAM drew with the real walls.

precision: of the cells SLAM marked as wall, how many are within `tolerance`
           of a real wall? Low precision = ghost walls (people, smearing, a
           doubled corridor after a failed loop closure).
recall:    of the real walls the lidar actually saw, how many did SLAM draw
           within `tolerance`? Low recall = missing or misplaced walls.
Only simulation has the true walls, so this is a simulation-only metric.
"""

import os

import numpy as np
import yaml
from scipy.ndimage import distance_transform_edt

from hotelbot_slam.geometry import apply_similarity
from simulator.world import read_pgm


def load_wall_points(map_yaml):
    """World-frame (map-frame) coordinates of every cell the saved map marks as occupied."""
    with open(map_yaml) as f:
        meta = yaml.safe_load(f)
    image = np.flipud(read_pgm(os.path.join(os.path.dirname(map_yaml), meta['image'])))
    occupied = image < (1 - meta['occupied_thresh']) * 255  # dark pixels are walls
    rows, cols = np.nonzero(occupied)
    res, origin = meta['resolution'], np.array(meta['origin'][:2])
    return origin + (np.stack([cols, rows], axis=1) + 0.5) * res


def map_quality(map_yaml, world, map_to_world, observed_cells, tolerance_m=0.2):
    """Score a saved SLAM map against the simulated building.

    map_to_world (scale, theta, tx, ty) moves SLAM's map frame into the building
    frame: either the true start pose, or the best fit of SLAM's path onto the
    true path (which forgives a map that is merely rotated as a whole).
    """
    slam_world = apply_similarity(map_to_world, load_wall_points(map_yaml))

    # Distance from every cell to the nearest real wall, in meters.
    to_real_wall = distance_transform_edt(~world.blocked) * world.resolution
    rows, cols = world.to_cell(slam_world)
    inside = (rows >= 0) & (rows < world.height) & (cols >= 0) & (cols < world.width)
    slam_err = np.full(len(slam_world), np.inf)
    slam_err[inside] = to_real_wall[rows[inside], cols[inside]]

    # Distance from every cell to the nearest SLAM wall, sampled at the seen real walls.
    slam_grid = np.zeros_like(world.blocked)
    slam_grid[rows[inside], cols[inside]] = True
    to_slam_wall = distance_transform_edt(~slam_grid) * world.resolution
    seen_err = to_slam_wall[observed_cells[:, 0], observed_cells[:, 1]]

    return {'tolerance_m': tolerance_m,
            'precision': float((slam_err <= tolerance_m).mean()),
            'recall': float((seen_err <= tolerance_m).mean()),
            'ghost_wall_cells': int((slam_err > 0.5).sum()),
            'mean_wall_error_m': float(np.mean(np.minimum(slam_err, 2.0)))}
