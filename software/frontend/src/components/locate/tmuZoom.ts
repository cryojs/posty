import { engLgFloor } from '../../data/engLg';
import { worldSize } from '../../lib/grid';
import { COLORS } from '../map/coords';
import { EARTH_COLORS } from '../globe/earth';
import { clamp01, smooth } from './motion';

/**
 * The TMU zoom: after the globe, a paper map that zooms level by level, province →
 * city → street → the ENG floor plan, drawn on a 2D canvas. Everything is in local
 * meters (x east, y north) around the ENG building.
 *
 * Map data: tmuMap.json, baked by tools/bake_tmu_map.py from OpenStreetMap
 * (© OpenStreetMap contributors, ODbL) and Natural Earth (public domain).
 */

export type Lines = number[][];
export interface TmuMap {
  center: [number, number];
  province: { q: number; land: Lines; lakes: Lines; borders: Lines; provinces: Lines };
  city: { q: number; land: Lines; islands: Lines; hwy: Lines; main: Lines };
  street: {
    q: number;
    major: Lines;
    minor: Lines;
    ped: Lines;
    buildings: Lines;
    eng: number[];
    labels: { t: string; x: number; y: number; a: number }[];
  };
  /** the floor plan's map frame: origin (north end, Church St side) and compass bearing of +x */
  eng: { origin: [number, number]; bearing: number };
}

let mapPromise: Promise<TmuMap> | null = null;
export function loadTmuMap(): Promise<TmuMap> {
  mapPromise ??= import('./tmuMap.json').then((m) => m.default as unknown as TmuMap);
  return mapPromise;
}

const plan = engLgFloor;
const { w: PLAN_W, h: PLAN_H } = worldSize(plan.grid);

let planImg: HTMLImageElement | null = null;
/** The floor plan drawing, started loading on first use. */
export function planImage(): HTMLImageElement {
  if (!planImg) {
    planImg = new Image();
    planImg.src = plan.planImage!;
  }
  return planImg;
}

/** The ENG floor-plan frame, from the building's OpenStreetMap footprint. */
export const ENG_FRAME = { origin: [-29.5, 46.2] as [number, number], bearing: 163.1 };

function frameAxes() {
  const b = (ENG_FRAME.bearing * Math.PI) / 180;
  // +x of the floor plan, and +y (90° counter-clockwise from it, seen from above)
  return { ux: Math.sin(b), uy: Math.cos(b), vx: -Math.cos(b), vy: Math.sin(b) };
}

/** A point in the floor plan's frame (meters) → local map meters. */
export function planToLocal(x: number, y: number): [number, number] {
  const { ux, uy, vx, vy } = frameAxes();
  return [ENG_FRAME.origin[0] + x * ux + y * vx, ENG_FRAME.origin[1] + x * uy + y * vy];
}

/** Where the robot docks; the zoom ends centered on it, like the control room's camera. */
export const DOCK = planToLocal(plan.dock.x, plan.dock.y);

/* ───────────────────────── the zoom ───────────────────────── */

/*
 * Everything is driven by one number, vh: how many meters of ground fill the screen top
 * to bottom. The globe, each map level and the 3D floor are all just ranges of vh, so a
 * zoom is one smooth curve of vh over time.
 */

const EARTH_R = 6371e3;
/** the globe camera's field of view while flying (degrees); see globeCamera.ts */
const GLOBE_FOV = 35;
const GLOBE_TAN = Math.tan(((GLOBE_FOV / 2) * Math.PI) / 180);

/** Globe camera distance from the center (in earth radii) that shows `vh` meters, and back. */
export const globeDistance = (vh: number) => 1 + vh / (2 * EARTH_R * GLOBE_TAN);
export const globeVh = (distance: number) => (distance - 1) * 2 * EARTH_R * GLOBE_TAN;

/** Globe fully shown above this, the paper map fully shown below the first. */
const GLOBE_BAND: [number, number] = [1.2e6, 1.8e6];
/** Where the home page hands over to the control room: the floor plan fills the screen. */
export const HANDOFF_VH = 240;
/** The control room's follow camera, as meters on screen (it sits ~13.9 m from the robot). */
export const END_VH = 13.93 * 2 * Math.tan((22.5 * Math.PI) / 180);

