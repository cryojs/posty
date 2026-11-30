import { useEffect, useRef, useState } from 'react';
import { BRAND } from '../../brand';
import { OCCUPIED, worldSize } from '../../lib/grid';
import { moveInput } from '../../lib/heldKeys';
import { FitIcon } from '../icons';
import type { LidarMap } from '../../lidar/LidarMap';
import { useRobot } from '../../robot/store';
import type { FloorPlan, Point2D } from '../../robot/types';
import { COLORS } from './coords';
import { drawFixtures, planFixtures } from './FloorDecor';

/** world → screen: sx = tx + x * scale, sy = ty - y * scale (y up, like the map) */
interface ViewXf {
  scale: number;
  tx: number;
  ty: number;
}

const HIT_PX = 14; // how close (px) a click/hover must be to grab a destination
const FONT = '600 13px "Bricolage Grotesque Variable", ui-sans-serif, sans-serif';

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
}

/** Offscreen canvas holding the grid itself, for maps with no drawing (placeholder building). */
function gridCanvas(plan: FloorPlan): HTMLCanvasElement {
  const { width: w, height: h, data } = plan.grid;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  for (let cy = 0; cy < h; cy++)
    for (let cx = 0; cx < w; cx++) {
      const o = ((h - 1 - cy) * w + cx) * 4; // flip: row 0 of the grid is the bottom
      const occ = data[cy * w + cx] === OCCUPIED;
      img.data.set(occ ? [31, 42, 68, 255] : [251, 247, 238, 255], o);
    }
  ctx.putImageData(img, 0, 0);
  return c;
}

/**
 * The map as a flat 2D drawing, like RViz from above: plan, lidar map, route,
 * robot, rooms. Click a room or a spot to plan a trip; double-click to send.
 * `mini` = the small always-on overview in the corner of the 3D view (fixed fit,
 * no pan/zoom, no labels).
 */
