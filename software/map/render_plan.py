#!/usr/bin/env python3
"""Render presentable versions of the ENG lower ground floor map.

Input:  eng_lg_source.png, eng_lg.pgm, destinations.json   (run build_map.py first)
Output: eng_lg_plan.png                 poster-style floor plan for slides / Devpost
                                        (also copied to ../frontend/src/assets/)
        ../frontend/src/assets/eng_lg_floor.png   the same drawing, cropped exactly to the
                                        grid with no text, used as the floor texture in 3D
        ../frontend/src/data/engLgGrid.ts         the occupancy grid + destinations, packed
                                        for the web app

Run:    python3 render_plan.py      (needs numpy + Pillow)

Thick ink (walls, columns) is drawn dark; thin ink (seating, stair treads,
door swings) is drawn lighter so the rooms read at a glance. Rooms with a
destination get a soft tint.
"""
import base64
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
FRONTEND = HERE.parent / "frontend"

FRAME_X0, FRAME_Y0 = 42, 65  # must match build_map.py

PAPER = (251, 247, 238)
CORRIDOR = (243, 236, 223)
WALL = (31, 42, 68)
DETAIL = (150, 160, 182)
RED = (214, 69, 52)
BLUE = (47, 90, 168)
SOFT = (85, 96, 122)

# Human names for destinations (keys from destinations.json) and room tints.
NAMES = {
    "north_lobby": "North lobby",
    "room_a": "Room A",
    "room_b": "Room B",
    "room_g": "Room G",
    "room_h": "Room H",
    "hall_c": "Lecture hall C",
    "hall_d": "Lecture hall D",
    "atrium": "Atrium",
    "room_e": "Room E",
    "room_f": "Room F",
    "south_corridor": "South corridor",
}
TINTS = {
    "room_a": (255, 227, 110),
    "room_b": (255, 227, 110),
    "room_g": (255, 227, 110),
    "room_h": (255, 227, 110),
    "hall_c": (200, 159, 109),
    "hall_d": (200, 159, 109),
    "room_e": (170, 196, 232),
    "room_f": (170, 196, 232),
}
# Extra labels for areas that are not destinations: (text, source px x, y).
AREA_LABELS = [
    ("stairs", 75, 268),
    ("open area", 990, 120),
    ("strong-floor lab?", 1010, 300),
    ("LG-21 / LG-24", 790, 108),
]


def shift(a, dy, dx):
    out = np.zeros_like(a)
    h, w = a.shape
    out[max(dy, 0):h + min(dy, 0), max(dx, 0):w + min(dx, 0)] = a[max(-dy, 0):h + min(-dy, 0), max(-dx, 0):w + min(-dx, 0)]
    return out


def erode(a, r):
    out = a.copy()
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1):
            out &= shift(a, dy, dx)
    return out


def dilate(a, r):
    out = a.copy()
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1):
            out |= shift(a, dy, dx)
    return out


def flood(free, seed):
    """4-connected component of `free` containing seed (row, col)."""
    h, w = free.shape
    seen = np.zeros_like(free)
    stack = [seed]
    seen[seed] = True
    while stack:
        r, c = stack.pop()
        for nr, nc in ((r + 1, c), (r - 1, c), (r, c + 1), (r, c - 1)):
            if 0 <= nr < h and 0 <= nc < w and free[nr, nc] and not seen[nr, nc]:
                seen[nr, nc] = True
                stack.append((nr, nc))
    return seen


def source_ink(h, w):
    """Dark pixels of the source plan, cropped like the grid. Same rule as build_map.load_source."""
    rgb = np.asarray(Image.open(HERE / "eng_lg_source.png").convert("RGB")).astype(int)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    red = (r > 180) & (g < 90) & (b < 90)
    ink = ((0.299 * r + 0.587 * g + 0.114 * b) < 185) & ~red
    return ink[FRAME_Y0:FRAME_Y0 + h, FRAME_X0:FRAME_X0 + w]


def font(size, bold=False):
    name = "DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf"
    try:
        return ImageFont.truetype(name, size)
    except OSError:
        return ImageFont.load_default()