export const lg = Math.log;
/** 0 → 1 as vh shrinks from a to b (log scale) */
export const down = (vh: number, a: number, b: number) => smooth(lg(a), lg(b), lg(vh));

/** How much of the globe shows at `vh` (the paper map covers the rest). */
export const globeAlpha = (vh: number) => 1 - down(vh, GLOBE_BAND[1], GLOBE_BAND[0]);

export interface ZoomView {
  /** meters shown top to bottom of the screen */
  vh: number;
  /** local meters at the screen center */
  cx: number;
  cy: number;
  province: number;
  city: number;
  street: number;
  plan: number;
  /** the level being shown, for the caption */
  label: string;
}

/** What the paper map shows at `vh`: the levels cross-fade, and the center slides onto the dock at the end. */
export function mapView(vh: number): ZoomView {
  const c = down(vh, 2000, 300);
  return {
    vh,
    cx: DOCK[0] * c,
    cy: DOCK[1] * c,
    province: 1 - down(vh, 150e3, 50e3),
    city: down(vh, 400e3, 150e3) * (1 - down(vh, 4e3, 1.6e3)),
    street: down(vh, 8e3, 3e3) * (1 - down(vh, 520, 260)),
    plan: down(vh, 700, 330),
    label: vh > 150e3 ? 'ontario' : vh > 4e3 ? 'toronto' : vh > 500 ? 'church st & gould st' : 'ENG lower ground',
  };
}

/** A smooth zoom between two vh values (log scale), shaped by `ease`. */
function curve(t: number, duration: number, from: number, to: number, ease: (x: number) => number) {
  return Math.exp(lg(from) + (lg(to) - lg(from)) * ease(clamp01(t / duration)));
}
const easeOut = (x: number) => 1 - (1 - x) * (1 - x);
/** gentler at the ends than a cubic, so the landing doesn't creep */
const easeInOutQuad = (x: number) => (x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2);

/** Order → space: from downtown out to the whole globe. It starts at full speed, carrying on from the town camera's pull-up. */
export const OUT_FROM = 900;
export const OUT_TO = globeVh(3.5);
export const OUT_TIME = 3;
export const outVh = (t: number) => curve(t, OUT_TIME, OUT_FROM, OUT_TO, easeOut);

/**
 * Space → the robot: from the globe (camera 2.3 radii out) all the way down to the
 * control room's camera in one go. The home page draws it down to HANDOFF_VH, the
 * control room carries on from the same clock.
 */
export const IN_FROM = globeVh(2.3);
export const IN_TIME = 7;
export const inVh = (t: number) => curve(t, IN_TIME, IN_FROM, END_VH, easeInOutQuad);
/** Seconds into the zoom-in when the home page hands over. */
export const IN_HANDOFF = (() => {
  let a = 0;
  let b = IN_TIME;
  for (let i = 0; i < 40; i++) {
    const m = (a + b) / 2;
    if (inVh(m) > HANDOFF_VH) a = m;
    else b = m;
  }
  return b;
})();

/* ───────────────────────── drawing ───────────────────────── */

export const INK = COLORS.ink;
export const SEA = EARTH_COLORS.ocean[1];
export const GREEN = EARTH_COLORS.green[0];
export const PAPER = COLORS.background;

export interface Pen {
  ctx: CanvasRenderingContext2D;
  /** px per meter */
  k: number;
  ox: number;
  oy: number;
}