export function Map2D({ plan, mini = false }: { plan: FloorPlan; mini?: boolean }) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const xf = useRef<ViewXf>({ scale: 1, tx: 0, ty: 0 });
  const fitted = useRef(false);
  const dirty = useRef(true);
  const hover = useRef<{ x: number; y: number } | null>(null);
  const [tip, setTip] = useState<{ x: number; y: number; text: string } | null>(null);
  const setFollow = useRobot((s) => s.setFollow);
  const bg = useRef<CanvasImageSource | null>(null);
  const lidarCanvas = useRef<HTMLCanvasElement | null>(null);
  const clickMode = useRobot((s) => s.clickMode);
  const { w: W, h: H } = worldSize(plan.grid);
  const ox = plan.grid.origin.x;
  const oy = plan.grid.origin.y;

  // background: the drawing if there is one, else the grid
  useEffect(() => {
    let live = true;
    bg.current = null;
    if (plan.planImage) {
      loadImage(plan.planImage).then((img) => {
        if (!live) return;
        bg.current = img;
        dirty.current = true;
      });
    } else {
      bg.current = gridCanvas(plan);
    }
    dirty.current = true;
    return () => {
      live = false;
    };
  }, [plan]);

  const fit = () => {
    const el = wrap.current;
    if (!el) return;
    const pad = mini ? 4 : 24;
    const scale = Math.min((el.clientWidth - 2 * pad) / W, (el.clientHeight - 2 * pad) / H);
    xf.current = {
      scale,
      tx: (el.clientWidth - W * scale) / 2 - ox * scale,
      ty: (el.clientHeight + H * scale) / 2 + oy * scale,
    };
    dirty.current = true;
  };

  const toScreen = (p: Point2D) => ({ x: xf.current.tx + p.x * xf.current.scale, y: xf.current.ty - p.y * xf.current.scale });
  const toWorld = (sx: number, sy: number): Point2D => ({
    x: (sx - xf.current.tx) / xf.current.scale,
    y: (xf.current.ty - sy) / xf.current.scale,
  });

  const destAt = (sx: number, sy: number) => {
    let best: FloorPlan['destinations'][number] | null = null;
    let bd = HIT_PX;
    for (const d of plan.destinations) {
      const s = toScreen(d.position);
      const dist = Math.hypot(s.x - sx, s.y - sy);
      if (dist < bd) {
        bd = dist;
        best = d;
      }
    }
    return best;
  };

  // size the canvas to its box (and re-fit) whenever the box changes
  useEffect(() => {
    const el = wrap.current;
    const cv = canvas.current;
    if (!el || !cv) return;
    const ro = new ResizeObserver(() => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      cv.width = Math.round(el.clientWidth * dpr);
      cv.height = Math.round(el.clientHeight * dpr);
      cv.style.width = `${el.clientWidth}px`;
      cv.style.height = `${el.clientHeight}px`;
      if (mini || !fitted.current) {
        fit();
        fitted.current = true;
      }
      dirty.current = true;
    });
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, mini]);

  // draw loop: only repaints when something it shows has changed
  useEffect(() => {
    let raf = 0;
    let lastSnap: unknown = null;
    let lastLidar = -1;
    let lastMap: LidarMap | null = null;
    let lastKey = '';
    let lastT = performance.now();
    let seenFocus = useRobot.getState().focus?.seq ?? 0;

    const draw = () => {
      raf = requestAnimationFrame(draw);
      const cv = canvas.current;
      if (!cv) return;
      const st = useRobot.getState();
      const now = performance.now();
      const dt = Math.min((now - lastT) / 1000, 0.1);
      lastT = now;
      // jump to a spot picked in the log (keeps the zoom; at least 4x the fit so it's findable)
      if (!mini && st.focus && st.focus.seq !== seenFocus) {
        seenFocus = st.focus.seq;
        const el = wrap.current!;
        const fitScale = Math.min(el.clientWidth / W, el.clientHeight / H);
        xf.current.scale = Math.max(xf.current.scale, fitScale * 4);
        xf.current.tx = el.clientWidth / 2 - st.focus.at.x * xf.current.scale;
        xf.current.ty = el.clientHeight / 2 + st.focus.at.y * xf.current.scale;
        dirty.current = true;
      }
      // WASD / arrows pan the full map (W = up the map)
      if (!mini) {
        const mv = moveInput();
        if (mv.x || mv.y) {
          if (st.follow) st.setFollow(false);
          const px = 700 * dt * (mv.fast ? 2.5 : 1);
          xf.current.tx -= mv.x * px;
          xf.current.ty += mv.y * px;
          dirty.current = true;
        }
      }
      const lidar = st.layers.lidar ? st.lidarMap() : null;
      const key = `${st.follow}|${st.layers.plan}|${st.layers.lidar}|${st.pendingGoal?.position.x},${st.pendingGoal?.position.y}|${st.previewPath?.length}|${st.clickMode}`;
      if (lidar && (lidar.version !== lastLidar || lidar !== lastMap)) {
        // copy the lidar RGBA into an offscreen canvas (row 0 = bottom, flipped at draw time)
        if (!lidarCanvas.current || lidarCanvas.current.width !== lidar.width) {
          lidarCanvas.current = document.createElement('canvas');
          lidarCanvas.current.width = lidar.width;
          lidarCanvas.current.height = lidar.height;
        }
        const ctx = lidarCanvas.current.getContext('2d')!;
        ctx.putImageData(new ImageData(new Uint8ClampedArray(lidar.rgba.buffer as ArrayBuffer, 0, lidar.rgba.length), lidar.width, lidar.height), 0, 0);
        lastLidar = lidar.version;
        lastMap = lidar;
        dirty.current = true;
      }
      if (st.snapshot !== lastSnap || key !== lastKey) {
        lastSnap = st.snapshot;
        lastKey = key;
        dirty.current = true;
      }
      const snap = st.snapshot;
      if (useRobot.getState().follow && snap && !mini) {
        // keep the robot in the middle
        const el = wrap.current!;
        xf.current.tx = el.clientWidth / 2 - snap.pose.x * xf.current.scale;
        xf.current.ty = el.clientHeight / 2 + snap.pose.y * xf.current.scale;
      }
      if (!dirty.current) return;
      dirty.current = false;

      const dpr = cv.width / Math.max(1, cv.clientWidth);
      const c = cv.getContext('2d')!;
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.fillStyle = COLORS.background;
      c.fillRect(0, 0, cv.width, cv.height);
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      const { scale, tx, ty } = xf.current;
      const S = (p: Point2D) => [tx + p.x * scale, ty - p.y * scale] as const;
      const [x0, y1] = S({ x: ox, y: oy });
      const [x1, y0] = S({ x: ox + W, y: oy + H });

      // floor
      c.fillStyle = COLORS.wall;
      c.fillRect(x0, y0, x1 - x0, y1 - y0);
      if (bg.current && (st.layers.plan || !plan.planImage)) {
        c.imageSmoothingEnabled = true;
        c.globalAlpha = st.layers.lidar && plan.planImage ? 0.85 : 1;
        c.drawImage(bg.current, x0, y0, x1 - x0, y1 - y0);
        c.globalAlpha = 1;
        // the rooms' furniture layout
        const world = st.client?.getWorld?.();
        if (world) drawFixtures(c, planFixtures(world.furniture, plan.floor), S, scale);
      }
      if (lidar && lidarCanvas.current) {
        c.imageSmoothingEnabled = false;
        c.save();
        // lidar rows run bottom-up: flip vertically into place
        c.translate(x0, y1);
        c.scale((x1 - x0) / lidar.width, -(y1 - y0) / lidar.height);
        c.drawImage(lidarCanvas.current, 0, 0);
        c.restore();
      }
      c.strokeStyle = COLORS.ink;
      c.lineWidth = 2;
      c.strokeRect(x0, y0, x1 - x0, y1 - y0);

      // live lidar hits
      if (lidar?.lastScan && !mini) {
        const sc = lidar.lastScan;
        c.fillStyle = 'rgba(214,69,52,0.85)';
        const r = Math.max(1, Math.min(2.2, scale * 0.04));
        for (let i = 0; i < sc.ranges.length; i += 2) {
          const d = sc.ranges[i];
          if (!Number.isFinite(d) || d > sc.rangeMax) continue;
          const a = sc.pose.theta + sc.angleMin + i * sc.angleIncrement;
          const [hx, hy] = S({ x: sc.pose.x + Math.cos(a) * d, y: sc.pose.y + Math.sin(a) * d });
          c.fillRect(hx - r / 2, hy - r / 2, r, r);
        }
      }

      // obstacles
      for (const o of snap?.obstacles ?? []) {
        if (o.floor !== plan.floor) continue;
        const [cx, cy] = S(o.center);
        const s = o.size * scale;
        c.fillStyle = '#e8913a';
        c.fillRect(cx - s / 2, cy - s / 2, s, s);
        c.strokeStyle = COLORS.ink;
        c.lineWidth = 1;
        c.strokeRect(cx - s / 2, cy - s / 2, s, s);
      }

      const line = (pts: Point2D[], color: string, width: number, dash: number[] = []) => {
        if (pts.length < 2) return;
        c.beginPath();
        pts.forEach((p, i) => {
          const [x, y] = S(p);
          if (i === 0) c.moveTo(x, y);
          else c.lineTo(x, y);
        });
        c.strokeStyle = color;
        c.lineWidth = width;
        c.lineJoin = 'round';
        c.lineCap = 'round';
        c.setLineDash(dash);
        c.stroke();
        c.setLineDash([]);
      };
      if (st.previewPath) line(st.previewPath, COLORS.preview, mini ? 1.5 : 2.5, [6, 5]);
      if (snap && snap.path.length > 1 && snap.floor === plan.floor) line(snap.path, COLORS.route, mini ? 2 : 3.5);

      // destinations: card disc, ink ring, red dot (same look as the 3D pads)
      const padR = mini ? 3.2 : Math.max(5, Math.min(9, scale * 0.3));
      const goalPos = snap?.goal && snap.status !== 'arrived' && snap.status !== 'cancelled' ? snap.goal.position : null;
      for (const d of plan.destinations) {
        const [x, y] = S(d.position);
        c.beginPath();
        c.arc(x, y, padR, 0, Math.PI * 2);
        c.fillStyle = COLORS.robot;
        c.fill();
        c.lineWidth = Math.max(1.5, padR * 0.35);
        c.strokeStyle = COLORS.ink;
        c.stroke();
        c.beginPath();
        c.arc(x, y, padR * 0.38, 0, Math.PI * 2);
        c.fillStyle = COLORS.red;
        c.fill();
      }

      // pins for the current goal (red) and the trip being planned (blue)
      const pinAt = (p: Point2D, color: string) => {
        const [x, y] = S(p);
        const r = mini ? 4.5 : 8;
        c.beginPath();
        c.arc(x, y - r * 2.1, r, Math.PI * 0.82, Math.PI * 0.18);
        c.lineTo(x, y);
        c.closePath();
        c.fillStyle = color;
        c.fill();
        c.lineWidth = 1.5;
        c.strokeStyle = COLORS.robot;
        c.stroke();
        c.beginPath();
        c.arc(x, y - r * 2.1, r * 0.38, 0, Math.PI * 2);
        c.fillStyle = COLORS.robot;
        c.fill();
      };
      if (goalPos) pinAt(snap!.trip && snap!.trip.stage !== 'to_destination' ? snap!.trip.door : goalPos, COLORS.goal);
      if (st.pendingGoal && (st.pendingGoal.floor ?? plan.floor) === plan.floor) pinAt(st.pendingGoal.position, COLORS.preview);

      // labels (full map only), drawn as little paper tags
      if (!mini) {
        c.font = FONT;
        c.textBaseline = 'middle';
        for (const d of plan.destinations) {
          const [x, y] = S(d.position);
          const tw = c.measureText(d.name).width;
          const bx = x + padR + 5;
          const by = y - 10;
          c.fillStyle = 'rgba(251,247,238,0.94)';
          c.strokeStyle = COLORS.ink;
          c.lineWidth = 1.5;
          c.beginPath();
          c.roundRect(bx, by, tw + 12, 20, 6);
          c.fill();
          c.stroke();
          c.fillStyle = COLORS.ink;
          c.fillText(d.name, bx + 6, by + 10.5);
        }
      }

      // robot: a "you are here" dot, like a phone map: blue with a white ring,
      // a soft halo, and a beam fanning out the way it faces
      if (snap && snap.floor === plan.floor) {
        const [x, y] = S(snap.pose);
        drawHereDot(c, x, y, -snap.pose.theta, mini ? 5.5 : 8);
      }

      // crosshair under the cursor while placing
      if (hover.current && !mini) {
        const { x, y } = hover.current;
        c.strokeStyle = clickMode === 'obstacle' ? '#e8913a' : COLORS.preview;
        c.lineWidth = 1.5;
        c.beginPath();
        c.arc(x, y, 6, 0, Math.PI * 2);
        c.stroke();
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [plan, mini, clickMode, W, H, ox, oy]);

  // --- interaction -----------------------------------------------------------
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);

  const local = (e: React.PointerEvent | React.WheelEvent | React.MouseEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    drag.current = { ...local(e), moved: false };
    (e.target as Element).setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const p = local(e);
    hover.current = p;
    dirty.current = true;
    const d = drag.current;
    if (d && !mini) {
      const dx = p.x - d.x;
      const dy = p.y - d.y;
      if (d.moved || Math.hypot(dx, dy) > 4) {
        if (!d.moved) setFollow(false);
        d.moved = true;
        xf.current.tx += dx;
        xf.current.ty += dy;
        d.x = p.x;
        d.y = p.y;
      }
    }
    const dest = destAt(p.x, p.y);
    const w = toWorld(p.x, p.y);
    const inside = w.x >= ox && w.y >= oy && w.x <= ox + W && w.y <= oy + H;
    // what "Posty, go there" means right now
    if (dest) useRobot.getState().setPointer(dest.position, dest.name);
    else if (inside) useRobot.getState().setPointer(w);
    setTip(dest ? { ...p, text: dest.name } : inside && !mini ? { ...p, text: `x ${w.x.toFixed(1)}  y ${w.y.toFixed(1)} m` } : null);
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (d?.moved) return;
    const p = local(e);
    const st = useRobot.getState();
    const dest = destAt(p.x, p.y);
    if (dest && st.clickMode !== 'obstacle') st.pickGoal({ position: dest.position, floor: dest.floor, label: dest.name });
    else st.mapClick(toWorld(p.x, p.y));
  };
  const onDoubleClick = () => {
    const st = useRobot.getState();
    if (st.pendingGoal && st.previewPath) void st.sendPending();
  };
  const onWheel = (e: React.WheelEvent) => {
    if (mini) return;
    const p = local(e);
    const k = Math.exp(-e.deltaY * 0.0015);
    const el = wrap.current!;
    const minScale = Math.min(el.clientWidth / W, el.clientHeight / H) * 0.5;
    const next = Math.max(minScale, Math.min(xf.current.scale * k, 200));
    const f = next / xf.current.scale;
    // zoom about the cursor
    xf.current.tx = p.x - (p.x - xf.current.tx) * f;
    xf.current.ty = p.y - (p.y - xf.current.ty) * f;
    xf.current.scale = next;
    dirty.current = true;
  };

  // wheel needs a non-passive listener so the page doesn't scroll while zooming
  useEffect(() => {
    const cv = canvas.current;
    if (!cv || mini) return;
    const stop = (e: WheelEvent) => e.preventDefault();
    cv.addEventListener('wheel', stop, { passive: false });
    return () => cv.removeEventListener('wheel', stop);
  }, [mini]);

  return (
    <div ref={wrap} className="relative h-full w-full overflow-hidden" style={{ cursor: clickMode === 'obstacle' ? 'copy' : 'crosshair' }}>
      <canvas
        ref={canvas}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={() => {
          hover.current = null;
          dirty.current = true;
          setTip(null);
        }}
        onDoubleClick={onDoubleClick}
        onWheel={onWheel}
        className="block touch-none"
        aria-label={`Map of ${plan.name}. Click a room or a spot to plan a trip for ${BRAND.name}.`}
      />
      {tip && (
        <div
          className="pointer-events-none absolute z-10 whitespace-nowrap rounded-md bg-ink px-2 py-0.5 font-paper text-xs font-medium text-card"
          style={{ left: tip.x + 12, top: tip.y + 12 }}
        >
          {tip.text}
        </div>
      )}
      {!mini && (
        <div className="absolute bottom-3 right-3">
          <button
            onClick={() => {
              setFollow(false);
              fit();
            }}
            className="sticker sticker-sm relative inline-flex items-center gap-1.5 px-3 py-1 text-sm"
            title="Show the whole floor"
          >
            <FitIcon /> fit
          </button>
        </div>
      )}
    </div>
  );
}

const HERE_BLUE = '#2f74e0';

/** The robot as a map location dot. `th` is the heading on screen (y down), `r` the dot radius in px. */
export function drawHereDot(c: CanvasRenderingContext2D, x: number, y: number, th: number, r: number) {
  // beam: a soft cone that fades with distance
  const reach = r * 4.6;
  const beam = c.createRadialGradient(x, y, r * 0.6, x, y, reach);
  beam.addColorStop(0, 'rgba(47,116,224,0.55)');
  beam.addColorStop(1, 'rgba(47,116,224,0)');
  c.beginPath();
  c.moveTo(x, y);
  c.arc(x, y, reach, th - 0.55, th + 0.55);
  c.closePath();
  c.fillStyle = beam;
  c.fill();
  // halo
  c.beginPath();
  c.arc(x, y, r * 2.3, 0, Math.PI * 2);
  c.fillStyle = 'rgba(47,116,224,0.14)';
  c.fill();
  // white ring with a soft shadow, then the dot
  c.save();
  c.shadowColor = 'rgba(31,42,68,0.45)';
  c.shadowBlur = r * 0.9;
  c.shadowOffsetY = r * 0.15;
  c.beginPath();
  c.arc(x, y, r + Math.max(2, r * 0.35), 0, Math.PI * 2);
  c.fillStyle = '#ffffff';
  c.fill();
  c.restore();
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fillStyle = HERE_BLUE;
  c.fill();
}
