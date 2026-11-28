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

/** Airmail envelope: striped border, a stamp, a couple of address lines. */
export function envelopeTexture(): THREE.CanvasTexture {
  const W = 256;
  const H = 164;
  const [c, g] = canvas(W, H);
  g.fillStyle = CARD;
  g.fillRect(0, 0, W, H);

  // diagonal red/blue stripes, then punch out the middle
  g.save();
  g.beginPath();
  g.rect(0, 0, W, H);
  g.rect(14, 14, W - 28, H - 28);
  g.clip('evenodd');
  for (let x = -H, i = 0; x < W + H; x += 18, i++) {
    g.fillStyle = i % 2 ? BLUE : RED;
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x + 10, 0);
    g.lineTo(x + 10 - H, H);
    g.lineTo(x - H, H);
    g.fill();
  }
  g.restore();

  // stamp
  g.fillStyle = '#efe4cf';
  g.fillRect(W - 66, 24, 40, 46);
  g.strokeStyle = RED;
  g.lineWidth = 3;
  g.strokeRect(W - 66, 24, 40, 46);
  g.fillStyle = INK;
  g.fillRect(W - 56, 42, 20, 14);
  // postmark circle over the stamp
  g.strokeStyle = 'rgba(31,42,68,.55)';
  g.lineWidth = 2;
  g.beginPath();
  g.arc(W - 78, 52, 18, 0, Math.PI * 2);
  g.stroke();

  // address scribbles
  g.strokeStyle = INK;
  g.lineWidth = 4;
  g.lineCap = 'round';
  for (const [y, w] of [
    [92, 110],
    [110, 86],
    [128, 98],
  ]) {
    g.beginPath();
    g.moveTo(70, y);
    for (let x = 70; x < 70 + w; x += 8) g.lineTo(x, y + Math.sin(x * 0.5) * 2);
    g.stroke();
  }
  return done(c);
}

/** A big round postmark to print on the ground where Pidge lands. */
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
  const text = 'PIDGE POST ★ DELIVERY ROBOT ★ PIDGE POST ★ DELIVERY ROBOT ★ ';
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

/** Wavy cancellation lines, drawn next to the postmark. */
export function cancelLinesTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(1024, 512);
  g.strokeStyle = RED;
  g.globalAlpha = 0.85;
  g.lineWidth = 14;
  g.lineCap = 'round';
  for (let i = 0; i < 5; i++) {
    const y = 70 + i * 92;
    g.beginPath();
    for (let x = 20; x <= 1004; x += 6) {
      const yy = y + Math.sin(x / 42) * 22;
      if (x === 20) g.moveTo(x, yy);
      else g.lineTo(x, yy);
    }
    g.stroke();
  }
  return done(c);
}