export function path(p: Pen, flat: number[], q: number, close = false) {
  const { ctx, k, ox, oy } = p;
  for (let i = 0; i < flat.length; i += 2) {
    const x = ox + flat[i] * q * k;
    const y = oy - flat[i + 1] * q * k;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  if (close) ctx.closePath();
}

export function fill(p: Pen, rings: Lines, q: number, color: string) {
  p.ctx.beginPath();
  for (const r of rings) path(p, r, q, true);
  p.ctx.fillStyle = color;
  p.ctx.fill();
}

export function stroke(p: Pen, lines: Lines, q: number, color: string, width: number, dash: number[] = []) {
  p.ctx.beginPath();
  for (const l of lines) path(p, l, q);
  p.ctx.strokeStyle = color;
  p.ctx.lineWidth = width;
  p.ctx.setLineDash(dash);
  p.ctx.stroke();
  p.ctx.setLineDash([]);
}

export function text(p: Pen, s: string, x: number, y: number, size: number, opts: { angle?: number; color?: string; italic?: boolean } = {}) {
  const { ctx, k, ox, oy } = p;
  ctx.save();
  ctx.translate(ox + x * k, oy - y * k);
  ctx.rotate(-(opts.angle ?? 0));
  ctx.font = `${opts.italic ? 'italic ' : ''}700 ${size}px Caveat, 'Comic Sans MS', cursive`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(251,247,238,.85)';
  ctx.strokeText(s, 0, 0);
  ctx.fillStyle = opts.color ?? INK;
  ctx.fillText(s, 0, 0);
  ctx.restore();
}

const LAT0 = 43.6577;
const LON0 = -79.3773;
/** lat/lon → local meters (same projection the map was baked in) */
function ll(lat: number, lon: number): [number, number] {
  return [(lon - LON0) * Math.cos((LAT0 * Math.PI) / 180) * 111320, (lat - LAT0) * 110540];
}
const PROVINCE_LABELS: [string, number, number, boolean][] = [
  ['Ontario', 48.5, -84.5, false],
  ['Québec', 48.5, -73, false],
  ['Lake Huron', 44.8, -82.3, true],
  ['Lake Erie', 42.2, -81.2, true],
  ['Lake Ontario', 43.65, -77.9, true],
  ['Lake Superior', 47.6, -87.6, true],
  ['Michigan', 43.6, -84.7, false],
  ['New York', 42.7, -75.2, false],
];

/** The floor plan drawing, placed and turned exactly where it is in the world. */
function drawPlan(p: Pen) {
  const img = planImage();
  if (!img.complete || !img.naturalWidth) return;
  const { ux, uy, vx, vy } = frameAxes();
  const [ex, ey] = planToLocal(0, PLAN_H); // the image's top-left corner is the plan's (0, h)
  const sx = PLAN_W / img.naturalWidth;
  const sy = PLAN_H / img.naturalHeight;
  const { ctx, k, ox, oy } = p;
  ctx.save();
  // image right = plan +x, image down = plan −y; screen y runs down, so north flips
  ctx.transform(ux * k * sx, -uy * k * sx, -vx * k * sy, vy * k * sy, ox + ex * k, oy - ey * k);
  ctx.drawImage(img, 0, 0);
  ctx.restore();
}

/*
 * Each level's data only reaches so far (province ±1500 km, city ±20 km, street ±1 km
 * around ENG). So that no edge of the data ever shows, the coarser level is always
 * drawn underneath, and each finer level fades out softly before its data runs out.
 */
const REACH = { city: 19e3, street: 950 };

let scratch: HTMLCanvasElement | null = null;
/** Draw a level on its own canvas, fade its edges out around `reach` meters from ENG, then lay it down. */
export function layer(ctx: CanvasRenderingContext2D, pen: Pen, width: number, height: number, alpha: number, reach: number, draw: (p: Pen) => void) {
  const c = ctx.canvas;
  scratch ??= document.createElement('canvas');
  if (scratch.width !== c.width || scratch.height !== c.height) {
    scratch.width = c.width;
    scratch.height = c.height;
  }
  const g = scratch.getContext('2d')!;
  g.setTransform(ctx.getTransform());
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = 1;
  g.clearRect(0, 0, width, height);
  draw({ ...pen, ctx: g });
  // soft round edge, centred on ENG (local 0,0)
  const cx = pen.ox;
  const cy = pen.oy;
  const r = reach * pen.k;
  const fade = g.createRadialGradient(cx, cy, r * 0.62, cx, cy, r);
  fade.addColorStop(0, 'rgba(0,0,0,1)');
  fade.addColorStop(1, 'rgba(0,0,0,0)');
  g.globalCompositeOperation = 'destination-in';
  g.fillStyle = fade;
  g.fillRect(0, 0, width, height);
  g.globalCompositeOperation = 'source-over';
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = alpha;
  ctx.drawImage(scratch, 0, 0);
  ctx.restore();
}

/** Draw the map for `view` into a canvas sized `width`×`height` CSS px (already scaled for DPR). */
export function drawTmu(ctx: CanvasRenderingContext2D, data: TmuMap | null, view: ZoomView, width: number, height: number) {
  const k = height / view.vh;
  const pen: Pen = { ctx, k, ox: width / 2 - view.cx * k, oy: height / 2 + view.cy * k };
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, width, height);

  // the province map is the base under everything (it reaches far past any screen)
  if (data && (view.province > 0.01 || view.city > 0.01 || view.street > 0.01 || view.plan > 0.01)) {
    const d = data.province;
    ctx.globalAlpha = 1;
    ctx.fillStyle = SEA;
    ctx.fillRect(0, 0, width, height);
    fill(pen, d.land, d.q, GREEN);
    fill(pen, d.lakes, d.q, SEA);
    ctx.globalAlpha = view.province;
    stroke(pen, d.provinces, d.q, 'rgba(31,42,68,.55)', 1.2, [2, 4]);
    stroke(pen, d.borders, d.q, 'rgba(31,42,68,.8)', 1.6, [8, 5]);
    for (const [s, lat, lon, water] of PROVINCE_LABELS) {
      const [x, y] = ll(lat, lon);
      text(pen, s, x, y, water ? 20 : 26, { color: water ? '#dbe8fb' : INK, italic: water });
    }
  }
  // the streets stay on under the floor plan, and the city under the streets, so no level's edge ever shows
  const streetA = Math.max(view.street, view.plan > 0.01 ? 1 : 0);
  const cityA = data ? Math.max(view.city, streetA > 0.01 ? 1 : 0) : 0;
  if (data && cityA > 0.01) {
    const d = data.city;
    // land goes from park green to paper as we come down toward the streets
    const g = 1 - smooth(Math.log(60e3), Math.log(8e3), Math.log(view.vh));
    const land = mix(GREEN, PAPER, 1 - g);
    layer(ctx, pen, width, height, cityA, REACH.city, (p) => {
      p.ctx.fillStyle = SEA;
      p.ctx.fillRect(0, 0, width, height);
      fill(p, d.land, d.q, land);
      fill(p, d.islands, d.q, land);
      stroke(p, d.main, d.q, 'rgba(31,42,68,.35)', 1);
      stroke(p, d.hwy, d.q, '#fbf7ee', 4);
      stroke(p, d.hwy, d.q, INK, 1.6);
    });
    ctx.globalAlpha = view.city;
    const [lx, ly] = ll(43.6, -79.37);
    text(pen, 'Lake Ontario', lx, ly, 26, { color: '#dbe8fb', italic: true });
    text(pen, 'Toronto', -2500, 6000, 34);
  }
  if (data && streetA > 0.01) {
    const d = data.street;
    layer(ctx, pen, width, height, streetA, REACH.street, (p) => {
      p.ctx.fillStyle = PAPER;
      p.ctx.fillRect(0, 0, width, height);
      drawStreets(p, d);
    });
    ctx.globalAlpha = view.street;
    const size = Math.min(24, Math.max(14, 18 * k));
    for (const l of d.labels) text(pen, l.t, l.x, l.y, size, { angle: l.a });
  }
  if (view.plan > 0.01) {
    ctx.globalAlpha = view.plan;
    drawPlan(pen);
  }
  ctx.globalAlpha = 1;
}

