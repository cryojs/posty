#!/usr/bin/env python3
"""Build the robot's occupancy grid for the ENG lower ground floor.

Input:  eng_lg_source.png  (TMU Facilities plan, 1200x408 px, see README.md)
Output: eng_lg.pgm + eng_lg.yaml   occupancy grid in ROS map_server format (for the robot)
        destinations.json          named goals in meters and pixels
        eng_lg_labelled.png        annotated map for humans

Run:    python3 build_map.py      (needs numpy and Pillow)

Map frame
    origin (0, 0)  = outer corner of the building at the north end, Church St side
    +x             = south, along the building (left -> right on the plan)
    +y             = east, from Church St toward Mutual St (bottom -> top on the plan)
    1 cell         = METERS_PER_PIXEL meters (one pixel of the source plan)
"""
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent

# ---------------------------------------------------------------- scale ----
# Derived from the OpenStreetMap outline of the building (way 23447525):
#   length along Mutual St 135.6 m over 1111 px -> 0.1221 m/px
#   width Church->Mutual    33.6 m over  280 px -> 0.1200 m/px
# Re-measure one corridor on site and update this single number if needed.
METERS_PER_PIXEL = 0.121

# Outer edge of the building frame on the source image (pixels, inclusive).
FRAME_X0, FRAME_X1 = 42, 1152
FRAME_Y0, FRAME_Y1 = 65, 344

# ---------------------------------------------------------------- doors ----
# The plan draws walls straight across most doorways (the door leaves are
# drawn inside the rooms), so each door is cut open by hand here.
# (x0, y0, x1, y1) in source-image pixels, inclusive. Everything inside the
# box becomes free space. Positions were read off the plan where the door
# leaves / swing arcs are drawn. Add or fix doors here after the site visit.
DOORS = {
    "room_a_door_1": (81, 165, 90, 193),
    "room_a_door_2": (134, 165, 143, 193),
    "room_b_door_1": (172, 165, 181, 193),
    "room_b_door_2": (224, 165, 233, 193),
    "room_g_door_1": (146, 221, 155, 247),
    "room_g_door_2": (208, 221, 217, 247),
    "room_h_door_1": (248, 221, 257, 247),
    "room_h_door_2": (308, 221, 317, 247),
    "hall_c_door_north": (329, 160, 336, 199),
    "hall_c_door_south": (445, 160, 454, 204),
    "hall_d_door_north": (459, 160, 470, 204),
    "hall_d_door_south": (612, 160, 619, 199),
    "room_e_door": (702, 182, 710, 193),
    "room_f_door": (870, 182, 878, 193),
}

# ---------------------------------------------------------- destinations ----
# Named goals, in source-image pixels. Room numbers are only known for the
# E/F pair (ENG-LG-21 and ENG-LG-24, order unknown); rename the rest on site.
DESTINATIONS = {
    "north_lobby": (95, 205),
    "room_a": (112, 168),
    "room_b": (203, 168),
    "room_g": (180, 242),
    "room_h": (283, 242),
    "hall_c": (390, 170),
    "hall_d": (540, 170),
    "atrium": (480, 225),
    "room_e": (745, 165),
    "room_f": (835, 165),
    "south_corridor": (960, 194),
}

# Labels drawn on the human map only: (text, x, y) in source pixels.
ROOM_LABELS = [
    ("Room A", 105, 120), ("Room B", 196, 120),
    ("Lecture hall C", 392, 130), ("Lecture hall D", 535, 130),
    ("Room E", 745, 140), ("Room F", 835, 140),
    ("LG-21 / LG-24 (order unknown)", 790, 105),
    ("Room G", 180, 285), ("Room H", 283, 285),
    ("Stairs", 75, 270), ("Open area", 990, 120),
    ("Strong-floor lab (likely)", 1010, 275),
]

FREE, OCCUPIED = 254, 0


