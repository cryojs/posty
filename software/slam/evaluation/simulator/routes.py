"""Plan the simulated robot's drive: shortest paths between rooms, avoiding walls."""

import heapq
import math

import numpy as np
from scipy.ndimage import binary_dilation

NEIGHBORS = [(dr, dc, math.hypot(dr, dc)) for dr in (-1, 0, 1) for dc in (-1, 0, 1) if dr or dc]


def inflate(world, radius_m):
    """Grow walls by the robot radius so planned paths keep clear of them."""
    cells = int(math.ceil(radius_m / world.resolution))
    yy, xx = np.mgrid[-cells:cells + 1, -cells:cells + 1]
    return binary_dilation(world.blocked, structure=(xx ** 2 + yy ** 2) <= cells ** 2)


def astar(blocked, start, goal):
    """Shortest 8-connected path between two (row, col) cells, as a list of cells."""
    came_from, cost = {start: None}, {start: 0.0}
    frontier = [(0.0, start)]
    while frontier:
        _, cell = heapq.heappop(frontier)
        if cell == goal:
            path = []
            while cell is not None:
                path.append(cell)
                cell = came_from[cell]
            return path[::-1]
        for dr, dc, step in NEIGHBORS:
            nxt = (cell[0] + dr, cell[1] + dc)
            if not (0 <= nxt[0] < blocked.shape[0] and 0 <= nxt[1] < blocked.shape[1]) or blocked[nxt]:
                continue
            new_cost = cost[cell] + step
            if new_cost < cost.get(nxt, math.inf):
                cost[nxt], came_from[nxt] = new_cost, cell
                heapq.heappush(frontier, (new_cost + math.hypot(goal[0] - nxt[0], goal[1] - nxt[1]), nxt))
    raise ValueError(f'no path from {start} to {goal}')


def simplify(points, blocked, world):
    """Drop waypoints that a straight line can skip without touching a wall."""
    out = [points[0]]
    i = 0
    while i < len(points) - 1:
        j = len(points) - 1
        while j > i + 1 and not line_is_clear(points[i], points[j], blocked, world):
            j -= 1
        out.append(points[j])
        i = j
    return np.array(out)


def line_is_clear(a, b, blocked, world):
    n = int(np.hypot(*(b - a)) / (world.resolution / 2)) + 2
    rows, cols = world.to_cell(np.linspace(a, b, n))
    return not blocked[rows, cols].any()


def nearest_free(blocked, cell):
    """The closest cell the robot can stand on (a stop may sit too close to a wall)."""
    rows, cols = np.nonzero(~blocked)
    i = np.argmin((rows - cell[0]) ** 2 + (cols - cell[1]) ** 2)
    return int(rows[i]), int(cols[i])


def plan_route(world, stops, robot_radius_m=0.25):
    """Path in meters visiting each (x, y) stop in order."""
    blocked = inflate(world, robot_radius_m)
    cells_of = [nearest_free(blocked, tuple(map(int, world.to_cell(s)))) for s in stops]
    route = []
    for a, b in zip(cells_of[:-1], cells_of[1:]):
        cells = astar(blocked, a, b)
        rows, cols = np.array(cells).T
        leg = simplify(world.to_world(rows, cols), blocked, world)
        route.extend(leg if not route else leg[1:])
    return np.array(route)
