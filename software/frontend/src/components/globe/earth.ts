import { BufferGeometry, Color, Float32BufferAttribute, IcosahedronGeometry, Vector3 } from 'three';
import { LAND_MASK_BASE64, LAND_MASK_HEIGHT, LAND_MASK_WIDTH } from './landMask';

/*
 * The paper earth's geometry: a faceted icosphere coloured from a land/sea grid,
 * with every triangle folded into a shallow pyramid so it reads as origami.
 *
 * Coordinates: unit sphere, y up. Latitude/longitude in degrees, east and north
 * positive. Longitude 0 faces +z, longitude 90E faces +x.
 */

const DEG = Math.PI / 180;

let mask: Uint8Array | null = null;
function landBits(): Uint8Array {
  if (!mask) {
    const bin = atob(LAND_MASK_BASE64);
    mask = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) mask[i] = bin.charCodeAt(i);
  }
  return mask;
}

/** True where Natural Earth (1:110m) has land, at 1 degree resolution. */
export function isLand(lat: number, lon: number): boolean {
  const row = Math.min(LAND_MASK_HEIGHT - 1, Math.max(0, Math.floor(90 - lat)));
  const col = ((Math.floor(lon + 180) % LAND_MASK_WIDTH) + LAND_MASK_WIDTH) % LAND_MASK_WIDTH;
  const i = row * LAND_MASK_WIDTH + col;
  return ((landBits()[i >> 3] >> (i & 7)) & 1) === 1;
}

export function latLonToVector(lat: number, lon: number, out = new Vector3()): Vector3 {
  const c = Math.cos(lat * DEG);
  return out.set(c * Math.sin(lon * DEG), Math.sin(lat * DEG), c * Math.cos(lon * DEG));
}

export function vectorToLatLon(v: Vector3): { lat: number; lon: number } {
  const n = v.clone().normalize();
  return { lat: Math.asin(Math.max(-1, Math.min(1, n.y))) / DEG, lon: Math.atan2(n.x, n.z) / DEG };
}

/** Deterministic 0..1 noise for a point, so shared vertices fold the same way. */
function hash3(x: number, y: number, z: number): number {
  const s = Math.sin(Math.round(x * 1e4) * 12.9898 + Math.round(y * 1e4) * 78.233 + Math.round(z * 1e4) * 37.719) * 43758.5453;
  return s - Math.floor(s);
}

/** Paper colours, in the site's palette: airmail blue sea, the park's lawn green, kraft sand, cream ice. */
export const EARTH_COLORS = {
  ocean: ['#5089d4', '#548cd6', '#4c85d0', '#5890d8'],
  green: ['#9cc58a', '#97c185', '#a1c98f', '#93bd81'],
  sand: ['#efe0c0', '#ebdab7'],
  ice: ['#fffdf7', '#f3eee3'],
};

/** Rough boxes for the cream "desert" paper: Sahara, Arabia, Australia, Gobi, US southwest. */
const DESERTS: Array<[latMin: number, latMax: number, lonMin: number, lonMax: number]> = [
  [15, 31, -16, 33],
  [14, 31, 35, 58],
  [-31, -19, 118, 141],
  [38, 46, 88, 112],
  [29, 37, -116, -106],
];

export type Terrain = 'ocean' | 'green' | 'sand' | 'ice';

export function terrainAt(lat: number, lon: number): Terrain {
  if (!isLand(lat, lon)) return 'ocean';
  if (Math.abs(lat) > 62 || (lat > 59 && lon > -75 && lon < -10)) return 'ice'; // poles + Greenland
  if (DESERTS.some(([a, b, c, d]) => lat >= a && lat <= b && lon >= c && lon <= d)) return 'sand';
  return 'green';
}

export type PaperEarthOptions = {
  /** Icosphere subdivisions. 18 gives ~6.5k paper facets (~20k triangles). */
  detail?: number;
  /** How high land sits above the sea, as a fraction of the radius. */
  landHeight?: number;
  /** Random in/out jitter of each fold, as a fraction of the radius. */
  fold?: number;
};

/**
 * Builds the folded paper earth as one non-indexed geometry with per-face colours
 * (use with `vertexColors` + `flatShading`).
 */
export function buildPaperEarth({
  detail = 18,
  // finer globes get gentler folds, so the facets keep their shape instead of turning spiky
  landHeight = 0.022 * Math.min(1, Math.sqrt(18 / detail)),
  fold = 0.03 * Math.min(1, 18 / detail),
}: PaperEarthOptions = {}): BufferGeometry {
  const base = new IcosahedronGeometry(1, detail);
  const src = base.getAttribute('position');
  const faces = src.count / 3;

  const pos: number[] = [];
  const col: number[] = [];
  const v = [new Vector3(), new Vector3(), new Vector3()];
  const centroid = new Vector3();
  const color = new Color();

  const raise = (p: Vector3) => {
    const { lat, lon } = vectorToLatLon(p);
    const r = 1 + (hash3(p.x, p.y, p.z) - 0.5) * fold + (isLand(lat, lon) ? landHeight : 0);
    return p.clone().normalize().multiplyScalar(r);
  };

  for (let f = 0; f < faces; f++) {
    for (let k = 0; k < 3; k++) v[k].fromBufferAttribute(src, f * 3 + k);
    centroid.copy(v[0]).add(v[1]).add(v[2]).divideScalar(3);
    const { lat, lon } = vectorToLatLon(centroid);
    const terrain = terrainAt(lat, lon);
    const h = hash3(centroid.x, centroid.y, centroid.z);
    let palette = EARTH_COLORS[terrain];
    // A few flecks of cream paper in the green, like the reference.
    if (terrain === 'green' && h > 0.93) palette = EARTH_COLORS.sand;
    color.set(palette[Math.floor(h * 997) % palette.length]);

    // Fold the face into a 3-sided pyramid: the centre pops out or tucks in.
    const p = v.map(raise);
    const avg = (p[0].length() + p[1].length() + p[2].length()) / 3;
    const peak = centroid.clone().normalize().multiplyScalar(avg * (1 + (h - 0.4) * fold * 0.9));
    for (let k = 0; k < 3; k++) {
      for (const q of [p[k], p[(k + 1) % 3], peak]) {
        pos.push(q.x, q.y, q.z);
        col.push(color.r, color.g, color.b);
      }
    }
  }
  base.dispose();

  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  return geo;
}