function drawStreets(pen: Pen, d: TmuMap['street']) {
  const { k } = pen;
  {
    fill(pen, d.buildings, d.q, '#e6d8bb');
    stroke(pen, d.buildings, d.q, 'rgba(31,42,68,.35)', 0.8);
    const w = Math.max(2, 9 * k);
    stroke(pen, d.minor, d.q, 'rgba(31,42,68,.55)', w * 0.75 + 1.5);
    stroke(pen, d.minor, d.q, '#fbf7ee', w * 0.75);
    stroke(pen, d.major, d.q, INK, w * 1.3 + 2);
    stroke(pen, d.major, d.q, '#fff6d6', w * 1.3);
    stroke(pen, d.ped, d.q, 'rgba(31,42,68,.45)', Math.max(1, 3 * k), [4, 4]);
    pen.ctx.beginPath();
    path(pen, d.eng, d.q, true);
    pen.ctx.fillStyle = 'rgba(214,69,52,.18)';
    pen.ctx.fill();
    pen.ctx.strokeStyle = COLORS.red;
    pen.ctx.lineWidth = 2.5;
    pen.ctx.stroke();
  }
}

export function mix(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const c = [16, 8, 0].map((s) => Math.round(((pa >> s) & 255) * (1 - t) + ((pb >> s) & 255) * t));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}
