import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { BRAND, LINKS } from '../brand';
import { CutLetters } from '../components/CutLetters';
import { Postmark, RobotDoodle } from '../components/doodles';
import { DeliveryRoute } from '../components/how/DeliveryRoute';
import { NodeIcon } from '../components/how/icons';
import { asset, Media, PhotoSlot, Tape } from '../components/how/media';
import { GitHubIcon } from '../components/SiteChrome';
import { AUTONOMY, BUILD, DEMO_VIDEO, INSIDE_SNAPS, PARTS, ROUTE, TEAM } from '../data/how';

function SectionTitle({ text, children }: { text: string; children?: string }) {
  return (
    <header className="how-section-head">
      <h2 className="how-h2" aria-label={text}>
        <CutLetters text={text} />
      </h2>
      {children && <p className="how-lede">{children}</p>}
    </header>
  );
}

/** The demo video on a postcard (an empty slot until DEMO_VIDEO is set). Plays with sound only when asked. */
function DemoPostcard() {
  const [playing, setPlaying] = useState(false);
  return (
    <figure className="how-postcard">
      <div className="how-postcard-window">
        {!DEMO_VIDEO.src ? (
          <PhotoSlot className="h-full w-full" label="demo video coming soon" />
        ) : playing ? (
          <video src={asset(DEMO_VIDEO.src)} controls autoPlay playsInline className="h-full w-full bg-ink object-contain" />
        ) : (
          <button type="button" onClick={() => setPlaying(true)} className="how-play">
            {DEMO_VIDEO.poster ? (
              <img src={asset(DEMO_VIDEO.poster)} alt="" className="h-full w-full object-cover" />
            ) : (
              <span className="block h-full w-full bg-ink" />
            )}
            <span className="sticker sticker-red how-play-label">
              <svg viewBox="0 0 24 24" className="h-6 w-6" fill="currentColor" aria-hidden>
                <path d="M7 4.5v15l13-7.5Z" />
              </svg>
              watch the demo
            </span>
          </button>
        )}
      </div>
      <div className="how-postcard-stamp stamp" aria-hidden>
        <div className="flex h-full w-full items-center justify-center bg-[#d6eaf2]">
          <RobotDoodle className="w-[82%] -scale-x-100" />
        </div>
      </div>
      <Postmark top="TMU · ENG" middle="NOV 28" bottom="DELIVERED" className="how-postcard-postmark" />
    </figure>
  );
}

/** What happens on the robot once it has a destination: the four things Nav2 and the lidar do. */
function DrivesItself() {
  return (
    <div className="how-auto">
      <header className="how-auto-head">
        <h3>then it drives itself</h3>
        <span className="how-auto-stamp">fully autonomous</span>
      </header>
      <ol className="how-auto-steps">
        {AUTONOMY.map((s, i) => (
          <li key={s.title} className="how-auto-step" style={{ rotate: `${[-1, 0.8, -0.6, 1.1][i % 4]}deg` }}>
            <div className="how-auto-step-top">
              <span className="how-auto-num">{i + 1}</span>
              <NodeIcon name={s.icon} />
            </div>
            <h4>{s.title}</h4>
            <p>{s.does}</p>
            <p className="how-auto-tech">{s.tech}</p>
          </li>
        ))}
      </ol>
      <p className="how-auto-facts">
        <span>360° lidar</span>
        <span>10 sweeps a second</span>
        <span>sees 12 m</span>
        <span>no remote control</span>
      </p>
    </div>
  );
}

/** A screw holding the crate lid on, its slot turned however it was left. */
function Screw({ className, turn }: { className: string; turn: number }) {
  return (
    <svg viewBox="0 0 24 24" className={`how-screw ${className}`} aria-hidden>
      <circle cx="12" cy="12.8" r="10" fill="#4a3016" opacity=".28" />
      <circle cx="12" cy="12" r="10" fill={`url(#${className}-metal)`} stroke="#5b5f68" strokeWidth="1.2" />
      <g transform={`rotate(${turn} 12 12)`} stroke="#4b4f57" strokeWidth="2.2" strokeLinecap="round">
        <path d="M6.5 12h11M12 6.5v11" />
      </g>
      <defs>
        <radialGradient id={`${className}-metal`} cx=".38" cy=".32" r=".75">
          <stop offset="0" stopColor="#f2f3f5" />
          <stop offset=".55" stopColor="#c3c8cf" />
          <stop offset="1" stopColor="#8d939c" />
        </radialGradient>
      </defs>
    </svg>
  );
}

