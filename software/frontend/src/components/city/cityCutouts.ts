import { makeCutout, type Cutout } from '../home/cutouts';

const INK = '#35415a';
const PAPER = '#fff9eb';
const WALLS = ['#f4d4af', '#bcd7df', '#edc0b4', '#c8d7b0', '#e8c5d8', '#f1dfa9'];
const ROOFS = ['#577ba1', '#bc6555', '#638d7a', '#687c99'];

function path(g: CanvasRenderingContext2D, points: number[][], color: string, line = 3) {
  g.beginPath();
  points.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y));
  g.closePath();
  g.fillStyle = color;
  g.fill();
  g.strokeStyle = INK;
  g.lineWidth = line;
  g.stroke();
}
function box(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string, line = 3) {
  path(g, [[x, y], [x + w, y + .7], [x + w - .6, y + h], [x + .4, y + h]], color, line);
}
function line(g: CanvasRenderingContext2D, x: number, y: number, x2: number, y2: number, color = INK, width = 2) {
  g.beginPath(); g.moveTo(x, y); g.lineTo(x2, y2); g.strokeStyle = color; g.lineWidth = width; g.stroke();
}
function window(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, lit: boolean, balcony: boolean) {
  box(g, x, y, w, h, lit ? '#f8dc87' : '#b8cddd', 2.5);
  line(g, x + w / 2, y + 1, x + w / 2, y + h, PAPER, 2.5);
  line(g, x + 1, y + h * .48, x + w - 1, y + h * .48, PAPER, 2.5);
  line(g, x - 3, y + h + 3, x + w + 3, y + h + 3, INK, 2.5);
  if (balcony) {
    line(g, x - 5, y + h - 5, x + w + 5, y + h - 5, INK, 2.5);
    for (let i = 0; i < 5; i++) line(g, x - 3 + (w + 6) * i / 4, y + h - 5, x - 3 + (w + 6) * i / 4, y + h + 3, INK, 1.5);
  }
}

/** One illustrated facade: the white die-cut margin comes from the original paper landscape. */
export function buildingCutout(kind: string, seed: number, aspect: number, distant = false): Cutout {
  const W = 240;
  const H = Math.max(180, Math.min(560, W * aspect));
  const shop = kind === 'shop';
  const wall = WALLS[seed % WALLS.length];
  const roof = ROOFS[Math.floor(seed / 3) % ROOFS.length];
  const red = seed % 2 ? '#bf5144' : '#456f9d';
  const top = shop ? H * .18 : kind === 'gable' ? H * .24 : H * .2;
  const shopTop = H - (shop ? H * .6 : 85);
  return makeCutout(W, H, g => {
    // Chimneys stand behind the one-piece roof silhouette.
    if (!shop) {
      box(g, 160, top * .12, 18, top * .8, '#c87961');
      box(g, 156, top * .12, 26, 8, '#edb7a0', 2.5);
    }
    box(g, 12, top, W - 24, H - top - 3, wall);
    if (kind === 'gable') {
      path(g, [[3, top + 3], [120, 10], [237, top + 3]], roof);
      window(g, 108, top * .50, 24, 22, true, false);
    } else if (shop) {
      box(g, 5, top - 14, W - 10, 19, roof);
    } else {
      path(g, [[4, top + 1], [30, 16], [207, 18], [236, top + 2]], roof);
      [52, 112, 172].forEach(x => {
        path(g, [[x - 4, top * .57], [x + 12, top * .33], [x + 28, top * .57]], PAPER, 2);
        window(g, x, top * .57, 24, top * .33, false, false);
      });
    }
    box(g, 7, top + 2, W - 14, 9, PAPER, 2.5);
    const rows = shop ? 0 : Math.max(1, Math.min(5, Math.floor((shopTop - top - 20) / 57)));
    const rowH = (shopTop - top - 22) / Math.max(rows, 1);
    for (let r = 0; r < rows; r++) {
      const y = top + 22 + r * rowH;
      [38, 103, 168].forEach((x, col) => window(g, x, y, 33, Math.min(39, rowH - 13), (seed + r * 3 + col) % 4 === 0, !distant && (r === 0 || r === rows - 1)));
      line(g, 16, y + rowH - 6, 224, y + rowH - 5, '#8e81714d', 1.5);
    }
    // A glazed shopfront and striped scalloped awning anchor the ground floor.
    const frontY = shopTop + 25;
    box(g, 29, frontY, 112, H - frontY - 12, '#f7dda0');
    line(g, 85, frontY, 85, H - 12, PAPER, 4);
    box(g, 157, frontY, 52, H - frontY - 3, roof);
    box(g, 165, frontY + 9, 36, Math.max(16, H - frontY - 31), '#bfd4dc', 2);
    g.fillStyle = PAPER; g.beginPath(); g.arc(199, H - 17, 2.5, 0, Math.PI * 2); g.fill();
    for (let i = 0; i < 10; i++) {
      const x = 20 + i * 20;
      g.beginPath(); g.moveTo(x, shopTop + 9); g.lineTo(x + 20, shopTop + 9);
      g.lineTo(x + 20, shopTop + 27); g.quadraticCurveTo(x + 10, shopTop + 36, x, shopTop + 27); g.closePath();
      g.fillStyle = i % 2 ? PAPER : red; g.fill(); g.lineWidth = 1.5; g.strokeStyle = INK; g.stroke();
    }
    if (!distant) {
      const label = ['POST', 'CAFÉ', 'FLEURS', 'PAIN'][seed % 4];
      box(g, 70, shopTop - 15, 100, 22, PAPER, 2);
      g.font = 'bold 14px monospace'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = red;
      g.fillText(label, 120, shopTop - 3);
      // Fine paper flecks, confined to the facade so the cut edge stays crisp.
      g.fillStyle = '#715b3a12';
      for (let i = 0; i < 110; i++) g.fillRect(18 + (i * 47 % 200), top + 15 + (i * 71 % Math.max(1, H - top - 22)), 1.5, .8);
    }
    line(g, 10, H - 2, 230, H - 2, INK, 3);
  }, distant ? 5 : 7);
}

