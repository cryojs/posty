#!/usr/bin/env python3
"""Check that every destination is reachable from north_lobby.

Grows walls by the robot's radius first, so a "reachable" result means the
robot body fits through the doors and corridors, not just a single point.

Run:  python3 check_map.py [robot_radius_m]     (default 0.20)
Writes reachability.png (grey = unreachable free space).
"""
import json
import sys
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent


def inflate(blocked, r):
    out = blocked.copy()
    ys, xs = np.mgrid[-r:r + 1, -r:r + 1]
    for dy, dx in zip(ys.ravel(), xs.ravel()):
        if dx * dx + dy * dy > r * r:
            continue
        out |= np.roll(np.roll(blocked, dy, 0), dx, 1)
    return out


def main():
    radius_m = float(sys.argv[1]) if len(sys.argv) > 1 else 0.20
    grid = np.asarray(Image.open(HERE / "eng_lg.pgm"))
    meta = json.loads((HERE / "destinations.json").read_text())
    res = meta["meters_per_pixel"]
    h = grid.shape[0]
    blocked = inflate(grid < 128, max(1, round(radius_m / res)))

    def cell(d):
        return h - 1 - int(d["y_m"] / res), int(d["x_m"] / res)

    dests = meta["destinations"]
    start = cell(dests["north_lobby"])
    seen = np.zeros_like(blocked)
    seen[start] = True
    q = deque([start])
    while q:
        r, c = q.popleft()
        for dr, dc in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nr, nc = r + dr, c + dc
            if 0 <= nr < h and 0 <= nc < grid.shape[1] and not blocked[nr, nc] and not seen[nr, nc]:
                seen[nr, nc] = True
                q.append((nr, nc))

    ok = True
    for name, d in dests.items():
        reach = bool(seen[cell(d)])
        ok &= reach
        print(f"{'OK ' if reach else 'NO '} {name}")
    vis = np.where(blocked, 0, np.where(seen, 255, 170)).astype(np.uint8)
    Image.fromarray(vis).save(HERE / "reachability.png")
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
