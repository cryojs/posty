import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BRAND } from '../brand';
import { SiteHeader } from '../components/SiteChrome';
import { HomeScene } from '../components/home/HomeScene';
import { LandingGlobe } from '../components/locate/LandingGlobe';

const ICON = 'h-7 w-7 sm:h-9 sm:w-9';

/** A parcel with a little speed trail: order one. */
const ORDER_ICON = (
  <svg viewBox="0 0 32 32" className={ICON} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M12 9 L28 9 L28 25 L12 25 Z" />
    <path d="M20 9 V25 M12 15 H28" />
    <path d="M3 12 H8 M5 17 H9 M3 22 H8" />
  </svg>
);

/**
 * The paper downtown, Posty Bot dropping in. Order pulls the camera up and away to the
 * globe, finds you, finds the nearest Posty Bot and zooms all the way into the control room.
 */
export function Home() {
  const navigate = useNavigate();
  const [ready, setReady] = useState(false);
  const [ordering, setOrdering] = useState(false);
  const [townGone, setTownGone] = useState(false);
  const show = `transition-all duration-700 ${ready && !ordering ? 'opacity-100 translate-y-0' : 'pointer-events-none opacity-0 translate-y-3'}`;

  return (
    <div className="relative h-dvh overflow-hidden">
      {!townGone && (
        <div className="absolute inset-0">
          <HomeScene onIntroDone={() => setReady(true)} leaving={ordering} />
        </div>
      )}

      <LandingGlobe
        ordering={ordering}
        onCovered={() => setTownGone(true)}
        onLanded={(inStart) => navigate('/demo', { state: { order: { inStart } } })}
      />

      <div className={`pointer-events-none absolute inset-x-0 top-0 z-10 ${show}`}>
        <SiteHeader />
      </div>

      <div className={`pointer-events-none absolute inset-x-0 top-[13%] px-4 text-center ${show}`}>
        {/* soft paper glow so the headline stays readable over the town */}
        <div className="absolute left-1/2 top-1/2 -z-10 h-[220%] w-[min(760px,100%)] -translate-x-1/2 -translate-y-1/2 bg-[radial-gradient(ellipse_at_center,var(--color-paper)_35%,transparent_70%)]" />
        <h1 className="text-4xl font-extrabold tracking-tight [text-shadow:0_0_18px_var(--color-paper),0_0_6px_var(--color-paper),0_0_2px_var(--color-paper)] sm:text-6xl">meet {BRAND.name.toLowerCase()}.</h1>
        <p className="mt-2 text-lg font-medium text-ink-soft [text-shadow:0_0_12px_var(--color-paper),0_0_4px_var(--color-paper),0_0_2px_var(--color-paper)] sm:text-xl">{BRAND.tagline}</p>
      </div>

      <nav
        className={`pointer-events-none absolute inset-x-0 bottom-10 z-10 flex flex-col items-center gap-3 px-4 sm:bottom-14 ${show}`}
        style={{ transitionDelay: ready && !ordering ? '150ms' : '0ms' }}
      >
        <button
          onClick={() => setOrdering(true)}
          style={{ rotate: '-2deg' }}
          className="stamp pointer-events-auto block w-[60%] max-w-[15rem] drop-shadow-[2px_4px_0_rgba(31,42,68,.3)] transition-transform hover:-translate-y-1.5 hover:rotate-0 focus-visible:-translate-y-1.5"
        >
          <span className="flex h-full flex-col items-center gap-1 border-2 border-ink/70 bg-card px-2 py-3 text-center sm:py-4">
            <span className="text-mail-red">{ORDER_ICON}</span>
            <span className="text-sm font-bold leading-tight sm:text-lg">order</span>
            <span className="hidden font-hand text-lg leading-none text-ink-soft sm:block">find the nearest {BRAND.short}</span>
          </span>
        </button>
        <Link to="/demo" className="pointer-events-auto font-hand text-xl text-ink-soft underline decoration-wavy underline-offset-4 [text-shadow:0_0_8px_var(--color-paper)] hover:text-ink">
          or just look around the control room
        </Link>
      </nav>
    </div>
  );
}
