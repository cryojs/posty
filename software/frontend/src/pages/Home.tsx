import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import { BRAND } from '../brand';
import { PaperCityScene } from '../components/city/PaperCity';
import { RobotDoodle } from '../components/doodles';
import { PaperLoader } from '../components/PaperLoader';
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

/** Airmail card colours, letter by letter. */
const CARD = ['#d64534', '#2f5aa8', '#f2b632', '#3f7d4e', '#d64534', '#2f5aa8', '#f2b632'];

/** Letters cut from coloured card, each set down by hand (a hair crooked, a hair high or low). */
function CutLetters({ text }: { text: string }) {
  let n = 0;
  return (
    <span className="paper-title" aria-label={text}>
      {[...text].map((ch, i) => {
        if (ch === ' ') return <span key={i}>&nbsp;</span>;
        const k = n++;
        return (
          <span
            key={i}
            aria-hidden
            style={{
              color: CARD[k % CARD.length],
              rotate: `${[-5, 3, -2, 4, -3, 2, -4][k % 7]}deg`,
              translate: `0 ${[0.02, -0.03, 0.01, -0.02, 0.03, -0.01, 0][k % 7]}em`,
            }}
          >
            {ch}
          </span>
        );
      })}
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
  const [cityReady, setCityReady] = useState(false);
  const team = useAuth().status === 'in';
  // fade in with CSS (no timers, so it works even while the city is busy loading); fade out on Order
  const show = ordering ? 'pointer-events-none opacity-0 transition-opacity duration-500' : 'paper-in';

  return (
    <div className="relative h-dvh overflow-hidden bg-[#e9c4bd]">
      {!cityGone && <PaperCityScene className="absolute inset-0" leaving={ordering} onReady={() => setCityReady(true)} />}
      <PaperLoader ready={cityReady} />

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
        <h1 className="text-6xl sm:text-8xl">
          <CutLetters text={`meet ${BRAND.name.toLowerCase()}.`} />
        </h1>
        <p className="paper-tape mt-4 -rotate-1 px-5 py-1.5 text-lg sm:text-2xl">{BRAND.tagline}</p>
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
