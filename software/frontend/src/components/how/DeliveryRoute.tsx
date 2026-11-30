import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RouteStop } from '../../data/how';
import { NodeIcon } from './icons';

/** Posty from above, as it really looks: a wooden deck, two hub motors, green tape, a cardboard tray. Faces +x. */
function TopDownPosty() {
  return (
    <svg viewBox="0 0 64 52" className="how-route-bot" aria-hidden>
      <rect x="6" y="9" width="46" height="34" rx="2.5" fill="#c98f58" stroke="var(--color-ink)" strokeWidth="2" />
      {/* the two hub motors */}
      <rect x="34" y="1.5" width="15" height="7.5" rx="3" fill="var(--color-ink)" />
      <rect x="34" y="43" width="15" height="7.5" rx="3" fill="var(--color-ink)" />
      {/* green tape */}
      <path d="M30 14 L50 18 M32 34 L50 30 M38 12 L42 40" stroke="#44d36b" strokeWidth="4" strokeLinecap="round" />
      {/* lidar and camera */}
      <circle cx="42" cy="26" r="4" fill="var(--color-ink)" />
      <rect x="51" y="21" width="3.5" height="10" rx="1.5" fill="var(--color-ink)" />
      {/* cardboard tray with cans */}
      <rect x="9" y="13" width="18" height="26" rx="1" fill="#e2c49a" stroke="var(--color-ink)" strokeWidth="1.6" />
      <circle cx="15" cy="20" r="3" fill="#e6ef6a" stroke="var(--color-ink)" strokeWidth="1.2" />
      <circle cx="15" cy="27" r="3" fill="#f2a7c3" stroke="var(--color-ink)" strokeWidth="1.2" />
      <circle cx="21.5" cy="23.5" r="3" fill="#e6ef6a" stroke="var(--color-ink)" strokeWidth="1.2" />
    </svg>
  );
}

interface Geo {
  d: string;
  w: number;
  h: number;
  /** y of each stop's node, to stamp it once Posty rolls past */
  ys: number[];
}

/**
 * The trip a spoken request takes, drawn as a delivery route. Posty drives down it as
 * you scroll, and stamps each stop as it passes.
 */
export function DeliveryRoute({ stops }: { stops: RouteStop[] }) {
  const wrap = useRef<HTMLDivElement>(null);
  const nodes = useRef<(HTMLSpanElement | null)[]>([]);
  const trail = useRef<SVGPathElement>(null);
  const bot = useRef<HTMLDivElement>(null);
  const [geo, setGeo] = useState<Geo | null>(null);
  const [reached, setReached] = useState(-1);

  // Thread a winding road through the stops' postmarks.
  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const measure = () => {
      const box = el.getBoundingClientRect();
      const pts = nodes.current.map((n) => {
        const r = n!.getBoundingClientRect();
        return { x: r.left + r.width / 2 - box.left, y: r.top + r.height / 2 - box.top };
      });
      if (!pts.length) return;
      const wide = box.width >= 768;
      const amp = wide ? 90 : 18;
      // the road starts a little before the first stop and ends a little after the last, inside
      // the box, so both rounded ends show instead of being cut off at its edges
      const lead = wide ? 70 : 40;
      const last = pts[pts.length - 1];
      const all = [{ x: pts[0].x, y: Math.max(16, pts[0].y - lead) }, ...pts, { x: last.x, y: Math.min(box.height - 16, last.y + lead) }];
      let d = `M${all[0].x} ${all[0].y}`;
      for (let i = 1; i < all.length; i++) {
        const a = all[i - 1];
        const b = all[i];
        // the short lead-in and lead-out bend gently; the legs between stops swing wide
        const end = i === 1 || i === all.length - 1;
        const s = (i % 2 ? 1 : -1) * (end ? 0.35 : 1);
        const dy = b.y - a.y;
        d += ` C${a.x + s * amp} ${a.y + dy * 0.45} ${b.x + s * amp} ${b.y - dy * 0.45} ${b.x} ${b.y}`;
      }
      setGeo({ d, w: box.width, h: box.height, ys: pts.map((p) => p.y) });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    // web fonts change how the cards wrap; measure again once they're in
    let live = true;
    document.fonts?.ready.then(() => live && measure());
    window.addEventListener('load', measure);
    return () => {
      live = false;
      ro.disconnect();
      window.removeEventListener('load', measure);
    };
  }, [stops.length]);

  // Drive along it with the scroll.
  useEffect(() => {
    const el = wrap.current;
    const path = trail.current;
    if (!el || !path || !geo) return;
    const len = path.getTotalLength();
    path.style.strokeDasharray = `${len}`;
    let raf = 0;
    const update = () => {
      raf = 0;
      const box = el.getBoundingClientRect();
      const t = Math.min(1, Math.max(0, (window.innerHeight * 0.6 - box.top) / box.height));
      const at = t * len;
      const p = path.getPointAtLength(at);
      const q = path.getPointAtLength(Math.min(len, at + 2));
      const back = path.getPointAtLength(Math.max(0, at - 2));
      const angle = (Math.atan2(q.y - back.y, q.x - back.x) * 180) / Math.PI;
      path.style.strokeDashoffset = `${len - at}`;
      if (bot.current) bot.current.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -50%) rotate(${angle}deg)`;
      let n = -1;
      geo.ys.forEach((y, i) => {
        if (p.y >= y - 6) n = i;
      });
      setReached(n);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [geo]);

  return (
    <div ref={wrap} className="how-route relative">
      {geo && (
        <svg className="pointer-events-none absolute inset-0 overflow-visible" width={geo.w} height={geo.h} aria-hidden>
          <path d={geo.d} className="how-road" />
          <path d={geo.d} className="how-road-dashes" />
          <path ref={trail} d={geo.d} className="how-road-trail" />
        </svg>
      )}
      <div ref={bot} className="how-route-posty" aria-hidden>
        <TopDownPosty />
      </div>

      <ol className="relative">
        {stops.map((s, i) => {
          const right = i % 2 === 1;
          const stamped = i <= reached;
          return (
            <li key={s.name} className={`how-stop ${right ? 'how-stop-right' : ''}`}>
              <span
                ref={(n) => {
                  nodes.current[i] = n;
                }}
                className={`how-node ${stamped ? 'how-node-stamped' : ''}`}
              >
                <NodeIcon name={s.icon} className="h-7 w-7" />
              </span>
              <div className="how-stop-card" style={{ rotate: `${[-1, 0.8, -0.6, 1.1, -0.9, 0.6, -1.2][i % 7]}deg` }}>
                <div className="flex flex-wrap items-baseline gap-x-3">
                  <h3 className="how-stop-name">{s.name}</h3>
                  <span className="how-stop-where">{s.where}</span>
                </div>
                <p className="how-stop-does">{s.does}</p>
                {s.says && <p className={s.says.includes('(') ? 'how-stop-code' : 'how-stop-says'}>{s.says}</p>}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