def draw_plan(grid, dests, scale):
    """The floor drawing itself, cropped to the grid, `scale` px per cell."""
    blocked = grid == 0
    walls = dilate(erode(blocked, 1), 1) & blocked  # opening: keeps thick strokes only
    details = blocked & ~walls

    h, w = grid.shape
    rgb = np.empty((h, w, 3), np.uint8)
    rgb[:] = CORRIDOR
    # tint rooms: flood fill with doors closed (the raw plan ink, before build_map cut the
    # doors open), seeded at each destination
    sealed = ~dilate(source_ink(h, w), 1)
    tinted = np.zeros((h, w), bool)
    for key, tint in TINTS.items():
        if key not in dests:
            continue
        px, py = dests[key]["px"]
        seed = (py - FRAME_Y0, px - FRAME_X0)
        if not sealed[seed]:
            continue
        region = dilate(flood(sealed, seed), 1) & ~blocked
        if region.sum() > 0.08 * h * w:  # leaked into the corridor; skip the tint
            continue
        mix = np.array(PAPER) * 0.62 + np.array(tint) * 0.38
        rgb[region] = mix.astype(np.uint8)
        tinted |= region

    big = Image.fromarray(rgb).resize((w * scale, h * scale), Image.NEAREST)

    # smooth ink: upscale each mask bilinearly and threshold, so strokes aren't staircased
    def stroke(mask, color, alpha=255):
        m = Image.fromarray((mask * 255).astype(np.uint8)).resize((w * scale, h * scale), Image.BILINEAR)
        m = m.point(lambda v: alpha if v > 110 else 0)
        big.paste(Image.new("RGB", big.size, color), (0, 0), m)

    stroke(details, DETAIL)
    stroke(walls, WALL)
    return big


def poster(grid, dests, scale=3):
    plan = draw_plan(grid, dests, scale)
    pw, ph = plan.size
    m_side, m_top, m_bot = 90, 150, 150
    W, H = pw + 2 * m_side, ph + m_top + m_bot
    img = Image.new("RGB", (W, H), PAPER)
    d = ImageDraw.Draw(img)

    # airmail stripes top and bottom
    stripe = 14
    for i, x in enumerate(range(-H, W, 36)):
        col = RED if i % 2 == 0 else BLUE
        for y0 in (0, H - stripe):
            d.polygon([(x, y0 + stripe), (x + 14, y0 + stripe), (x + 14 + stripe, y0), (x + stripe, y0)], fill=col)

    img.paste(plan, (m_side, m_top))
    d.rectangle([m_side - 3, m_top - 3, m_side + pw + 2, m_top + ph + 2], outline=WALL, width=3)

    def P(px, py):
        return m_side + (px - FRAME_X0 + 0.5) * scale, m_top + (py - FRAME_Y0 + 0.5) * scale

    d.text((m_side, 40), "ENG lower ground floor", fill=WALL, font=font(46, True))
    d.text((m_side, 98), "George Vari Engineering & Computing Centre · 245 Church St · Posty Bot's delivery map",
           fill=SOFT, font=font(20))
    d.text((W - m_side, 60), "MUTUAL ST", fill=SOFT, font=font(22, True), anchor="rm")
    d.text((W - m_side, 92), "(east)", fill=SOFT, font=font(16), anchor="rm")
    d.text((W / 2, m_top + ph + 34), "CHURCH ST (west)", fill=SOFT, font=font(22, True), anchor="mm")

    for text, px, py in AREA_LABELS:
        x, y = P(px, py)
        d.text((x, y), text, fill=SOFT, font=font(17), anchor="mm", stroke_width=4, stroke_fill=PAPER)

    for key, info in dests.items():
        x, y = P(*info["px"])
        r = 9
        d.ellipse([x - r, y - r, x + r, y + r], fill=RED, outline=PAPER, width=3)
        label = NAMES.get(key, key)
        tw = d.textlength(label, font=font(19, True))
        bx, by = x + 14, y - 15
        d.rounded_rectangle([bx - 6, by - 2, bx + tw + 8, by + 28], radius=6, fill=PAPER, outline=WALL, width=2)
        d.text((bx + 1, by + 13), label, fill=WALL, font=font(19, True), anchor="lm")

    # north arrow (north is to the left), scale bar, legend
    ax, ay = m_side, H - 70
    d.line([(ax + 70, ay), (ax + 8, ay)], fill=WALL, width=4)
    d.polygon([(ax, ay), (ax + 18, ay - 10), (ax + 18, ay + 10)], fill=WALL)
    d.text((ax + 82, ay), "N", fill=WALL, font=font(22, True), anchor="lm")

    mpp = json.loads((HERE / "destinations.json").read_text())["meters_per_pixel"]
    bar = 10 / mpp * scale
    bx = W - m_side - bar
    for i in range(5):
        d.rectangle([bx + i * bar / 5, ay - 6, bx + (i + 1) * bar / 5, ay + 6],
                    fill=WALL if i % 2 == 0 else PAPER, outline=WALL, width=2)
    d.text((bx - 12, ay), "10 m", fill=WALL, font=font(20, True), anchor="rm")

    lx = m_side + 150
    for kind, label in [("wall", "walls"), ("detail", "seats, stairs, doors"), ("room", "rooms"), ("dot", "destinations")]:
        if kind == "wall":
            d.rectangle([lx, ay - 9, lx + 18, ay + 9], fill=WALL)
        elif kind == "detail":
            d.rectangle([lx, ay - 9, lx + 18, ay + 9], fill=DETAIL)
        elif kind == "room":
            d.rectangle([lx, ay - 9, lx + 18, ay + 9], fill=(255, 237, 176), outline=WALL, width=2)
        else:
            d.ellipse([lx, ay - 9, lx + 18, ay + 9], fill=RED)
        d.text((lx + 26, ay), label, fill=WALL, font=font(18), anchor="lm")
        lx += 50 + d.textlength(label, font=font(18))
    return img


