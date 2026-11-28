import { type ReactNode, useState } from 'react';
import { Link } from 'react-router-dom';
import { BRAND } from '../brand';
import { SiteFooter, SiteHeader } from '../components/SiteChrome';
import { HomeScene } from '../components/home/HomeScene';

const ICON = 'h-7 w-7 sm:h-9 sm:w-9';

const NAV: Array<{ to: string; label: string; sub: string; icon: ReactNode; tilt: number }> = [
  {
    to: '/demo',
    label: 'control room',
    sub: 'try the demo',
    tilt: -2,
    icon: (
      <svg viewBox="0 0 32 32" className={ICON} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M4 8 L12 5 L20 8 L28 5 L28 24 L20 27 L12 24 L4 27 Z" />
        <path d="M12 5 V24 M20 8 V27" />
        <path d="M24 12 l0 .1" strokeWidth="5" className="text-mail-red" stroke="var(--color-mail-red)" />
      </svg>
    ),
  },
  {
    to: '/how',
    label: 'how it works',
    sub: 'architecture',
    tilt: 1,
    icon: (
      <svg viewBox="0 0 32 32" className={ICON} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <rect x="11" y="3" width="10" height="7" rx="1.5" />
        <rect x="3" y="22" width="10" height="7" rx="1.5" />
        <rect x="19" y="22" width="10" height="7" rx="1.5" />
        <path d="M16 10 V16 M8 22 V16 H24 V22" />
      </svg>
    ),
  },
  {
    to: '/build',
    label: 'the build',
    sub: 'photos',
    tilt: -1,
    icon: (
      <svg viewBox="0 0 32 32" className={ICON} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M4 10 Q4 8 6 8 H10 L12 5 H20 L22 8 H26 Q28 8 28 10 V25 Q28 27 26 27 H6 Q4 27 4 25 Z" />
        <circle cx="16" cy="17" r="5" />
      </svg>
    ),
  },
];

export function Home() {
  const [ready, setReady] = useState(false);
  const show = `transition-all duration-700 ${ready ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-3'}`;

  return (
    <div className="relative h-dvh overflow-hidden">
      <div className="absolute inset-0">
        <HomeScene onIntroDone={() => setReady(true)} />
      </div>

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
        className={`pointer-events-none absolute inset-x-0 bottom-16 flex justify-center gap-3 px-4 sm:bottom-20 sm:gap-6 ${show}`}
        style={{ transitionDelay: ready ? '150ms' : '0ms' }}
      >
        {NAV.map((n) => (
          <Link
            key={n.to}
            to={n.to}
            style={{ rotate: `${n.tilt}deg` }}
            className="stamp pointer-events-auto block w-[30%] max-w-[13rem] drop-shadow-[2px_4px_0_rgba(31,42,68,.3)] transition-transform hover:-translate-y-1.5 hover:rotate-0 focus-visible:-translate-y-1.5"
          >
            <span className="flex h-full flex-col items-center gap-1 border-2 border-ink/70 bg-card px-2 py-3 text-center sm:py-4">
              <span className={n.to === '/demo' ? 'text-mail-red' : 'text-ink'}>{n.icon}</span>
              <span className="text-sm font-bold leading-tight sm:text-lg">{n.label}</span>
              <span className="hidden font-hand text-lg leading-none text-ink-soft sm:block">{n.sub}</span>
            </span>
          </Link>
        ))}
      </nav>

      <div className={`pointer-events-none absolute inset-x-0 bottom-0 z-10 ${show}`} style={{ transitionDelay: ready ? '300ms' : '0ms' }}>
        <SiteFooter />
      </div>
    </div>
  );
}