def load_source():
    rgb = np.asarray(Image.open(HERE / "eng_lg_source.png").convert("RGB")).astype(int)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    red = (r > 180) & (g < 90) & (b < 90)          # construction overlay -> treat as floor
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    ink = (lum < 185) & ~red                        # walls, columns, seating, stairs
    return rgb, ink


def build_grid(ink):
    blocked = ink.copy()
    for x0, y0, x1, y1 in DOORS.values():
        blocked[y0:y1 + 1, x0:x1 + 1] = False
    blocked = blocked[FRAME_Y0:FRAME_Y1 + 1, FRAME_X0:FRAME_X1 + 1]
    return np.where(blocked, OCCUPIED, FREE).astype(np.uint8)


def px_to_m(px, py):
    """Source-image pixel -> map frame meters (cell centre)."""
    x = (px - FRAME_X0 + 0.5) * METERS_PER_PIXEL
    y = (FRAME_Y1 - py + 0.5) * METERS_PER_PIXEL
    return round(x, 2), round(y, 2)


def m_to_cell(x, y):
    """Map frame meters -> (row, col) in the grid image."""
    col = int(x / METERS_PER_PIXEL)
    row = (FRAME_Y1 - FRAME_Y0) - int(y / METERS_PER_PIXEL)
    return row, col


def write_robot_files(grid):
    Image.fromarray(grid).save(HERE / "eng_lg.pgm")
    (HERE / "eng_lg.yaml").write_text(
        "image: eng_lg.pgm\n"
        f"resolution: {METERS_PER_PIXEL}\n"
        "origin: [0.0, 0.0, 0.0]\n"
        "negate: 0\n"
        "occupied_thresh: 0.65\n"
        "free_thresh: 0.196\n"
    )
    dests = {}
    for name, (px, py) in DESTINATIONS.items():
        row, col = py - FRAME_Y0, px - FRAME_X0
        if grid[row, col] != FREE:
            raise SystemExit(f"destination {name} is on an obstacle at pixel {(px, py)}")
        x, y = px_to_m(px, py)
        dests[name] = {"x_m": x, "y_m": y, "px": [px, py]}
    (HERE / "destinations.json").write_text(json.dumps({
        "frame": "map: origin at the north-end Church St corner, +x south, +y east (toward Mutual St)",
        "meters_per_pixel": METERS_PER_PIXEL,
        "grid_size_cells": [int(grid.shape[1]), int(grid.shape[0])],
        "destinations": dests,
    }, indent=2) + "\n")
    return dests


def font(size, bold=False):
    name = "DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf"
    try:
        return ImageFont.truetype(name, size)
    except OSError:
        return ImageFont.load_default()