/** Side-view cars and buses, with ink wheels and friendly, rounded cut-paper bodies. */
export function vehicleCutout(bus: boolean, tone: string): Cutout {
  const W = bus ? 480 : 320;
  const H = bus ? 190 : 175;
  return makeCutout(W, H, g => {
    const body = new Path2D();
    if (bus) {
      body.moveTo(15, 143); body.lineTo(15, 32); body.quadraticCurveTo(15, 15, 35, 15);
      body.lineTo(420, 15); body.quadraticCurveTo(448, 15, 454, 45); body.lineTo(466, 137);
      body.quadraticCurveTo(466, 150, 450, 150); body.lineTo(27, 150); body.closePath();
    } else {
      body.moveTo(16, 139); body.lineTo(14, 100); body.quadraticCurveTo(14, 86, 40, 82);
      body.lineTo(75, 38); body.quadraticCurveTo(84, 26, 107, 26); body.lineTo(189, 26);
      body.quadraticCurveTo(208, 26, 220, 43); body.lineTo(248, 83); body.lineTo(293, 94);
      body.quadraticCurveTo(307, 98, 307, 116); body.lineTo(305, 139); body.closePath();
    }
    g.fillStyle = tone; g.fill(body); g.strokeStyle = INK; g.lineWidth = 4; g.stroke(body);
    if (bus) {
      for (let x = 34; x < 375; x += 62) box(g, x, 34, 48, 51, '#d2e4e9', 3);
      path(g, [[405, 33], [430, 33], [445, 87], [405, 87]], '#d2e4e9');
      box(g, 397, 99, 48, 48, PAPER, 2);
      line(g, 421, 100, 421, 146, INK, 2);
      line(g, 22, 101, 382, 101, PAPER, 10);
    } else {
      path(g, [[83, 40], [143, 40], [143, 80], [54, 80]], '#d2e4e9');
      path(g, [[155, 40], [191, 40], [222, 80], [155, 80]], '#d2e4e9');
      line(g, 150, 87, 150, 133, INK, 2);
      line(g, 164, 93, 180, 93, INK, 3);
      line(g, 27, 122, 293, 122, PAPER, 5);
    }
    const wheelY = bus ? 151 : 139;
    [bus ? 87 : 72, bus ? 370 : 244].forEach(x => {
      g.beginPath(); g.arc(x, wheelY, bus ? 28 : 25, 0, Math.PI * 2); g.fillStyle = INK; g.fill();
      g.beginPath(); g.arc(x, wheelY, 12, 0, Math.PI * 2); g.fillStyle = PAPER; g.fill();
      g.beginPath(); g.arc(x, wheelY, 5, 0, Math.PI * 2); g.fillStyle = '#91a5ba'; g.fill();
    });
    box(g, W - 27, bus ? 112 : 102, 13, 12, '#ffe599', 2);
    box(g, 15, bus ? 112 : 103, 10, 12, '#b94c40', 2);
  }, 6);
}


