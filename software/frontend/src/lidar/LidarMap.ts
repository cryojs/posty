import { walkRay } from '../lib/raycast';
import type { LaserScan, OccupancyGrid } from '../robot/types';

const HIT = 3;
const MISS = -1;
const MAX = 20;
const MIN = -10;
const OCC_AT = 2;

/**
 * Builds an occupancy map from 2D lidar scans, like a tiny gmapping/slam_toolbox
 * without the scan matching: each scan comes with its pose (from the sim, or from
 * tf on the real robot), rays mark free space and their end points mark walls.
 *
 * It works on the same cell layout as the floor plan so the two line up.
 * Consumers poll `version` (and drain `changed`) instead of being pushed to,
 * so a 10 Hz scan rate never causes React renders.
 */
export class LidarMap {
  readonly width: number;
  readonly height: number;
  readonly resolution: number;
  readonly origin: { x: number; y: number };
  /** log-odds per cell: 0 unknown, > 0 leaning occupied, < 0 leaning free */
  readonly odds: Int8Array;
  readonly occupied: Uint8Array;
  /** RGBA, one pixel per cell, row 0 = bottom. Ready for a THREE.DataTexture. */
  readonly rgba: Uint8Array;
  /** cells whose occupied flag flipped since the last drain */
  changed: number[] = [];
  occupiedCount = 0;
  seenCount = 0;
  scans = 0;
  version = 0;
  lastScan: LaserScan | null = null;

  constructor(grid: Pick<OccupancyGrid, 'width' | 'height' | 'resolution' | 'origin'>) {
    this.width = grid.width;
    this.height = grid.height;
    this.resolution = grid.resolution;
    this.origin = { ...grid.origin };
    const n = grid.width * grid.height;
    this.odds = new Int8Array(n);
    this.occupied = new Uint8Array(n);
    this.rgba = new Uint8Array(n * 4);
  }

  integrate(scan: LaserScan): void {
    const { pose, ranges, angleMin, angleIncrement, rangeMax } = scan;
    const touched = new Set<number>();
    for (let i = 0; i < ranges.length; i++) {
      const a = pose.theta + angleMin + i * angleIncrement;
      const r = ranges[i];
      const hit = Number.isFinite(r) && r <= rangeMax;
      const d = hit ? r : rangeMax;
      walkRay(this, pose.x, pose.y, a, d, (idx) => {
        if (touched.has(idx)) return;
        touched.add(idx);
        this.bump(idx, MISS);
      });
      if (hit) {
        // nudge the end point a hair into the wall so it lands in the wall cell
        const ex = pose.x + Math.cos(a) * (r + this.resolution * 0.3);
        const ey = pose.y + Math.sin(a) * (r + this.resolution * 0.3);
        const cx = Math.floor((ex - this.origin.x) / this.resolution);
        const cy = Math.floor((ey - this.origin.y) / this.resolution);
        if (cx >= 0 && cy >= 0 && cx < this.width && cy < this.height) {
          const idx = cy * this.width + cx;
          // a wall hit outweighs any miss from a neighbouring ray in the same scan
          this.bump(idx, HIT - (touched.has(idx) ? MISS : 0));
          touched.add(idx);
        }
      }
    }
    this.scans++;
    this.lastScan = scan;
    this.version++;
  }

  private bump(idx: number, delta: number) {
    const before = this.odds[idx];
    const after = Math.max(MIN, Math.min(MAX, before + delta));
    if (after === before) return;
    if (before === 0) this.seenCount++;
    this.odds[idx] = after;
    const occ = after >= OCC_AT ? 1 : 0;
    if (occ !== this.occupied[idx]) {
      this.occupied[idx] = occ;
      this.occupiedCount += occ ? 1 : -1;
      this.changed.push(idx);
    }
    const o = idx * 4;
    if (occ) {
      this.rgba.set([31, 42, 68, 235], o);
    } else if (after < 0) {
      // free space: a light blue wash that firms up the more it's seen
      this.rgba.set([120, 160, 225, Math.min(70, 25 - after * 5)], o);
    } else {
      this.rgba.set([0, 0, 0, 0], o);
    }
  }

  /** Fraction of the map that has been seen at all (free or occupied). */
  coverage(freeCells: number): number {
    return freeCells > 0 ? Math.min(1, this.seenCount / freeCells) : 0;
  }
}
