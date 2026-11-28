import * as THREE from 'three';

/* ------------------------------------------------------------------ *
 * Paper cutouts. Each piece is drawn flat on a canvas (fills + ink
 * outline), then given a white die-cut paper border and a soft drop
 * shadow, like a sticker or a pop-up-book piece.
 * Draw functions work in canvas pixels, origin top-left, ground at
 * the bottom edge of the art box.
 * ------------------------------------------------------------------ */

export const INK = '#1f2a44';
const PAPER = '#fffdf7';
const SCALE = 1.5; // supersample for crisp edges

export interface Cutout {
  tex: THREE.CanvasTexture;
  /** height / width of the whole texture */
  aspect: number;
  /** fraction of the texture height below the art (border + shadow) */
  padFrac: number;
}

type Draw = (g: CanvasRenderingContext2D) => void;

function cnv(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = Math.ceil(w * SCALE);
  c.height = Math.ceil(h * SCALE);
  const g = c.getContext('2d')!;
  g.scale(SCALE, SCALE);
  return [c, g] as const;
}

export function makeCutout(w: number, h: number, draw: Draw, border = 9): Cutout {
  const pad = border + 10;
  const W = w + pad * 2;
  const H = h + pad * 2;

  const [art, ga] = cnv(W, H);
  ga.translate(pad, pad);
  ga.lineJoin = 'round';
  ga.lineCap = 'round';
  draw(ga);

  // white silhouette of the art
  const [sil, gs] = cnv(W, H);
  gs.setTransform(1, 0, 0, 1, 0, 0);
  gs.drawImage(art, 0, 0);
  gs.globalCompositeOperation = 'source-in';
  gs.fillStyle = PAPER;
  gs.fillRect(0, 0, sil.width, sil.height);

  // dilate it into a paper margin
  const [margin, gm] = cnv(W, H);
  gm.setTransform(1, 0, 0, 1, 0, 0);
  for (const r of [border * 0.5, border]) {
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 10) {
      gm.drawImage(sil, Math.cos(a) * r * SCALE, Math.sin(a) * r * SCALE);
    }
  }

  const [out, go] = cnv(W, H);
  go.setTransform(1, 0, 0, 1, 0, 0);
  go.shadowColor = 'rgba(31,42,68,.28)';
  go.shadowBlur = 8 * SCALE;
  go.shadowOffsetX = 2 * SCALE;
  go.shadowOffsetY = 4 * SCALE;
  go.drawImage(margin, 0, 0);
  go.shadowColor = 'transparent';
  go.strokeStyle = 'rgba(31,42,68,.18)'; // faint cut line
  go.drawImage(art, 0, 0);

  const tex = new THREE.CanvasTexture(out);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, aspect: H / W, padFrac: pad / H };
}

/* ---------------- drawing helpers ---------------- */

