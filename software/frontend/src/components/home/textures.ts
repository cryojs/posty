import * as THREE from 'three';

const INK = '#1f2a44';
const RED = '#d64534';
const BLUE = '#2f5aa8';
const CARD = '#fbf7ee';

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!] as const;
}

function done(c: HTMLCanvasElement) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Cardboard for the parcels: kraft paper, a tape strip, an inked edge, optionally a shipping label. */
export function parcelTexture(label: boolean): THREE.CanvasTexture {
  const S = 256;
  const [c, g] = canvas(S, S);
  g.fillStyle = '#c89f6d';
  g.fillRect(0, 0, S, S);
  // fibers
  for (let i = 0; i < 500; i++) {
    g.fillStyle = i % 2 ? 'rgba(90,60,30,.10)' : 'rgba(255,240,210,.12)';
    g.fillRect(Math.random() * S, Math.random() * S, 2 + Math.random() * 10, 1);
  }
  // packing tape down the middle
  g.fillStyle = '#e8cf9c';
  g.fillRect(S / 2 - 22, 0, 44, S);
  g.fillStyle = 'rgba(255,255,255,.25)';
  g.fillRect(S / 2 - 22, 0, 8, S);
  if (label) {
    g.save();
    g.translate(60, 150);
    g.rotate(-0.06);
    g.fillStyle = CARD;
    g.fillRect(-36, -26, 72, 52);
    g.strokeStyle = INK;
    g.lineWidth = 3;
    g.strokeRect(-36, -26, 72, 52);
    g.fillStyle = RED;
    g.fillRect(-28, -18, 22, 6);
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(-28, 0);
    g.lineTo(26, 0);
    g.moveTo(-28, 12);
    g.lineTo(14, 12);
    g.stroke();
    g.restore();
  }
  // inked border, like a cutout's outline
  g.strokeStyle = INK;
  g.lineWidth = 10;
  g.strokeRect(0, 0, S, S);
  return done(c);
}

/**
 * A cartoon motion stroke (used for the impact burst): a tapered paper stroke (wide rounded base at the bottom,
 * drawn to a point at the top) with an ink outline, fading out toward the tip.
 */
export function speedLineTexture(): THREE.CanvasTexture {
  const W = 64;
  const H = 512;
  const [c, g] = canvas(W, H);
  const shape = new Path2D();
  shape.moveTo(W / 2, 10); // tip
  shape.quadraticCurveTo(W / 2 + 6, H * 0.55, W - 10, H - 34);
  shape.arc(W / 2, H - 34, W / 2 - 10, 0, Math.PI); // round base
  shape.quadraticCurveTo(W / 2 - 6, H * 0.55, W / 2, 10);
  shape.closePath();
  g.fillStyle = '#fffdf7';
  g.fill(shape);
  g.lineWidth = 5;
  g.lineJoin = 'round';
  g.strokeStyle = INK;
  g.stroke(shape);
  // fade toward the tip
  g.globalCompositeOperation = 'destination-in';
  const fade = g.createLinearGradient(0, 0, 0, H);
  fade.addColorStop(0, 'rgba(0,0,0,0)');
  fade.addColorStop(0.45, 'rgba(0,0,0,.85)');
  fade.addColorStop(1, 'rgba(0,0,0,1)');
  g.fillStyle = fade;
  g.fillRect(0, 0, W, H);
  return done(c);
}