/** A single sheet of warm kraft paper, with an open arch and drawn ironwork. */
export function eiffelCutout(): Cutout {
  return makeCutout(260, 680, g => {
    const silhouette = new Path2D('M 126 35 L 134 35 L 141 170 Q 148 360 185 505 L 244 670 L 193 670 Q 181 555 130 555 Q 79 555 67 670 L 16 670 L 75 505 Q 112 360 119 170 Z');
    g.fillStyle = '#ba8260'; g.fill(silhouette);
    g.strokeStyle = INK; g.lineWidth = 5; g.stroke(silhouette);
    g.save(); g.clip(silhouette);
    for (let y = 165; y < 665; y += 45) {
      const half = 8 + Math.pow((y - 100) / 570, 2) * 104;
      line(g, 130-half, y, 130+half+10, y+45, '#795849', 4);
      line(g, 130+half, y, 130-half-10, y+45, '#795849', 4);
      line(g, 130-half, y, 130+half, y, '#edd1a7', 3);
    }
    g.restore();
    box(g, 65, 494, 130, 17, '#d9ad80', 4);
    box(g, 94, 345, 72, 13, '#d9ad80', 4);
    box(g, 114, 156, 32, 10, '#d9ad80', 3);
    line(g, 130, 36, 130, 2, INK, 4);
    box(g, 132, 4, 12, 21, '#355f92', 1);
    box(g, 144, 4, 12, 21, PAPER, 1);
    box(g, 156, 4, 12, 21, '#c55643', 1);
  }, 7);
}

export function stallCutout(seed: number): Cutout {
  const stripe = ['#b95749', '#527d9b', '#6e9170'][seed % 3];
  return makeCutout(240, 265, g => {
    box(g, 24, 50, 9, 210, '#c8a67d');
    box(g, 207, 50, 9, 210, '#c8a67d');
    box(g, 20, 175, 200, 86, '#d3ac7d');
    for (let x=33; x<215; x+=28) line(g, x, 185, x, 251, '#a67b59', 2);
    for (let i=0; i<18; i++) {
      const x=35+(i%9)*21, y=160-Math.floor(i/9)*13;
      g.beginPath(); g.arc(x,y,10,0,Math.PI*2);
      g.fillStyle=['#c95843','#edbe61','#86a16b'][i%3]; g.fill();
      g.strokeStyle=INK; g.lineWidth=2; g.stroke();
      line(g,x,y-10,x+2,y-14,'#537255',2);
    }
    box(g, 14, 176, 212, 15, '#e7cba4');
    path(g, [[6,61],[34,8],[205,8],[234,61]], PAPER);
    for(let i=0;i<7;i++) {
      const left=34+i*24.4;
      if(i%2===0) path(g,[[left,9],[left+24.4,9],[6+(i+1)*32.6,61],[6+i*32.6,61]],stripe,1);
    }
    for(let i=0;i<7;i++) box(g,6+i*32.6,61,32.6,20,i%2 ? PAPER:stripe,2);
  }, 7);
}

export function personCutout(tone: string): Cutout {
  return makeCutout(110, 240, g => {
    path(g,[[34,143],[56,145],[48,224],[22,227]],'#43536a');
    path(g,[[58,145],[76,142],[90,218],[70,226]],'#43536a');
    box(g,15,221,35,14,INK,2); box(g,69,221,35,14,INK,2);
    path(g,[[33,72],[74,72],[88,154],[24,154]],tone,4);
    line(g,34,82,14,145,tone,17); line(g,74,84,98,133,tone,17);
    line(g,14,145,16,154,'#d9a481',11); line(g,98,133,94,143,'#d9a481',11);
    box(g,46,58,18,21,'#d9a481',2);
    g.beginPath();g.ellipse(55,40,23,29,-.1,0,Math.PI*2);g.fillStyle='#e4b48f';g.fill();g.strokeStyle=INK;g.lineWidth=3;g.stroke();
    path(g,[[32,37],[32,18],[49,7],[70,13],[80,32],[56,24]],'#59483e',2);
    line(g,64,39,65,41,INK,3);
    path(g,[[32,74],[76,72],[75,85],[35,90]],'#c45142',2);
    line(g,60,94,60,141,INK,2);
  }, 5);
}

export function birdCutout(): Cutout {
  return makeCutout(230, 130, g => {
    path(g,[[16,92],[66,82],[80,59],[58,10],[82,18],[133,70],[158,64],[180,76],[208,80],[184,92],[174,107],[133,115],[90,104],[47,113]],'#f7efdb',3);
    path(g,[[180,76],[216,82],[184,91]],'#d99a52',2);
    path(g,[[91,86],[109,37],[126,15],[130,68],[148,92],[128,101]],'#c2d6de',3);
    line(g,104,87,125,63,'#7494aa',2);
    g.beginPath(); g.arc(172,80,3,0,Math.PI*2);g.fillStyle=INK;g.fill();
  }, 5);
}