/** A line of crate stencilling between two dashed rules: the lid's edge, top and bottom. */
function CrateBand({ children, bottom = false }: { children: ReactNode; bottom?: boolean }) {
  return (
    <div className={`how-crate-band ${bottom ? 'how-crate-band-bottom' : ''}`} aria-hidden>
      <span className="how-crate-rule" />
      <span className="how-crate-mark">{children}</span>
      <span className="how-crate-rule" />
    </div>
  );
}

/* the usual packaging symbols, drawn in the stencil's single line */
const symbol = { viewBox: '0 0 24 24', className: 'how-crate-icon', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
function ThisWayUp() {
  return (
    <svg {...symbol}>
      <path d="M8 19V5M4.5 8.5 8 5l3.5 3.5M16 19V5M12.5 8.5 16 5l3.5 3.5M3 21.5h18" />
    </svg>
  );
}
function Fragile() {
  return (
    <svg {...symbol}>
      <path d="M7 2.5h10l-.8 6.5a4.2 4.2 0 0 1-8.4 0Z M12 13.2v6.3 M8 21.5h8 M11 3l1.4 2.6-1.6 1.8 1.2 2" />
    </svg>
  );
}
function KeepDry() {
  return (
    <svg {...symbol}>
      <path d="M2.5 12a9.5 9.5 0 0 1 19 0Z M12 12v6.5a2 2 0 0 1-4 0 M5 2.5l-.8 2 M12 1.5v2 M19 2.5l.8 2" />
    </svg>
  );
}

/**
 * The real robot with numbered pins and two closer photos, next to its packing slip.
 * Hovering a pin or a line lights up the other.
 */
function WhatsInside() {
  const [active, setActive] = useState<number | null>(null);
  const pinned = PARTS.map((p, i) => ({ ...p, i })).filter((p) => p.pin);
  const number = (i: number) => pinned.findIndex((p) => p.i === i) + 1;
  return (
    <div className="how-inside">
      <div className="how-photos">
        <figure className="how-photo">
          <Tape className="how-photo-tape-l" />
          <Tape className="how-photo-tape-r" />
          <div className="relative">
            <img src={asset('how/robot.jpg')} alt="Posty from above: a wooden deck, two wheels, wiring under green tape, and a cardboard tray of cans" className="block w-full" />
            {pinned.map((p) => (
              <button
                key={p.name}
                type="button"
                className={`how-pin ${active === p.i ? 'how-pin-on' : ''}`}
                style={{ left: `${p.pin!.x}%`, top: `${p.pin!.y}%` }}
                onMouseEnter={() => setActive(p.i)}
                onMouseLeave={() => setActive(null)}
                onFocus={() => setActive(p.i)}
                onBlur={() => setActive(null)}
                aria-label={p.name}
              >
                {number(p.i)}
              </button>
            ))}
          </div>
        </figure>
        <div className="how-snaps">
          {INSIDE_SNAPS.map((s, i) => (
            <figure key={s.src} className="how-snap" style={{ rotate: i % 2 ? '1.8deg' : '-1.2deg' }}>
              <Tape className="how-snap-tape" />
              <img src={asset(s.src)} alt={s.alt} loading="lazy" />
              <figcaption>{s.caption}</figcaption>
            </figure>
          ))}
        </div>
      </div>

      <div className="how-slip">
        <div className="how-slip-head">
          <h3>Packing slip</h3>
        </div>
        <ul>
          {PARTS.map((p, i) => (
            <li
              key={p.name}
              className={active === i ? 'how-slip-on' : undefined}
              onMouseEnter={() => p.pin && setActive(i)}
              onMouseLeave={() => setActive(null)}
            >
              {/* parts not in the photo leave the number column empty, so every name lines up */}
              <span className="how-slip-num-col">{p.pin && <span className="how-slip-num">{number(i)}</span>}</span>
              <span className="how-slip-line">
                <span className="how-slip-name">{p.name}</span>
                <span className="how-slip-does">{p.does}</span>
              </span>
            </li>
          ))}
        </ul>
        <svg viewBox="0 0 220 34" className="how-slip-barcode" aria-hidden>
          {Array.from({ length: 46 }, (_, i) => (
            <rect key={i} x={i * 4.8} y="0" width={[1, 2.4, 1, 3, 1.6, 1, 2][(i * 7) % 7]} height="34" fill="var(--color-ink)" />
          ))}
        </svg>
      </div>
    </div>
  );
}

/**
 * Photos on a string, oldest on the left. Scroll it sideways, drag it with the mouse, or use
 * the arrows; there's no scrollbar, and the ends fade out so it reads as carrying on.
 */
function BuildLine() {
  const strip = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; left: number; moved: boolean } | null>(null);
  const [ends, setEnds] = useState({ start: true, end: false });
  const update = () => {
    const el = strip.current;
    if (el) setEnds({ start: el.scrollLeft < 8, end: el.scrollLeft + el.clientWidth > el.scrollWidth - 8 });
  };
  useEffect(() => {
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  const nudge = (dir: number) => strip.current?.scrollBy({ left: dir * strip.current.clientWidth * 0.54, behavior: 'smooth' });
  return (
    <div className="relative">
      <div
        ref={strip}
        className={`how-line ${ends.start ? '' : 'how-line-fade-l'} ${ends.end ? '' : 'how-line-fade-r'}`}
        tabIndex={0}
        aria-label="Build photos, oldest first"
        onScroll={update}
        onPointerDown={(e) => {
          if (e.pointerType !== 'mouse' || e.button !== 0) return;
          drag.current = { x: e.clientX, left: e.currentTarget.scrollLeft, moved: false };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const dx = e.clientX - d.x;
          if (!d.moved && Math.abs(dx) < 4) return;
          if (!d.moved) {
            d.moved = true;
            e.currentTarget.setPointerCapture(e.pointerId);
            e.currentTarget.classList.add('how-line-dragging');
          }
          e.currentTarget.scrollLeft = d.left - dx;
        }}
        onPointerUp={(e) => {
          drag.current = null;
          e.currentTarget.classList.remove('how-line-dragging');
        }}
        onPointerCancel={(e) => {
          drag.current = null;
          e.currentTarget.classList.remove('how-line-dragging');
        }}
      >
        <ol className="how-line-track">
          {BUILD.map((m, i) => (
            <li key={m.title} className={`how-polaroid ${m.tall ? 'how-polaroid-tall' : ''}`} style={{ rotate: `${[-2, 1.5, -1, 2, -1.5, 1, -2.2, 1.6, -0.8][i % 9]}deg` }}>
              <Tape className="how-polaroid-tape" />
              <Media src={m.src} poster={m.poster} alt={m.title} className="how-polaroid-media" />
              <div className="how-polaroid-caption">
                <span className="how-polaroid-title">{m.title}</span>
                {m.when && <span className="how-polaroid-when">{m.when}</span>}
              </div>
            </li>
          ))}
        </ol>
      </div>
      {/* the strip's bottom padding leaves room for the photos' shadows */}
      <div className="-mt-2 flex justify-center gap-5">
        <button type="button" className="sticker sticker-flat how-nudge relative" onClick={() => nudge(-1)} disabled={ends.start} aria-label="Earlier photos">
          ←
        </button>
        <button type="button" className="sticker sticker-flat how-nudge relative" onClick={() => nudge(1)} disabled={ends.end} aria-label="Later photos">
          →
        </button>
      </div>
    </div>
  );
}

export function HowItWorks() {
  return (
    <div className="how-page">
      <header className="how-top">
        <Link to="/" aria-label={`${BRAND.site} home`} className="sticker landing-logo relative inline-flex -rotate-2 items-center gap-2">
          <RobotDoodle className="h-9 w-10 -scale-x-100" />
          <span className="landing-wordmark">
            {BRAND.short}
            <span className="landing-logo-dot" aria-hidden>.</span>
          </span>
        </Link>
        <Link to="/demo" className="sticker sticker-red how-top-cta relative rotate-2">
          try the demo
        </Link>
      </header>

      {/* hero */}
      <section className="how-hero">
        <h1 className="how-h1" aria-label={`how ${BRAND.short} works`}>
          <span className="how-h1-small title-kicker" aria-hidden>how</span>
          <CutLetters text={`${BRAND.short} works`} />
        </h1>
        <p className="paper-tape how-tagline -rotate-1">Say where. Posty takes it there.</p>
        <DemoPostcard />
      </section>

      {/* architecture */}
      <section className="how-section">
        <SectionTitle text="voice to wheels">
          Every delivery starts as a sentence. Here is the trip it takes before Posty moves.
        </SectionTitle>
        <DeliveryRoute stops={ROUTE} />
        <DrivesItself />
        <aside className="how-safety">
          <svg viewBox="0 0 28 28" className="h-9 w-9 shrink-0 text-mail-red" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" aria-hidden>
            <path d="M14 3 25 7v7c0 6-4.6 10-11 11C7.6 24 3 20 3 14V7Z" />
            <path d="m9.5 14 3 3 6-6" />
          </svg>
          <p>
            Voice can send Posty and stop it, but only a person can switch the motors on. Any stop, fault or lost connection
            switches them off again.
          </p>
        </aside>
      </section>

      {/* materials */}
      <section className="how-kraft">
        <Screw className="how-screw-tl" turn={20} />
        <Screw className="how-screw-tr" turn={-35} />
        <Screw className="how-screw-bl" turn={70} />
        <Screw className="how-screw-br" turn={5} />
        <CrateBand>
          <ThisWayUp />
          this side up
          <ThisWayUp />
        </CrateBand>
        <div className="how-section">
          <SectionTitle text="what's inside">Mostly wood, a little computer, and a lot of tape.</SectionTitle>
          <WhatsInside />
        </div>
        <CrateBand bottom>
          <Fragile />
          handle with care
          <KeepDry />
        </CrateBand>
      </section>

      {/* build */}
      <section className="how-section how-section-wide">
        <SectionTitle text="how it came together">From the opening talk to first place, oldest first.</SectionTitle>
        <BuildLine />
      </section>

      {/* closing */}
      <section className="how-section how-end">
        <section className="how-team" aria-labelledby="how-team-title">
          <Tape className="how-polaroid-tape" />
          <h3 id="how-team-title" className="how-polaroid-title">built by</h3>
          <ul className="how-team-list">
            {TEAM.map((login) => (
              <li key={login}>
                <a href={`https://github.com/${login}`} target="_blank" rel="noreferrer">
                  <GitHubIcon className="h-4 w-4 shrink-0" />
                  {login}
                </a>
              </li>
            ))}
          </ul>
        </section>
        <div className="how-end-copy">
          <h2 className="how-h2" aria-label="your turn">
            <CutLetters text="your turn." />
          </h2>
          <p className="how-lede">Send Posty around a pretend building, no robot needed.</p>
          <div className="mt-8 flex flex-wrap items-center gap-6">
            <Link to="/demo" className="sticker sticker-red how-end-btn relative -rotate-1">
              try the demo
            </Link>
            <a href={LINKS.github} target="_blank" rel="noreferrer" className="sticker how-end-btn relative inline-flex items-center gap-2.5 rotate-1">
              <GitHubIcon className="h-5 w-5" />
              read the code
              <span className="landing-github-arrow" aria-hidden>↗</span>
            </a>
          </div>
        </div>
      </section>
    </div>
  );
}