def write_human_map(grid, dests):
    S = 3                                    # upscale for readability
    h, w = grid.shape
    margin_top, margin_bottom, margin_side = 70, 120, 60
    W, H = w * S + 2 * margin_side, h * S + margin_top + margin_bottom
    img = Image.new("RGB", (W, H), "white")

    base = np.where(grid[..., None] == FREE, [255, 255, 255], [40, 60, 110]).astype(np.uint8)
    for x0, y0, x1, y1 in DOORS.values():       # show carved doors in green
        base[y0 - FRAME_Y0:y1 - FRAME_Y0 + 1, x0 - FRAME_X0:x1 - FRAME_X0 + 1] = [170, 230, 170]
    img.paste(Image.fromarray(base).resize((w * S, h * S), Image.NEAREST), (margin_side, margin_top))
    d = ImageDraw.Draw(img, "RGBA")

    def P(px, py):
        return margin_side + (px - FRAME_X0 + 0.5) * S, margin_top + (py - FRAME_Y0 + 0.5) * S

    # 5 m grid with meter labels
    step = 5.0 / METERS_PER_PIXEL
    k = 0
    while k * step <= w:
        x = margin_side + k * step * S
        d.line([(x, margin_top), (x, margin_top + h * S)], fill=(200, 80, 80, 70), width=1)
        d.text((x, margin_top + h * S + 4), f"{k * 5}", fill=(160, 40, 40), font=font(12), anchor="mt")
        k += 1
    k = 0
    while k * step <= h:
        y = margin_top + h * S - k * step * S
        d.line([(margin_side, y), (margin_side + w * S, y)], fill=(200, 80, 80, 70), width=1)
        d.text((margin_side - 6, y), f"{k * 5}", fill=(160, 40, 40), font=font(12), anchor="rm")
        k += 1
    d.text((margin_side + w * S / 2, margin_top + h * S + 22), "x (m), +x = south",
           fill=(160, 40, 40), font=font(13), anchor="mt")
    d.text((12, margin_top + h * S / 2), "y (m)", fill=(160, 40, 40), font=font(13), anchor="lm")

    for text, px, py in ROOM_LABELS:
        x, y = P(px, py)
        d.text((x, y), text, fill=(30, 30, 30), font=font(15, bold=True), anchor="mm",
               stroke_width=3, stroke_fill="white")

    for name, info in dests.items():
        x, y = P(*info["px"])
        d.ellipse([x - 7, y - 7, x + 7, y + 7], fill=(220, 30, 30), outline="white", width=2)
        d.text((x + 10, y - 7), name, fill=(180, 20, 20),
               font=font(12, bold=True), anchor="lm", stroke_width=3, stroke_fill="white")
        d.text((x + 10, y + 7), f"({info['x_m']}, {info['y_m']})", fill=(180, 20, 20),
               font=font(11), anchor="lm", stroke_width=3, stroke_fill="white")

    d.text((W / 2, 22), "ENG lower ground floor (245 Church St): robot navigation map",
           fill="black", font=font(20, bold=True), anchor="mm")
    d.text((W / 2, 50), "MUTUAL STREET (east)", fill=(60, 60, 60), font=font(15, bold=True), anchor="mm")
    d.text((W / 2, margin_top + h * S + 48), "CHURCH STREET (west)", fill=(60, 60, 60),
           font=font(15, bold=True), anchor="mm")

    # north arrow (north points left)
    ax, ay = margin_side + 20, H - 30
    d.line([(ax + 40, ay), (ax, ay)], fill="black", width=3)
    d.polygon([(ax - 4, ay), (ax + 10, ay - 8), (ax + 10, ay + 8)], fill="black")
    d.text((ax + 50, ay), "N", fill="black", font=font(16, bold=True), anchor="lm")

    # scale bar 10 m
    bx, by = W - margin_side - 10.0 / METERS_PER_PIXEL * S, H - 30
    d.rectangle([bx, by - 4, bx + 10.0 / METERS_PER_PIXEL * S, by + 4], fill="black")
    d.text((bx - 8, by), "10 m", fill="black", font=font(14, bold=True), anchor="rm")

    # legend
    lx, ly = margin_side + 120, H - 38
    for color, label in [((40, 60, 110), "blocked"), ((255, 255, 255), "free"),
                         ((170, 230, 170), "door (opened by hand)"), ((220, 30, 30), "destination (x, y) m")]:
        d.rectangle([lx, ly, lx + 16, ly + 16], fill=color, outline="black")
        d.text((lx + 22, ly + 8), label, fill="black", font=font(13), anchor="lm")
        lx += 40 + d.textlength(label, font=font(13))

    img.save(HERE / "eng_lg_labelled.png")


def main():
    _, ink = load_source()
    grid = build_grid(ink)
    dests = write_robot_files(grid)
    write_human_map(grid, dests)
    print(f"grid {grid.shape[1]}x{grid.shape[0]} cells at {METERS_PER_PIXEL} m/cell "
          f"= {grid.shape[1] * METERS_PER_PIXEL:.1f} x {grid.shape[0] * METERS_PER_PIXEL:.1f} m")
    for name, info in dests.items():
        print(f"  {name:22s} ({info['x_m']:6.2f}, {info['y_m']:5.2f}) m")


if __name__ == "__main__":
    main()
