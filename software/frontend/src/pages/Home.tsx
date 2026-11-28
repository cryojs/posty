import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BRAND } from '../brand';
import { Logo } from '../components/doodles';
import { LandingGlobe } from '../components/locate/LandingGlobe';

/**
 * Out in space, with the paper globe peeking up from the bottom. It sits still until
 * Order, then turns to find you, flies to the closest station and dives into the
 * control room's floor plan.
 */
export function Home() {
  const navigate = useNavigate();
  const [ordering, setOrdering] = useState(false);
  const ui = `transition-opacity duration-500 ${ordering ? 'pointer-events-none opacity-0' : 'opacity-100'}`;

  return (
    <div className="relative h-dvh overflow-hidden">
      <LandingGlobe ordering={ordering} onLanded={(station) => navigate('/demo', { state: { order: { station: station.id } } })} />

      <header className={`absolute inset-x-0 top-0 z-10 flex items-center justify-between px-4 py-3 sm:px-6 ${ui}`}>
        <Link to="/" aria-label={`${BRAND.site} home`} className="rounded-[10px_14px_9px_13px] bg-card px-2 py-1">
          <Logo />
        </Link>
        <Link to="/login" className="btn-paper px-3 py-1 text-sm">
          log in
        </Link>
      </header>

      <div className={`absolute inset-x-0 top-[14%] z-10 flex flex-col items-center px-4 text-center ${ui}`}>
        <h1 className="text-4xl font-extrabold tracking-tight text-card sm:text-6xl">meet {BRAND.name.toLowerCase()}.</h1>
        <p className="mt-2 text-lg font-medium text-card/75 sm:text-xl">{BRAND.tagline}</p>
        <button onClick={() => setOrdering(true)} className="btn-stamp mt-8 px-8 py-3 text-xl sm:text-2xl">
          order
        </button>
        <Link to="/demo" className="mt-4 font-hand text-xl text-card/70 underline decoration-wavy underline-offset-4 hover:text-card">
          or just look around the control room
        </Link>
      </div>
    </div>
  );
}
