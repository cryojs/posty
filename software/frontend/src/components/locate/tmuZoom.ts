import { engLgFloor } from '../../data/engLg';
import { worldSize } from '../../lib/grid';
import { COLORS } from '../map/coords';
import { EARTH_COLORS } from '../globe/earth';
import { clamp01, easeInOut, smooth } from './motion';

/**
 * The TMU zoom: after the globe, a paper map that zooms level by level, province →
 * city → street → the ENG floor plan, drawn on a 2D canvas. Everything is in local
 * meters (x east, y north) around the ENG building.
 *
 * Map data: tmuMap.json, baked by tools/bake_tmu_map.py from OpenStreetMap
 * (© OpenStreetMap contributors, ODbL) and Natural Earth (public domain).
 */

type Lines = number[][];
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

/** Each stop: how much of the world fills the screen, how long to get there, and how long to stay. */
const STOPS = [
  { vh: 1.4e6, zoom: 0, hold: 0.9, label: 'ontario' },
  { vh: 30e3, zoom: 1.5, hold: 0.7, label: 'toronto' },
  { vh: 1.0e3, zoom: 1.5, hold: 0.7, label: 'church st & gould st' },
  { vh: 240, zoom: 1.4, hold: 0.35, label: 'ENG lower ground' },
];
/** Meters on screen top to bottom when the globe hands over (the first stop). */
export const HANDOFF_VH = STOPS[0].vh;
export const ZOOM_TIME = STOPS.reduce((t, s) => t + s.zoom + s.hold, 0);
export const FINAL_VH = STOPS[STOPS.length - 1].vh;

/** Fade in on the way down through [a, b] and out through [c, d] (all in meters on screen). */
function band(vh: number, a: number, b: number, c = 0, d = 0) {
  const l = Math.log(vh);
  const fin = a ? smooth(Math.log(a), Math.log(b), l) : 1;
  const fout = c ? 1 - smooth(Math.log(c), Math.log(d), l) : 1;
  return fin * fout;
}

/** The view `t` seconds into the zoom. */
export function zoomAt(t: number): ZoomView {
  let vh = STOPS[0].vh;
  let label = STOPS[0].label;
  let last = 0; // progress through the final stretch onto the floor plan
  let at = 0;
  for (let i = 0; i < STOPS.length; i++) {
    const s = STOPS[i];
    const prev = STOPS[Math.max(0, i - 1)];
    if (t < at + s.zoom) {
      const p = easeInOut(clamp01((t - at) / s.zoom));
      vh = Math.exp(Math.log(prev.vh) + (Math.log(s.vh) - Math.log(prev.vh)) * p);
      label = p > 0.5 ? s.label : prev.label;
      if (i === STOPS.length - 1) last = p;
      break;
    }
    at += s.zoom;
    vh = s.vh;
    label = s.label;
    if (i === STOPS.length - 1) last = 1;
    at += s.hold;
  }
  const c = smooth(0, 1, last);
  return {
    vh,
    cx: DOCK[0] * c,
    cy: DOCK[1] * c,
    province: band(vh, 0, 0, 150e3, 50e3),
    city: band(vh, 400e3, 150e3, 4e3, 1.6e3),
    street: band(vh, 8e3, 3e3, 520, 260),
    plan: band(vh, 700, 330),
    label,
  };
}

/* ───────────────────────── drawing ───────────────────────── */

const INK = COLORS.ink;
const SEA = EARTH_COLORS.ocean[1];
const GREEN = EARTH_COLORS.green[0];
const PAPER = COLORS.background;

interface Pen {
  ctx: CanvasRenderingContext2D;
  /** px per meter */
  k: number;
  ox: number;
  oy: number;
}

function path(p: Pen, flat: number[], q: number, close = false) {
  const { ctx, k, ox, oy } = p;
  for (let i = 0; i < flat.length; i += 2) {
    const x = ox + flat[i] * q * k;
    const y = oy - flat[i + 1] * q * k;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  if (close) ctx.closePath();
}

function fill(p: Pen, rings: Lines, q: number, color: string) {
  p.ctx.beginPath();
  for (const r of rings) path(p, r, q, true);
  p.ctx.fillStyle = color;
  p.ctx.fill();
}

function stroke(p: Pen, lines: Lines, q: number, color: string, width: number, dash: number[] = []) {
  p.ctx.beginPath();
  for (const l of lines) path(p, l, q);
  p.ctx.strokeStyle = color;
  p.ctx.lineWidth = width;
  p.ctx.setLineDash(dash);
  p.ctx.stroke();
  p.ctx.setLineDash([]);
}

function text(p: Pen, s: string, x: number, y: number, size: number, opts: { angle?: number; color?: string; italic?: boolean } = {}) {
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

/** Draw the map for `view` into a canvas sized `width`×`height` CSS px (already scaled for DPR). */
export function drawTmu(ctx: CanvasRenderingContext2D, data: TmuMap | null, view: ZoomView, width: number, height: number) {
  const k = height / view.vh;
  const pen: Pen = { ctx, k, ox: width / 2 - view.cx * k, oy: height / 2 + view.cy * k };
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, width, height);

  if (data && view.province > 0.01) {
    const d = data.province;
    ctx.globalAlpha = view.province;
    ctx.fillStyle = SEA;
    ctx.fillRect(0, 0, width, height);
    fill(pen, d.land, d.q, GREEN);
    fill(pen, d.lakes, d.q, SEA);
    stroke(pen, d.provinces, d.q, 'rgba(31,42,68,.55)', 1.2, [2, 4]);
    stroke(pen, d.borders, d.q, 'rgba(31,42,68,.8)', 1.6, [8, 5]);
    for (const [s, lat, lon, water] of PROVINCE_LABELS) {
      const [x, y] = ll(lat, lon);
      text(pen, s, x, y, water ? 20 : 26, { color: water ? '#dbe8fb' : INK, italic: water });
    }
  }
  if (data && view.city > 0.01) {
    const d = data.city;
    ctx.globalAlpha = view.city;
    ctx.fillStyle = SEA;
    ctx.fillRect(0, 0, width, height);
    // land goes from park green to paper as we come down toward the streets
    const g = 1 - smooth(Math.log(60e3), Math.log(8e3), Math.log(view.vh));
    const land = mix(GREEN, PAPER, 1 - g);
    fill(pen, d.land, d.q, land);
    fill(pen, d.islands, d.q, land);
    stroke(pen, d.main, d.q, 'rgba(31,42,68,.35)', 1);
    stroke(pen, d.hwy, d.q, '#fbf7ee', 4);
    stroke(pen, d.hwy, d.q, INK, 1.6);
    const [lx, ly] = ll(43.6, -79.37);
    text(pen, 'Lake Ontario', lx, ly, 26, { color: '#dbe8fb', italic: true });
    text(pen, 'Toronto', -2500, 6000, 34);
  }
  if (data && view.street > 0.01) {
    const d = data.street;
    ctx.globalAlpha = view.street;
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, width, height);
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
    const size = Math.min(24, Math.max(14, 18 * k));
    for (const l of d.labels) text(pen, l.t, l.x, l.y, size, { angle: l.a });
  }
  if (view.plan > 0.01) {
    ctx.globalAlpha = view.plan;
    drawPlan(pen);
  }
  ctx.globalAlpha = 1;
}

function mix(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const c = [16, 8, 0].map((s) => Math.round(((pa >> s) & 255) * (1 - t) + ((pb >> s) & 255) * t));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}