function seeded(n: number) {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

let jitterSeed = 1;
const j = (amt = 1.6) => (seeded(jitterSeed++) - 0.5) * 2 * amt;

/** Fill + ink stroke. */
function paint(g: CanvasRenderingContext2D, p: Path2D, fill: string, lw = 4.5) {
  g.fillStyle = fill;
  g.fill(p);
  g.lineWidth = lw;
  g.strokeStyle = INK;
  g.stroke(p);
}

/** Slightly wobbly polygon. */
function poly(pts: Array<[number, number]>): Path2D {
  const p = new Path2D();
  pts.forEach(([x, y], i) => (i ? p.lineTo(x + j(), y + j()) : p.moveTo(x + j(), y + j())));
  p.closePath();
  return p;
}

const rect = (x: number, y: number, w: number, h: number) =>
  poly([
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ]);

function circle(x: number, y: number, r: number) {
  const p = new Path2D();
  p.arc(x, y, r, 0, Math.PI * 2);
  return p;
}

/** Union of circles with a single outline: stroke all, then fill all on top. */
function blob(g: CanvasRenderingContext2D, circles: Array<[number, number, number]>, fill: string, lw = 4.5) {
  g.lineWidth = lw * 2;
  g.strokeStyle = INK;
  for (const [x, y, r] of circles) g.stroke(circle(x, y, r));
  g.fillStyle = fill;
  for (const [x, y, r] of circles) g.fill(circle(x, y, r));
}

function window4(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, lit: boolean) {
  paint(g, rect(x, y, w, h), lit ? '#ffe36e' : '#c9d6e8', 3.5);
  g.lineWidth = 2.5;
  g.beginPath();
  g.moveTo(x + w / 2, y + 2);
  g.lineTo(x + w / 2, y + h - 2);
  g.moveTo(x + 2, y + h / 2);
  g.lineTo(x + w - 2, y + h / 2);
  g.stroke();
}

function text(g: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, color: string, font = '"Bricolage Grotesque Variable", system-ui, sans-serif') {
  g.fillStyle = color;
  g.font = `800 ${size}px ${font}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(s, x, y);
}

/* ---------------- pieces ---------------- */

export const WALLS = ['#f7efdf', '#dbe7f5', '#f7d9cf', '#dce9d2', '#f6e3ad'];
export const ROOFS = ['#d64534', '#2f5aa8', '#55607a', '#b7553f', '#3f7d4e'];

export function house(variant: number, wall: string, roof: string, seed: number): Cutout {
  jitterSeed = seed * 100 + 1;
  const lit = (k: number) => seeded(seed * 7 + k) > 0.55;
  switch (variant % 4) {
    case 0: // classic house with chimney
      return makeCutout(260, 300, (g) => {
        paint(g, rect(178, 38, 30, 70), '#b7553f');
        paint(g, poly([[8, 132], [130, 26], [252, 132]]), roof);
        paint(g, rect(28, 128, 204, 170), wall);
        paint(g, rect(108, 212, 46, 86), roof);
        g.fillStyle = INK;
        g.fill(circle(144, 256, 3.5));
        window4(g, 48, 150, 44, 44, lit(1));
        window4(g, 168, 150, 44, 44, lit(2));
        paint(g, circle(130, 92, 15), lit(3) ? '#ffe36e' : '#c9d6e8', 3.5);
      });
    case 1: // tall townhouse
      return makeCutout(190, 380, (g) => {
        paint(g, rect(18, 44, 154, 334), wall);
        paint(g, rect(6, 28, 178, 22), roof);
        for (let r = 0; r < 3; r++) for (let c = 0; c < 2; c++) window4(g, 40 + c * 70, 72 + r * 82, 40, 52, lit(r * 2 + c));
        paint(g, rect(72, 310, 46, 68), roof);
      });
    case 2: // little post office with an awning
      return makeCutout(290, 270, (g) => {
        paint(g, rect(20, 66, 250, 202), wall);
        paint(g, rect(58, 14, 174, 50), '#fbf7ee');
        text(g, 'POST', 145, 40, 34, '#d64534');
        // striped scalloped awning
        const top = 112;
        for (let i = 0; i < 9; i++) {
          const x = 14 + i * 29.5;
          const p = new Path2D();
          p.moveTo(x, top);
          p.lineTo(x + 29.5, top);
          p.lineTo(x + 29.5, top + 26);
          p.arc(x + 14.75, top + 26, 14.75, 0, Math.PI);
          p.closePath();
          g.fillStyle = i % 2 ? '#fbf7ee' : roof;
          g.fill(p);
          g.lineWidth = 3.5;
          g.strokeStyle = INK;
          g.stroke(p);
        }
        window4(g, 40, 172, 120, 78, true);
        paint(g, rect(186, 170, 60, 98), roof);
      });
    default: // wide cottage
      return makeCutout(300, 230, (g) => {
        paint(g, poly([[8, 120], [64, 38], [236, 38], [292, 120]]), roof);
        paint(g, rect(30, 114, 240, 114), wall);
        paint(g, rect(128, 150, 44, 78), roof);
        paint(g, circle(78, 162, 22), lit(1) ? '#ffe36e' : '#c9d6e8', 3.5);
        paint(g, circle(222, 162, 22), lit(2) ? '#ffe36e' : '#c9d6e8', 3.5);
      });
  }
}

/** Downtown: paper office towers and condos with window grids. */
export function tower(variant: number, wall: string, trim: string, seed: number): Cutout {
  jitterSeed = seed * 113 + 7;
  const lit = (k: number) => seeded(seed * 11 + k) > 0.6;
  /** a grid of little windows */
  const grid = (g: CanvasRenderingContext2D, x: number, y: number, cols: number, rows: number, w: number, h: number, gx: number, gy: number) => {
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const p = rect(x + c * (w + gx), y + r * (h + gy), w, h);
        g.fillStyle = lit(r * cols + c) ? '#ffe36e' : '#c9d6e8';
        g.fill(p);
        g.lineWidth = 2.5;
        g.strokeStyle = INK;
        g.stroke(p);
      }
  };
  switch (variant % 5) {
    case 0: // slim glass tower with a stepped top and an antenna
      return makeCutout(200, 640, (g) => {
        g.lineWidth = 4;
        g.strokeStyle = INK;
        g.beginPath();
        g.moveTo(100, 4);
        g.lineTo(100, 60);
        g.stroke();
        paint(g, rect(62, 56, 76, 40), trim);
        paint(g, rect(36, 92, 128, 40), trim);
        paint(g, rect(16, 128, 168, 510), wall);
        grid(g, 32, 148, 5, 15, 20, 22, 7, 10);
        paint(g, rect(72, 586, 56, 52), trim);
      });
    case 1: // wide office block with a flat roof and a water tank
      return makeCutout(320, 470, (g) => {
        paint(g, rect(214, 18, 50, 46), '#b7553f');
        paint(g, poly([[206, 18], [239, 2], [272, 18]]), '#b7553f');
        paint(g, rect(10, 60, 300, 24), trim);
        paint(g, rect(22, 80, 276, 388), wall);
        grid(g, 40, 100, 7, 10, 26, 22, 12, 12);
        paint(g, rect(110, 410, 100, 58), trim);
      });
    case 2: // condo with balconies
      return makeCutout(210, 560, (g) => {
        paint(g, rect(20, 30, 170, 528), wall);
        paint(g, rect(8, 16, 194, 20), trim);
        for (let r = 0; r < 11; r++) {
          grid(g, 36, 52 + r * 44, 3, 1, 34, 24, 18, 0);
          paint(g, rect(24, 78 + r * 44, 162, 8), trim, 3);
        }
      });
    case 3: // old stone building with a clock
      return makeCutout(260, 400, (g) => {
        paint(g, poly([[30, 110], [130, 20], [230, 110]]), trim);
        paint(g, circle(130, 76, 22), '#fbf7ee', 3.5);
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(130, 76);
        g.lineTo(130, 62);
        g.moveTo(130, 76);
        g.lineTo(140, 80);
        g.stroke();
        paint(g, rect(22, 106, 216, 292), wall);
        for (let c = 0; c < 4; c++) paint(g, rect(38 + c * 52, 126, 28, 250), '#fbf7ee', 3);
        grid(g, 42, 140, 4, 4, 20, 34, 32, 22);
      });
    default: // tall tower with a glowing crown
      return makeCutout(180, 720, (g) => {
        paint(g, poly([[90, 6], [150, 80], [30, 80]]), trim);
        paint(g, rect(20, 78, 140, 640), wall);
        grid(g, 34, 100, 4, 20, 22, 20, 8, 10);
        paint(g, rect(60, 660, 60, 58), trim);
      });
  }
}

/** The tall needle on the skyline, a nod to downtown Toronto. */
export function needleTower(): Cutout {
  jitterSeed = 4242;
  return makeCutout(140, 900, (g) => {
    g.lineWidth = 4;
    g.strokeStyle = INK;
    g.beginPath();
    g.moveTo(70, 6);
    g.lineTo(70, 120);
    g.stroke();
    paint(g, poly([[60, 120], [80, 120], [84, 300], [56, 300]]), '#e6e1d4');
    paint(g, poly([[30, 300], [110, 300], [118, 340], [22, 340]]), '#d64534');
    paint(g, rect(34, 338, 72, 18), '#c9d6e8', 3.5);
    paint(g, poly([[56, 356], [84, 356], [104, 896], [36, 896]]), '#e6e1d4');
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(70, 370);
    g.lineTo(70, 890);
    g.stroke();
  });
}

export function tree(variant: number, seed: number): Cutout {
  jitterSeed = seed * 31 + 5;
  const greens = ['#8db47a', '#6f9f63', '#a3c28a'];
  const green = greens[seed % greens.length];
  switch (variant % 3) {
    case 0:
      return makeCutout(180, 280, (g) => {
        paint(g, rect(78, 160, 24, 118), '#9b7650');
        blob(g, [[90, 92, 72], [52, 120, 40], [130, 118, 42]], green);
        g.strokeStyle = 'rgba(31,42,68,.35)';
        g.lineWidth = 3;
        g.beginPath();
        g.arc(70, 80, 18, 3.6, 5.2);
        g.arc(115, 105, 16, 3.8, 5.4);
        g.stroke();
      });
    case 1:
      return makeCutout(160, 300, (g) => {
        paint(g, rect(70, 250, 20, 48), '#9b7650');
        paint(g, poly([[80, 118], [0, 256], [160, 256]]), green);
        paint(g, poly([[80, 62], [12, 182], [148, 182]]), green);
        paint(g, poly([[80, 8], [24, 112], [136, 112]]), green);
      });
    default:
      return makeCutout(210, 120, (g) => {
        blob(g, [[52, 76, 42], [104, 54, 54], [158, 76, 44]], green);
        g.fillStyle = green;
        g.fillRect(10, 76, 190, 42);
        g.lineWidth = 4.5;
        g.strokeStyle = INK;
        g.beginPath();
        g.moveTo(10, 118);
        g.lineTo(200, 118);
        g.stroke();
      });
  }
}

export function cloud(variant: number): Cutout {
  const sets: Array<{ w: number; base: number; puffs: Array<[number, number, number]> }> = [
    { w: 300, base: 124, puffs: [[70, 92, 48], [140, 66, 60], [214, 86, 48], [258, 104, 30], [30, 108, 28]] },
    { w: 230, base: 100, puffs: [[60, 80, 40], [118, 58, 50], [176, 76, 42]] },
  ];
  const { w, base, puffs } = sets[variant % sets.length];
  return makeCutout(w, 140, (g) => {
    // where the puffs meet the flat base line
    let x0 = Infinity;
    let x1 = -Infinity;
    for (const [cx, cy, r] of puffs) {
      const dy = base - cy;
      if (Math.abs(dy) >= r) continue;
      const dx = Math.sqrt(r * r - dy * dy);
      x0 = Math.min(x0, cx - dx);
      x1 = Math.max(x1, cx + dx);
    }
    const lw = 4;
    const shapes = (draw: (p: Path2D) => void) => {
      for (const [cx, cy, r] of puffs) {
        const p = new Path2D();
        p.arc(cx, cy, r, 0, Math.PI * 2);
        draw(p);
      }
      // a strip along the bottom fills the gaps between puffs, so the base is one straight edge
      const strip = new Path2D();
      strip.rect(x0, base - 22, x1 - x0, 22);
      draw(strip);
    };
    g.save();
    // cut everything off at the base so no arcs hang below it
    g.beginPath();
    g.rect(0, 0, w, base);
    g.clip();
    // union outline: stroke every shape, then fill every shape over the inner strokes
    g.lineWidth = lw * 2;
    g.strokeStyle = INK;
    shapes((p) => g.stroke(p));
    g.fillStyle = '#ffffff';
    shapes((p) => g.fill(p));
    g.restore();
    // the flat base, drawn once, end to end
    g.lineWidth = lw;
    g.strokeStyle = INK;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(x0 + 1, base - lw / 2);
    g.lineTo(x1 - 1, base - lw / 2);
    g.stroke();
  }, 7);
}

export function sun(): Cutout {
  return makeCutout(240, 240, (g) => {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const p = poly([
        [120 + Math.cos(a - 0.13) * 76, 120 + Math.sin(a - 0.13) * 76],
        [120 + Math.cos(a) * 116, 120 + Math.sin(a) * 116],
        [120 + Math.cos(a + 0.13) * 76, 120 + Math.sin(a + 0.13) * 76],
      ]);
      paint(g, p, i % 2 ? '#f6b73c' : '#ffd84d', 3.5);
    }
    paint(g, circle(120, 120, 72), '#ffe36e');
    g.fillStyle = INK;
    g.fill(circle(98, 110, 6));
    g.fill(circle(142, 110, 6));
    g.lineWidth = 4.5;
    g.beginPath();
    g.arc(120, 124, 26, 0.35, Math.PI - 0.35);
    g.stroke();
    g.fillStyle = 'rgba(214,69,52,.35)';
    g.fill(circle(84, 132, 9));
    g.fill(circle(156, 132, 9));
  });
}

export function hills(seed: number): Cutout {
  jitterSeed = seed * 13;
  return makeCutout(900, 240, (g) => {
    const wave = (base: number, amp: number, freq: number, phase: number) => {
      const p = new Path2D();
      p.moveTo(0, 240);
      for (let x = 0; x <= 900; x += 10) p.lineTo(x, base - Math.abs(Math.sin(x / freq + phase)) * amp);
      p.lineTo(900, 240);
      p.closePath();
      return p;
    };
    paint(g, wave(170, 150, 150, seed), '#c3d6ae');
    paint(g, wave(215, 95, 110, seed * 2 + 1), '#a6c48f');
  }, 8);
}

/** Pigeon, facing right. Two frames: wings up / wings down. */
export function pigeon(wingsUp: boolean): Cutout {
  jitterSeed = wingsUp ? 400 : 500;
  return makeCutout(200, 150, (g) => {
    if (!wingsUp) paint(g, poly([[84, 84], [62, 146], [132, 92]]), '#b8c0cf');
    paint(g, poly([[16, 78], [60, 66], [62, 94]]), '#6f788d');
    const body = new Path2D();
    body.ellipse(96, 84, 56, 32, -0.08, 0, Math.PI * 2);
    paint(g, body, '#a3acbd');
    paint(g, circle(150, 60, 24), '#8a94aa');
    g.strokeStyle = '#5f9b8a';
    g.lineWidth = 6;
    g.beginPath();
    g.arc(146, 66, 20, 1.6, 2.9);
    g.stroke();
    paint(g, poly([[170, 54], [194, 62], [170, 68]]), '#f0a24a', 3);
    g.fillStyle = INK;
    g.fill(circle(156, 54, 4.5));
    g.lineWidth = 3.5;
    g.beginPath();
    g.moveTo(92, 114);
    g.lineTo(88, 128);
    g.moveTo(108, 114);
    g.lineTo(106, 128);
    g.stroke();
    if (wingsUp) paint(g, poly([[80, 72], [52, 4], [92, 30], [130, 62]]), '#c3cad7');
  });
}

/** Little red mail plane, facing right. */
export function plane(): Cutout {
  jitterSeed = 900;
  return makeCutout(300, 150, (g) => {
    paint(g, poly([[18, 70], [4, 22], [52, 64]]), '#2f5aa8');
    const body = new Path2D();
    body.moveTo(20, 66);
    body.quadraticCurveTo(120, 48, 250, 58);
    body.quadraticCurveTo(286, 74, 252, 100);
    body.quadraticCurveTo(130, 108, 24, 86);
    body.closePath();
    paint(g, body, '#d64534');
    // airmail stripe along the side
    g.save();
    g.clip(body);
    for (let x = 0; x < 300; x += 22) {
      g.fillStyle = (x / 22) % 2 ? '#2f5aa8' : '#fbf7ee';
      g.beginPath();
      g.moveTo(x, 84);
      g.lineTo(x + 11, 84);
      g.lineTo(x + 5, 94);
      g.lineTo(x - 6, 94);
      g.fill();
    }
    g.restore();
    g.lineWidth = 4.5;
    g.strokeStyle = INK;
    g.stroke(body);
    paint(g, circle(214, 70, 11), '#c9d6e8', 3.5);
    paint(g, circle(184, 70, 11), '#c9d6e8', 3.5);
    paint(g, poly([[110, 78], [168, 80], [150, 128], [118, 128]]), '#fbf7ee');
    const prop = new Path2D();
    prop.ellipse(284, 80, 6, 34, 0, 0, Math.PI * 2);
    paint(g, prop, '#55607a', 3.5);
    g.fillStyle = INK;
    g.fill(circle(136, 140, 7));
  });
}

export function postBox(): Cutout {
  jitterSeed = 700;
  return makeCutout(150, 330, (g) => {
    paint(g, rect(14, 296, 122, 32), INK);
    const body = new Path2D();
    body.moveTo(26, 300);
    body.lineTo(26, 104);
    body.lineTo(124, 104);
    body.lineTo(124, 300);
    body.closePath();
    paint(g, body, '#d64534');
    const dome = new Path2D();
    dome.moveTo(22, 84);
    dome.quadraticCurveTo(75, 6, 128, 84);
    dome.closePath();
    paint(g, dome, '#d64534');
    paint(g, rect(14, 80, 122, 26), '#c23b2c');
    paint(g, rect(44, 132, 62, 11), INK, 3);
    paint(g, rect(46, 172, 58, 42), '#fbf7ee', 3.5);
    text(g, 'POST', 75, 193, 19, '#d64534');
  });
}

export function parcels(): Cutout {
  jitterSeed = 800;
  return makeCutout(260, 300, (g) => {
    const box = (x: number, y: number, w: number, h: number) => {
      paint(g, rect(x, y, w, h), '#c89f6d');
      g.fillStyle = '#f3e3c3';
      g.fillRect(x + w / 2 - 8, y + 3, 16, h - 6);
      g.lineWidth = 3;
      g.strokeStyle = INK;
      g.strokeRect(x + w / 2 - 8, y + 3, 16, h - 6);
    };
    box(20, 172, 214, 126);
    box(44, 80, 168, 94);
    box(82, 14, 104, 68);
    paint(g, rect(40, 196, 52, 32), '#fbf7ee', 3);
    g.strokeStyle = INK;
    g.lineWidth = 2.5;
    g.beginPath();
    g.moveTo(48, 206);
    g.lineTo(82, 206);
    g.moveTo(48, 216);
    g.lineTo(74, 216);
    g.stroke();
  });
}