/** A green Paris park bench. */
export function benchCutout(): Cutout {
  const green = '#3f6b55';
  return makeCutout(200, 112, g => {
    box(g, 22, 60, 10, 50, INK, 2);
    box(g, 168, 60, 10, 50, INK, 2);
    line(g, 32, 34, 32, 58, INK, 3);
    line(g, 168, 34, 168, 58, INK, 3);
    box(g, 8, 4, 184, 13, green, 2.5);
    box(g, 8, 22, 184, 13, green, 2.5);
    box(g, 2, 54, 196, 14, green, 2.5);
  }, 5);
}

/** A stone fountain: a round basin, a bowl on a pedestal and three jets. */
export function fountainCutout(): Cutout {
  const stone = '#eadfc9';
  const water = '#8fc3e0';
  return makeCutout(260, 232, g => {
    g.lineCap = 'round';
    for (const s of [-1, 1]) {
      g.beginPath();
      g.moveTo(130, 84);
      g.quadraticCurveTo(130 + s * 66, 10, 130 + s * 98, 168);
      g.strokeStyle = water;
      g.lineWidth = 7;
      g.stroke();
    }
    line(g, 130, 90, 130, 14, water, 9);
    box(g, 117, 96, 26, 76, stone);
    path(g, [[82, 84], [178, 84], [162, 102], [98, 102]], stone);
    path(g, [[8, 168], [252, 168], [244, 228], [16, 228]], stone);
    path(g, [[16, 168], [244, 168], [236, 184], [24, 184]], water, 2);
  }, 7);
}

/** The carousel that turns at the foot of the Eiffel Tower: striped roof, gold poles, three horses. */
export function carouselCutout(): Cutout {
  const red = '#c95843';
  const cream = '#fff3dc';
  const gold = '#e2b65a';
  return makeCutout(300, 312, g => {
    // the platform and the drum it turns on
    box(g, 6, 262, 288, 18, '#e7cba4');
    box(g, 16, 280, 268, 28, red);
    for (let x = 40; x < 270; x += 46) {
      g.beginPath();
      g.arc(x, 294, 6, 0, Math.PI * 2);
      g.fillStyle = gold;
      g.fill();
    }
    // centre column and outer posts
    box(g, 132, 96, 36, 166, '#f6e3ad');
    for (const x of [22, 278]) box(g, x - 5, 96, 10, 166, gold, 2);
    // horses on their poles, at different heights
    const horse = (x: number, y: number, f: number, coat: string) => {
      line(g, x, 96, x, 262, gold, 4);
      g.beginPath();
      g.ellipse(x, y, 30, 14, 0, 0, Math.PI * 2);
      g.fillStyle = coat;
      g.fill();
      g.strokeStyle = INK;
      g.lineWidth = 3;
      g.stroke();
      path(g, [[x + 20 * f, y - 8], [x + 36 * f, y - 36], [x + 54 * f, y - 28], [x + 38 * f, y - 20], [x + 30 * f, y + 2]], coat);
      line(g, x - 18 * f, y + 10, x - 30 * f, y + 32, INK, 4);
      line(g, x + 16 * f, y + 10, x + 24 * f, y + 34, INK, 4);
      line(g, x - 28 * f, y - 4, x - 40 * f, y + 18, INK, 5);
      path(g, [[x - 10, y - 13], [x + 10, y - 13], [x + 8, y + 6], [x - 8, y + 6]], red, 2);
    };
    horse(74, 200, 1, cream);
    horse(150, 176, -1, '#c9b38f');
    horse(226, 214, 1, cream);
    // striped roof, scalloped valance, flag
    path(g, [[150, 14], [296, 86], [4, 86]], cream);
    for (let i = 0; i < 8; i += 2) path(g, [[150, 14], [4 + i * 36.5, 86], [4 + (i + 1) * 36.5, 86]], red, 2);
    for (let i = 0; i < 8; i++) {
      g.beginPath();
      g.moveTo(4 + i * 36.5, 86);
      g.arc(4 + i * 36.5 + 18.25, 86, 18.25, Math.PI, 0, true);
      g.closePath();
      g.fillStyle = i % 2 ? red : cream;
      g.fill();
      g.strokeStyle = INK;
      g.lineWidth = 2.5;
      g.stroke();
    }
    line(g, 150, 14, 150, -4, INK, 3);
    path(g, [[150, -4], [176, 2], [150, 9]], '#527d9b', 2);
  }, 7);
}
