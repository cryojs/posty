import * as THREE from 'three';

/*
 * Textures for the white paper city: building faces with cut-out window grids
 * (some windows lit warm), the grey paper road, bus windows, and a soft warm
 * glow for lamp light on the ground. Everything else is plain paper material.
 */

export const PAPER = '#f8f6f1';
export const PAPER_SHADE = '#e9e5dc';
export const WARM = '#ffc56b';

const PX = 64; // canvas pixels per metre

function rng(seed: number) {
  let s = Math.floor(Math.abs(seed) * 9973 + 1) % 2147483647 || 1;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = Math.max(4, Math.round(w));
  c.height = Math.max(4, Math.round(h));
  return [c, c.getContext('2d')!] as const;
}

function tex(c: HTMLCanvasElement, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function grain(g: CanvasRenderingContext2D, w: number, h: number, rand: () => number, a = 0.035) {
  for (let i = 0; i < (w * h) / 700; i++) {
    g.fillStyle = rand() < 0.5 ? `rgba(60,50,40,${a})` : `rgba(255,255,255,${a * 2.5})`;
    g.fillRect(rand() * w, rand() * h, 1 + rand() * 4, 1);
  }
}

export type FaceStyle = {
  /** metres */
  width: number;
  height: number;
  seed: number;
  /** 0..1: how many upper windows are lit */
  lit?: number;
  /** a shop front on the ground floor, lit warm */
  shop?: boolean;
  /** tall narrow windows (towers) or wider ones */
  narrow?: boolean;
  /** leave the top this many metres blank (for a parapet / cornice) */
  cap?: number;
};

/**
 * One face of a paper building. Returns a colour map (paper with window
 * recesses) and an emissive map (white where windows glow).
 */
export function faceTextures({ width, height, seed, lit = 0.15, shop = false, narrow = false, cap = 0.5 }: FaceStyle) {
  const W = width * PX;
  const H = height * PX;
  const [c, g] = canvas(W, H);
  const [e, ge] = canvas(W, H);
  const rand = rng(seed);
  g.fillStyle = PAPER;
  g.fillRect(0, 0, W, H);
  grain(g, W, H, rand, 0.055);
  // card bows a little between its folds: slightly darker towards the edges
  const bow = g.createLinearGradient(0, 0, W, 0);
  bow.addColorStop(0, 'rgba(90,75,55,.07)');
  bow.addColorStop(0.18, 'rgba(90,75,55,0)');
  bow.addColorStop(0.82, 'rgba(90,75,55,0)');
  bow.addColorStop(1, 'rgba(90,75,55,.07)');
  g.fillStyle = bow;
  g.fillRect(0, 0, W, H);
  ge.fillStyle = '#000';
  ge.fillRect(0, 0, W, H);

  const groundH = shop ? 1.6 * PX : 0;
  const floorH = 1.05 * PX;
  const top = cap * PX;
  const floors = Math.max(1, Math.floor((H - groundH - top - 0.2 * PX) / floorH));
  const colW = narrow ? 0.62 * PX : 0.95 * PX;
  const cols = Math.max(1, Math.floor((W - 0.3 * PX) / colW));
  const ww = (W - 0.3 * PX) / cols;
  const winW = ww * (narrow ? 0.5 : 0.58);
  const winH = floorH * (narrow ? 0.66 : 0.56);

  // floor lines, like scored card
  g.strokeStyle = 'rgba(80,70,60,.10)';
  g.lineWidth = 2;
  for (let f = 0; f <= floors; f++) {
    const y = H - groundH - f * floorH;
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(W, y);
    g.stroke();
  }

  for (let f = 0; f < floors; f++) {
    // whole floors tend to be lit together, like offices in the evening
    const floorLit = rand() < lit;
    for (let k = 0; k < cols; k++) {
      const x = 0.15 * PX + ww * k + (ww - winW) / 2;
      const y = H - groundH - (f + 1) * floorH + (floorH - winH) / 2;
      const on = floorLit ? rand() < 0.75 : rand() < lit * 0.25;
      // recess: dark top-left edge, lighter inside
      g.fillStyle = on ? '#ffd994' : '#d3cfc6';
      g.fillRect(x, y, winW, winH);
      // cut-out window: shadowed top/left inside edge, lit cut edge of the card along the sill
      g.fillStyle = 'rgba(70,60,50,.3)';
      g.fillRect(x, y, winW, 3);
      g.fillRect(x, y, 3, winH);
      g.fillStyle = 'rgba(255,255,255,.85)';
      g.fillRect(x, y + winH, winW, 2);
      if (on) {
        ge.fillStyle = '#fff';
        ge.fillRect(x + 2, y + 2, winW - 4, winH - 4);
      }
    }
  }

  if (shop) {
    // big shop windows and a door, glowing
    const y = H - groundH + 0.25 * PX;
    const h = groundH - 0.25 * PX;
    const n = Math.max(1, Math.round(W / (1.6 * PX)));
    const sw = W / n;
    for (let k = 0; k < n; k++) {
      const x = sw * k + 0.12 * PX;
      g.fillStyle = '#ffd38a';
      g.fillRect(x, y, sw - 0.24 * PX, h);
      g.fillStyle = 'rgba(70,60,50,.3)';
      g.fillRect(x, y, sw - 0.24 * PX, 4);
      ge.fillStyle = '#fff';
      ge.fillRect(x + 3, y + 5, sw - 0.24 * PX - 6, h - 5);
    }
    // sign band
    g.fillStyle = PAPER_SHADE;
    g.fillRect(0, H - groundH, W, 0.22 * PX);
  }

  return { map: tex(c), emissive: tex(e) };
}

/** Grey paper road with a dashed centre line and edge lines; the texture's u runs along the road. */
export function roadTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(512, 448);
  const rand = rng(3);
  g.fillStyle = '#8a8b8f';
  g.fillRect(0, 0, 512, 448);
  grain(g, 512, 448, rand, 0.06);
  g.fillStyle = '#efece5';
  for (let x = 20; x < 512; x += 128) g.fillRect(x, 220, 70, 8);
  g.fillRect(0, 22, 512, 5);
  g.fillRect(0, 421, 512, 5);
  const t = tex(c);
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

/** Plain paper with a little grain, for pavements and the base. */
export function paperTexture(color: string, seed: number): THREE.CanvasTexture {
  const [c, g] = canvas(256, 256);
  g.fillStyle = color;
  g.fillRect(0, 0, 256, 256);
  grain(g, 256, 256, rng(seed), 0.05);
  const t = tex(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** A bus's side: a band of windows. */
export function busSideTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(512, 128);
  g.fillStyle = PAPER;
  g.fillRect(0, 0, 512, 128);
  grain(g, 512, 128, rng(5));
  g.fillStyle = '#c3bfb5';
  for (let x = 18; x < 500; x += 62) g.fillRect(x, 26, 48, 44);
  g.fillStyle = 'rgba(70,60,50,.25)';
  g.fillRect(0, 84, 512, 4);
  return tex(c);
}

/** Soft warm pool of light, for under lamps and in front of shops (additive). */
export function glowTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(128, 128);
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,200,120,0.9)');
  r.addColorStop(0.4, 'rgba(255,180,90,0.35)');
  r.addColorStop(1, 'rgba(255,170,80,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  return tex(c);
}

/** A red-and-cream gingham picnic blanket. */
export function ginghamTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(128, 128);
  g.fillStyle = '#fff3dc';
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = 'rgba(214,69,52,.55)';
  for (let i = 0; i < 8; i += 2) {
    g.fillRect(i * 16, 0, 16, 128);
    g.fillRect(0, i * 16, 128, 16);
  }
  grain(g, 128, 128, rng(9), 0.05);
  return tex(c);
}