def write_web_grid(grid, meta):
    """Pack the grid as 1 bit per cell (1 = blocked), rows bottom-to-top like nav_msgs/OccupancyGrid."""
    blocked = (grid == 0)[::-1]
    packed = np.packbits(blocked.ravel(), bitorder="little")
    dests = [
        {"id": k, "name": NAMES.get(k, k), "x": v["x_m"], "y": v["y_m"]}
        for k, v in meta["destinations"].items()
    ]
    h, w = grid.shape
    out = FRONTEND / "src" / "data" / "engLgGrid.ts"
    out.write_text(
        "// GENERATED by software/map/render_plan.py from eng_lg.pgm + destinations.json. Do not edit.\n"
        "// 1 bit per cell, little-endian within each byte, row 0 = bottom (south-west corner at origin).\n"
        f"export const ENG_LG_WIDTH = {w};\n"
        f"export const ENG_LG_HEIGHT = {h};\n"
        f"export const ENG_LG_RESOLUTION = {meta['meters_per_pixel']};\n"
        f"export const ENG_LG_DESTINATIONS = {json.dumps(dests, indent=2)};\n"
        f"export const ENG_LG_BITS =\n  '{base64.b64encode(packed.tobytes()).decode()}';\n"
    )
    return out


def main():
    grid = np.asarray(Image.open(HERE / "eng_lg.pgm"))
    meta = json.loads((HERE / "destinations.json").read_text())
    dests = meta["destinations"]

    assets = FRONTEND / "src" / "assets"
    assets.mkdir(exist_ok=True)
    img = poster(grid, dests)
    img.save(HERE / "eng_lg_plan.png", optimize=True)
    img.save(assets / "eng_lg_plan.png", optimize=True)
    draw_plan(grid, dests, 3).save(assets / "eng_lg_floor.png", optimize=True)
    out = write_web_grid(grid, meta)
    print("wrote eng_lg_plan.png (+ copy in frontend assets), eng_lg_floor.png and", out.name)


if __name__ == "__main__":
    main()
