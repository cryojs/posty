"""People walking around the building: moving obstacles that are not in the map.

SLAM should not draw them as walls, and they should not throw off scan matching.
Each person walks in a straight line at walking speed and picks a new random
direction whenever the next step would put them in a wall.
"""

import numpy as np

PERSON_RADIUS_M = 0.25
WALKING_SPEED_MPS = 1.2


class Crowd:
    def __init__(self, world, free_space, count, rng):
        self.world, self.free, self.rng = world, free_space, rng
        rows, cols = np.nonzero(free_space)
        pick = rng.choice(len(rows), size=count, replace=False)
        self.positions = world.to_world(rows[pick], cols[pick]).reshape(-1, 2)
        self.headings = rng.uniform(-np.pi, np.pi, count)

    def step(self, dt):
        step = WALKING_SPEED_MPS * dt * np.column_stack([np.cos(self.headings), np.sin(self.headings)])
        nxt = self.positions + step
        rows, cols = self.world.to_cell(nxt)
        ok = self.free[rows, cols]
        self.positions[ok] = nxt[ok]
        self.headings[~ok] = self.rng.uniform(-np.pi, np.pi, (~ok).sum())  # bumped into a wall: turn

    def obstacles(self):
        return [(p, PERSON_RADIUS_M) for p in self.positions]