/** A puff of paper dust: three bumps, white with an ink outline. */
export function puffTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(256, 192);
  const bumps: [number, number, number][] = [
    [80, 120, 52],
    [140, 92, 64],
    [190, 124, 46],
  ];
  g.fillStyle = INK;
  for (const [x, y, r] of bumps) {
    g.beginPath();
    g.arc(x, y, r + 5, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = '#fffdf7';
  for (const [x, y, r] of bumps) {
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = 'rgba(201,214,232,.6)';
  g.beginPath();
  g.arc(150, 120, 30, 0, Math.PI);
  g.fill();
  return done(c);
}

/** A big round postmark to print on the ground where Posty Bot lands. */
export function postmarkTexture(): THREE.CanvasTexture {
  const S = 1024;
  const [c, g] = canvas(S, S);
  const cx = S / 2;
  g.strokeStyle = RED;
  g.fillStyle = RED;
  g.lineCap = 'round';

  // slightly uneven ink: draw each ring twice with a tiny offset
  for (const [r, w] of [
    [470, 16],
    [330, 8],
  ] as const) {
    for (const o of [0, 3]) {
      g.globalAlpha = o ? 0.35 : 0.9;
      g.lineWidth = w;
      g.beginPath();
      g.arc(cx + o, cx - o, r, 0, Math.PI * 2);
      g.stroke();
    }
  }
  g.globalAlpha = 0.9;

  // text around the ring
  const text = 'POSTY BOT ★ DELIVERY ROBOT ★ POSTY BOT ★ DELIVERY ROBOT ★ ';
  g.font = 'bold 64px "Courier Prime", "Courier New", monospace';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const step = (Math.PI * 2) / text.length;
  for (let i = 0; i < text.length; i++) {
    g.save();
    g.translate(cx, cx);
    g.rotate(i * step);
    g.fillText(text[i], 0, -400);
    g.restore();
  }

  // date-ish middle
  g.font = 'bold 110px "Courier Prime", "Courier New", monospace';
  const d = new Date();
  g.fillText(d.toLocaleDateString('en-US', { month: 'short' }).toUpperCase(), cx, cx - 70);
  g.fillText(String(d.getDate()).padStart(2, '0'), cx, cx + 50);
  g.font = 'bold 60px "Courier Prime", "Courier New", monospace';
  g.fillText(String(d.getFullYear()), cx, cx + 150);
  return done(c);
}

/* ---------------- the ground: a paper town map ---------------- */

/** Shared layout so the ground drawing and the standees (trees, props) agree. */
export const GROUND = {
  /** meters covered by the ground texture (square, centered on the robot) */
  size: 64,
  plazaR: 3.0,
  roadR: 10.8,
  roadW: 1.5,
  /** footpaths from the plaza out to the ring road (radians) */
  spokes: [0.55, 2.2, 3.75, 5.3],
  pathW: 0.75,
};

function blob(g: CanvasRenderingContext2D, x: number, y: number, r: number, seed: number) {
  // lumpy circle, like hand-cut paper
  g.beginPath();
  const n = 14;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const k = 1 + 0.12 * Math.sin(a * 3 + seed) + 0.07 * Math.sin(a * 5 + seed * 1.7);
    const px = x + Math.cos(a) * r * k;
    const py = y + Math.sin(a) * r * k;
    if (i === 0) g.moveTo(px, py);
    else g.lineTo(px, py);
  }
  g.closePath();
}

function rnd(i: number) {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * The whole ground as one paper map: lawns with die-cut edges and flowers,
 * a kraft ring road with a dashed center line, footpaths to the plaza, paper
 * grain, and an edge that fades into the sky.
 * Canvas x = world x, canvas y = world z (the plane is laid flat).
 */
export function groundTexture(): THREE.CanvasTexture {
  const PX = 2048;
  const { size, roadR, roadW, spokes, pathW, plazaR } = GROUND;
  const k = PX / size;
  const [c, g] = canvas(PX, PX);
  const C = PX / 2;
  const P = (x: number, z: number) => [C + x * k, C + z * k] as const;

  g.fillStyle = '#f6efe1';
  g.fillRect(0, 0, PX, PX);

  // lawns: lumpy sage patches in the tree belt, each with a white paper margin
  const lawns: [number, number, number, number][] = [];
  for (let i = 0; i < 46; i++) {
    const a = rnd(i) * Math.PI * 2;
    const r = 6.2 + rnd(i + 70) * 10.5;
    lawns.push([Math.cos(a) * r, Math.sin(a) * r, 1.4 + rnd(i + 140) * 2.2, i]);
  }
  for (const [color, grow] of [
    ['#fffdf7', 0.22],
    ['#dfe7cb', 0],
  ] as const) {
    g.fillStyle = color;
    for (const [x, z, r, i] of lawns) {
      const [px, py] = P(x, z);
      blob(g, px, py, (r + grow) * k, i);
      g.fill();
    }
  }
  // a second, deeper green on some patches for depth
  g.fillStyle = '#cfdcb6';
  for (const [x, z, r, i] of lawns) {
    if (i % 3) continue;
    const [px, py] = P(x + 0.3, z - 0.2);
    blob(g, px, py, r * 0.55 * k, i + 9);
    g.fill();
  }
  // flowers: tiny dots in clusters
  const petals = ['#d64534', '#ffe36e', '#2f5aa8', '#fbf7ee'];
  for (let i = 0; i < 260; i++) {
    const [x, z, r] = lawns[i % lawns.length];
    const a = rnd(i + 500) * Math.PI * 2;
    const d = rnd(i + 900) * r * 0.85;
    const [px, py] = P(x + Math.cos(a) * d, z + Math.sin(a) * d);
    g.fillStyle = petals[i % petals.length];
    g.beginPath();
    g.arc(px, py, 2.2 + rnd(i) * 1.6, 0, Math.PI * 2);
    g.fill();
  }

  // footpaths: kraft strips from the plaza to the road, with a dotted center
  g.lineCap = 'round';
  for (const a of spokes) {
    const [x0, y0] = P(Math.cos(a) * (plazaR - 0.3), Math.sin(a) * (plazaR - 0.3));
    const [x1, y1] = P(Math.cos(a) * roadR, Math.sin(a) * roadR);
    g.strokeStyle = '#fffdf7';
    g.lineWidth = (pathW + 0.3) * k;
    g.beginPath();
    g.moveTo(x0, y0);
    g.lineTo(x1, y1);
    g.stroke();
    g.strokeStyle = '#ead9b8';
    g.lineWidth = pathW * k;
    g.stroke();
    g.strokeStyle = 'rgba(31,42,68,.35)';
    g.lineWidth = 3;
    g.setLineDash([2, 14]);
    g.stroke();
    g.setLineDash([]);
  }

  // ring road: paper margin, kraft surface, inked edges, dashed center line
  const [cx, cy] = P(0, 0);
  const ring = (r: number, w: number, color: string, dash: number[] = []) => {
    g.strokeStyle = color;
    g.lineWidth = w;
    g.setLineDash(dash);
    g.beginPath();
    g.arc(cx, cy, r * k, 0, Math.PI * 2);
    g.stroke();
    g.setLineDash([]);
  };
  ring(roadR, (roadW + 0.35) * k, '#fffdf7');
  ring(roadR, roadW * k, '#e3cfa8');
  ring(roadR - roadW / 2, 3, 'rgba(31,42,68,.55)');
  ring(roadR + roadW / 2, 3, 'rgba(31,42,68,.55)');
  ring(roadR, 4, '#fbf7ee', [22, 18]);

  // paper grain: faint fibers and specks
  for (let i = 0; i < 9000; i++) {
    const x = rnd(i + 3000) * PX;
    const y = rnd(i + 7000) * PX;
    g.fillStyle = i % 2 ? 'rgba(90,70,40,.05)' : 'rgba(255,255,255,.18)';
    g.fillRect(x, y, 1 + rnd(i) * 3, 1);
  }

  // fade the edge into the sky color so there's no visible rim
  const fade = g.createRadialGradient(cx, cy, 21 * k, cx, cy, 31 * k);
  fade.addColorStop(0, 'rgba(243,236,223,0)');
  fade.addColorStop(1, 'rgba(243,236,223,1)');
  g.fillStyle = fade;
  g.fillRect(0, 0, PX, PX);

  const t = done(c);
  t.anisotropy = 8;
  return t;
}

/** The plaza the robot lands on: a big postage stamp with a perforated edge. */
export function plazaTexture(): THREE.CanvasTexture {
  const S = 1024;
  const [c, g] = canvas(S, S);
  const cx = S / 2;
  const R = S / 2 - 8;
  // scalloped stamp edge: a disc plus a ring of bumps
  g.fillStyle = '#fffdf7';
  g.beginPath();
  g.arc(cx, cx, R - 14, 0, Math.PI * 2);
  g.fill();
  const bumps = 72;
  for (let i = 0; i < bumps; i++) {
    const a = (i / bumps) * Math.PI * 2;
    g.beginPath();
    g.arc(cx + Math.cos(a) * (R - 14), cx + Math.sin(a) * (R - 14), 13, 0, Math.PI * 2);
    g.fill();
  }
  // printed area of the stamp
  g.fillStyle = '#f8f1e2';
  g.beginPath();
  g.arc(cx, cx, R - 44, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = 'rgba(31,42,68,.6)';
  g.lineWidth = 4;
  g.setLineDash([14, 10]);
  g.beginPath();
  g.arc(cx, cx, R - 58, 0, Math.PI * 2);
  g.stroke();
  g.setLineDash([]);
  // a thin airmail band just inside the edge
  g.save();
  g.beginPath();
  g.arc(cx, cx, R - 26, 0, Math.PI * 2);
  g.arc(cx, cx, R - 40, 0, Math.PI * 2, true);
  g.clip();
  for (let i = 0; i < 120; i++) {
    g.fillStyle = i % 2 ? BLUE : RED;
    const a0 = (i / 120) * Math.PI * 2;
    const a1 = ((i + 0.55) / 120) * Math.PI * 2;
    g.beginPath();
    g.moveTo(cx, cx);
    g.arc(cx, cx, R, a0, a1);
    g.closePath();
    g.fill();
  }
  g.restore();
  const t = done(c);
  t.anisotropy = 8;
  return t;
}
