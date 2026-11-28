import { clamp01 } from './motion';
import { GREEN, INK, type Lines, PAPER, type Pen, SEA, down, fill, layer, mix, path, stroke, text } from './tmuZoom';

/**
 * The Paris zoom: Order starts on the home page's paper Paris, and the camera rises
 * out of it level by level, the streets round the Eiffel Tower → Paris → France,
 * before the globe takes over. Same paper map style and the same rules as the TMU
 * zoom (tmuZoom.ts): coarser levels underneath, finer ones fading out softly before
 * their data runs out, so no edge ever shows.
 *
 * Everything is in local meters (x east, y north) around the Eiffel Tower.
 * Map data: parisMap.json, baked by tools/bake_paris_map.py from OpenStreetMap
 * (© OpenStreetMap contributors, ODbL) and Natural Earth (public domain).
 */

export interface ParisMap {
  center: [number, number];
  country: { q: number; land: Lines; lakes: Lines; borders: Lines; rivers: Lines };
  city: { q: number; hwy: Lines; main: Lines; river: Lines };
  street: {
    q: number;
    major: Lines;
    minor: Lines;
    ped: Lines;
    buildings: Lines;
    parks: Lines;
    river: Lines;
    tower: number[] | null;
    labels: { t: string; x: number; y: number; a: number }[];
  };
}

let mapPromise: Promise<ParisMap> | null = null;
export function loadParisMap(): Promise<ParisMap> {
  mapPromise ??= import('./parisMap.json').then((m) => m.default as unknown as ParisMap);
  return mapPromise;
}

export interface ParisView {
  vh: number;
  country: number;
  city: number;
  street: number;
  label: string;
}

/** What the Paris map shows at `vh` (meters top to bottom of the screen). */
export function parisView(vh: number): ParisView {
  return {
    vh,
    country: 1 - down(vh, 150e3, 50e3),
    city: down(vh, 400e3, 150e3) * (1 - down(vh, 4e3, 1.6e3)),
    street: down(vh, 8e3, 3e3),
    label: vh > 150e3 ? 'france' : vh > 3.5e3 ? 'paris' : 'champ de mars',
  };
}

/** how far each level's data reaches from the Eiffel Tower (m) */
const REACH = { city: 14e3, street: 800 };
const RIVER = '#5d8fd6';
const PARK = '#b5d39a';
const lat = 48.8584;
const lon = 2.2945;
const ll = (la: number, lo: number): [number, number] => [(lo - lon) * Math.cos((lat * Math.PI) / 180) * 111320, (la - lat) * 110540];

const COUNTRY_LABELS: [string, number, number, boolean][] = [
  ['France', 46.6, 2.4, false],
  ['España', 41.4, -3.5, false],
  ['Italia', 44.8, 10.4, false],
  ['Deutschland', 50.6, 9.6, false],
  ['Belgique', 50.6, 4.6, false],
  ['Suisse', 46.8, 8.0, false],
  ['la Manche', 50.2, -1.2, true],
  ['Atlantique', 45.8, -4.6, true],
  ['Méditerranée', 42.3, 5.6, true],
];

/** Draw the Paris map for `view` into a canvas sized `width`×`height` CSS px (already scaled for DPR). */
export function drawParis(ctx: CanvasRenderingContext2D, data: ParisMap | null, view: ParisView, width: number, height: number) {
  const k = height / view.vh;
  const pen: Pen = { ctx, k, ox: width / 2, oy: height / 2 };
  ctx.globalAlpha = 1;
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, width, height);
  if (!data) return;

  // France and its neighbours: the base under everything
  {
    const d = data.country;
    ctx.fillStyle = SEA;
    ctx.fillRect(0, 0, width, height);
    fill(pen, d.land, d.q, GREEN);
    fill(pen, d.lakes, d.q, SEA);
    stroke(pen, d.rivers, d.q, RIVER, 1.2);
    ctx.globalAlpha = view.country;
    stroke(pen, d.borders, d.q, 'rgba(31,42,68,.8)', 1.6, [8, 5]);
    for (const [s, la, lo, water] of COUNTRY_LABELS) {
      const [x, y] = ll(la, lo);
      text(pen, s, x, y, water ? 20 : 26, { color: water ? '#dbe8fb' : INK, italic: water });
    }
    const [px, py] = ll(48.8566, 2.3522);
    if (view.country > 0.01) {
      ctx.beginPath();
      ctx.arc(pen.ox + px * k, pen.oy - py * k, 4, 0, Math.PI * 2);
      ctx.fillStyle = INK;
      ctx.fill();
      text(pen, 'Paris', px, py + 26 / k, 22);
    }
  }

  // Paris: the Seine, the Périphérique and the big roads, on paper that turns from park green to street paper
  const streetA = view.street;
  const cityA = Math.max(view.city, streetA > 0.01 ? 1 : 0);
  if (cityA > 0.01) {
    const d = data.city;
    const g = 1 - clamp01((Math.log(60e3) - Math.log(view.vh)) / (Math.log(60e3) - Math.log(8e3)));
    const land = mix(GREEN, PAPER, 1 - g);
    layer(ctx, pen, width, height, cityA, REACH.city, (p) => {
      p.ctx.fillStyle = land;
      p.ctx.fillRect(0, 0, width, height);
      stroke(p, d.river, d.q, RIVER, Math.max(3, 120 * p.k));
      stroke(p, d.main, d.q, 'rgba(31,42,68,.35)', 1);
      stroke(p, d.hwy, d.q, '#fbf7ee', 4);
      stroke(p, d.hwy, d.q, INK, 1.6);
    });
    ctx.globalAlpha = view.city;
    text(pen, 'Paris', 4000, 2500, 34);
    text(pen, 'la Seine', -5200, -2600, 22, { color: '#dbe8fb', italic: true, angle: -0.5 });
  }

  // the streets round the Eiffel Tower
  if (streetA > 0.01) {
    const d = data.street;
    layer(ctx, pen, width, height, streetA, REACH.street, (p) => {
      p.ctx.fillStyle = PAPER;
      p.ctx.fillRect(0, 0, width, height);
      fill(p, d.parks, d.q, PARK);
      stroke(p, d.river, d.q, RIVER, Math.max(6, 110 * p.k));
      fill(p, d.buildings, d.q, '#e6d8bb');
      stroke(p, d.buildings, d.q, 'rgba(31,42,68,.35)', 0.8);
      const w = Math.max(2, 9 * p.k);
      stroke(p, d.ped, d.q, 'rgba(31,42,68,.25)', Math.max(1, 2 * p.k));
      stroke(p, d.minor, d.q, 'rgba(31,42,68,.55)', w * 0.75 + 1.5);
      stroke(p, d.minor, d.q, '#fbf7ee', w * 0.75);
      stroke(p, d.major, d.q, INK, w * 1.3 + 2);
      stroke(p, d.major, d.q, '#fff6d6', w * 1.3);
      if (d.tower) {
        p.ctx.beginPath();
        path(p, d.tower, d.q, true);
        p.ctx.fillStyle = 'rgba(214,69,52,.35)';
        p.ctx.fill();
        p.ctx.strokeStyle = '#d64534';
        p.ctx.lineWidth = 2.5;
        p.ctx.stroke();
      }
    });
    ctx.globalAlpha = streetA;
    const size = Math.min(24, Math.max(14, 18 * k));
    for (const l of d.labels) text(pen, l.t, l.x, l.y, size, { angle: l.a });
    text(pen, 'tour eiffel', 0, -60, size + 4, { color: '#d64534' });
  }
  ctx.globalAlpha = 1;
}
