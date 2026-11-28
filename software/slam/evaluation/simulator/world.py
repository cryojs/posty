"""The simulated building: walls from an occupancy grid, plus a lidar that sees them.

We use the ENG lower-ground map (software/map/eng_lg.pgm) as the ground truth.
That means the simulated walls ARE the map, so we know exactly where every wall
is and where the robot really is. That is what lets us measure SLAM's errors.
"""

import math
import os

import numpy as np
import yaml


class GridWorld:
    """Occupancy grid in ROS map_server format (row 0 of the image is the top)."""

    def __init__(self, yaml_path):
        with open(yaml_path) as f:
            meta = yaml.safe_load(f)
        image = read_pgm(os.path.join(os.path.dirname(yaml_path), meta['image']))
        # Flip so row 0 is the bottom (y = 0), like the map frame.
        self.blocked = np.flipud(image < 128)
        self.resolution = float(meta['resolution'])
        self.origin = np.array(meta['origin'][:2], dtype=float)
        self.height, self.width = self.blocked.shape

    def to_cell(self, xy):
        """World meters -> integer (row, col). Works on arrays of points."""
        col_row = np.floor((np.asarray(xy) - self.origin) / self.resolution).astype(int)
        return col_row[..., 1], col_row[..., 0]

    def to_world(self, row, col):
        """Cell center in world meters."""
        return self.origin + (np.stack([col, row], axis=-1) + 0.5) * self.resolution

    def is_blocked(self, xy):
        """True for walls and anything outside the map."""
        row, col = self.to_cell(xy)
        inside = (row >= 0) & (row < self.height) & (col >= 0) & (col < self.width)
        out = np.ones(np.shape(row), dtype=bool)
        out[inside] = self.blocked[row[inside], col[inside]]
        return out


class Lidar:
    """A 360 degree 2D lidar, modelled on cheap units like the RPLIDAR C1 or LD19.

    Each beam walks outward in small steps until it enters a wall cell or a
    person, then we add range noise. Beams that hit nothing within max_range
    come back as infinity, which is the ROS convention for "no return".
    """

    def __init__(self, beams=360, max_range=12.0, min_range=0.15, noise_std=0.02, dropout=0.0, step=0.04):
        self.angles = np.linspace(-math.pi, math.pi, beams, endpoint=False)
        self.max_range, self.min_range = max_range, min_range
        self.noise_std, self.dropout = noise_std, dropout
        self.steps = np.arange(min_range, max_range, step)

    def scan(self, world, pose, people=(), rng=None):
        """Ranges for a lidar at pose (x, y, theta). Returns (ranges, wall_hit_points)."""
        x, y, th = pose
        dirs = np.stack([np.cos(self.angles + th), np.sin(self.angles + th)], axis=1)
        points = np.array([x, y]) + dirs[:, None, :] * self.steps[None, :, None]  # beams x steps x 2
        hit = world.is_blocked(points)
        first = np.where(hit.any(axis=1), hit.argmax(axis=1), -1)
        wall_ranges = np.where(first >= 0, self.steps[first], np.inf)

        ranges = wall_ranges
        for (px, py), radius in people:  # people are circles; keep the nearest hit
            ranges = np.minimum(ranges, ray_circle(np.array([x - px, y - py]), dirs, radius))
        seen = (first >= 0) & (wall_ranges <= ranges)  # walls not hidden behind a person
        wall_points = points[np.arange(len(first)), first][seen]

        if rng is not None:
            ranges = ranges + rng.normal(0, self.noise_std, ranges.shape)
            ranges[rng.random(ranges.shape) < self.dropout] = np.inf
        ranges[(ranges > self.max_range) | (ranges < self.min_range)] = np.inf
        return ranges.astype(np.float32), wall_points


def ray_circle(offset, dirs, radius):
    """Distance along each unit ray (from a point at `offset` from the circle center) to the circle."""
    b = dirs @ offset
    c = offset @ offset - radius ** 2
    disc = b * b - c
    t = -b - np.sqrt(np.maximum(disc, 0))
    return np.where((disc >= 0) & (t > 0), t, np.inf)


def read_pgm(path):
    """Read a binary (P5) PGM image into a uint8 array."""
    with open(path, 'rb') as f:
        data = f.read()
    tokens, pos = [], 0
    while len(tokens) < 4:  # magic, width, height, maxval (skipping # comments)
        while data[pos:pos + 1].isspace():
            pos += 1
        if data[pos:pos + 1] == b'#':
            pos = data.index(b'\n', pos)
            continue
        end = pos
        while not data[end:end + 1].isspace():
            end += 1
        tokens.append(data[pos:end])
        pos = end
    if tokens[0] != b'P5':
        raise ValueError(f'{path} is not a binary PGM')
    width, height = int(tokens[1]), int(tokens[2])
    return np.frombuffer(data, dtype=np.uint8, count=width * height, offset=pos + 1).reshape(height, width)
