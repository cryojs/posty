import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import { BRAND } from '../brand';
import { PaperCityScene } from '../components/city/PaperCity';
import { RobotDoodle } from '../components/doodles';
import { LandingGlobe } from '../components/locate/LandingGlobe';

/** The posty logo as a paper sticker. */
function PaperLogo() {
  return (
    <span className="paper-btn inline-flex -rotate-2 items-center gap-1.5 px-3 py-1.5">
      <RobotDoodle className="h-8 w-9 -scale-x-100" />
      <span className="text-2xl leading-none text-ink">{BRAND.short}</span>
    </span>
  );
}

/** Letters cut from white card, each set down by hand (a hair crooked). */
function CutLetters({ text }: { text: string }) {
  return (
    <span className="paper-cut" aria-label={text}>
      {[...text].map((ch, i) =>
        ch === ' ' ? (
          <span key={i}>&nbsp;</span>
        ) : (
          <span key={i} aria-hidden style={{ rotate: `${[-1.2, 0.8, -0.4, 1.1, -0.9, 0.5][i % 6]}deg` }}>
            {ch}
          </span>
        ),
      )}
    </span>
  );
}

/**
 * The living paper city. Order pulls the camera up and away to the globe, finds you,
 * finds the nearest Posty and zooms all the way into the control room (LandingGlobe,
 * then PlanLanding in the control room). The old home page is at /classic.
 */
export function Home() {
  const navigate = useNavigate();
  const [ordering, setOrdering] = useState(false);
  const [cityGone, setCityGone] = useState(false);
  const team = useAuth().status === 'in';
  // fade in with CSS (no timers, so it works even while the city is busy loading); fade out on Order
  const show = ordering ? 'pointer-events-none opacity-0 transition-opacity duration-500' : 'paper-in';

  return (
    <div className="relative h-dvh overflow-hidden bg-[#5b5854]">
      {!cityGone && <PaperCityScene className="absolute inset-0" leaving={ordering} />}

      <LandingGlobe
        ordering={ordering}
        onCovered={() => setCityGone(true)}
        onLanded={(inStart) => navigate('/demo', { state: { order: { inStart } } })}
      />

      <header className={`pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center justify-between px-4 py-3 sm:px-6 ${show}`}>
        <Link to="/" aria-label={`${BRAND.site} home`} className="pointer-events-auto">
          <PaperLogo />
        </Link>
        {/* the team's way in to the real robot: log in, or straight there if already logged in */}
        <Link
          to={team ? '/control' : '/login'}
          state={team ? undefined : { from: '/control' }}
          className="paper-btn pointer-events-auto rotate-1 px-4 py-1.5 text-lg"
        >
          {team ? 'team control room' : 'log in'}
        </Link>
      </header>

      <div className={`pointer-events-none absolute inset-x-0 top-[11%] z-10 flex flex-col items-center px-4 text-center ${show}`}>
        <h1 className="text-5xl leading-tight sm:text-7xl">
          <CutLetters text={`meet ${BRAND.name.toLowerCase()}.`} />
        </h1>
        <p className="mt-2 text-lg font-semibold text-ink [text-shadow:0_1px_0_rgba(255,255,255,.7)] sm:text-xl">{BRAND.tagline}</p>
        <button
          type="button"
          onClick={() => setOrdering(true)}
          className="paper-btn paper-btn-red pointer-events-auto mt-7 -rotate-2 px-10 py-3 text-3xl sm:text-4xl"
        >
          order
        </button>
      </div>
    </div>
  );
}
