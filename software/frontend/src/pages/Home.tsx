import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { logOut, useAuth } from '../auth';
import { BRAND, LINKS } from '../brand';
import { PaperCityScene } from '../components/city/PaperCity';
import { RobotDoodle } from '../components/doodles';
import { PaperLoader } from '../components/PaperLoader';
import { LandingGlobe } from '../components/locate/LandingGlobe';
import { GitHubIcon } from '../components/SiteChrome';

/** The posty logo as a die-cut sticker. */
function PaperLogo() {
  return (
    <span className="sticker landing-logo relative inline-flex -rotate-2 items-center gap-2">
      <RobotDoodle className="h-10 w-11 -scale-x-100" />
      <span className="landing-wordmark">{BRAND.short}<span className="landing-logo-dot" aria-hidden>.</span></span>
    </span>
  );
}

/** Airmail red and blue, letter by letter, like the control room. */
const CARD = ['#d64534', '#2f5aa8'];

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
    <div className="landing-page relative h-dvh overflow-hidden bg-[#d6eaf2]">
      {!cityGone && <PaperCityScene className="absolute inset-0" leaving={ordering} onReady={() => setCityReady(true)} />}
      <div className="landing-wash" aria-hidden />
      <PaperLoader ready={cityReady} />

      <LandingGlobe
        ordering={ordering}
        onCovered={() => setCityGone(true)}
        onLanded={(inStart) => navigate('/demo', { state: { order: { inStart } } })}
      />

      <header className={`pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center justify-between landing-header ${show}`}>
        <Link to="/" aria-label={`${BRAND.site} home`} className="pointer-events-auto">
          <PaperLogo />
        </Link>
        <div className="pointer-events-auto flex items-center gap-3 sm:gap-5">
          {team ? (
            <button type="button" onClick={logOut} className="sticker sticker-blue landing-login relative rotate-2">log out</button>
          ) : (
            <Link to="/login" state={{ from: '/control?map=lidar' }} className="sticker sticker-blue landing-login relative rotate-2">log in</Link>
          )}
        </div>
      </header>

      <div className={`landing-hero pointer-events-none absolute inset-x-0 z-10 flex flex-col items-center px-4 text-center ${show}`}>
        <h1 className="landing-title" aria-label={`meet ${BRAND.name.toLowerCase()}`} >
          <span className="landing-meet" aria-hidden><CutLetters text="meet" /></span>
          <span className="landing-posty" aria-hidden><CutLetters text={`${BRAND.name.toLowerCase()}.`} /></span>
        </h1>
        <p className="paper-tape landing-tagline -rotate-1">{BRAND.tagline}</p>
        <button
          type="button"
          onClick={() => setOrdering(true)}
          className="sticker sticker-red landing-order pointer-events-auto relative -rotate-2"
        >
          <svg viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden>
            <path d="m3 8 11-5 11 5v13l-11 5-11-5V8Z" /><path d="m3 8 11 5 11-5M14 13v13M8.5 5.5l11 5v6l-5.5 2.5" />
          </svg>
          order
        </button>
      </div>

      <footer className={`pointer-events-none absolute inset-x-0 bottom-0 z-10 flex justify-center px-4 pb-6 ${show}`}>
        <a href={LINKS.github} target="_blank" rel="noreferrer" className="sticker landing-github pointer-events-auto relative inline-flex min-h-11 items-center gap-2.5 px-5 py-2">
          <GitHubIcon className="h-5 w-5" />
          <span>GitHub</span>
          <span className="landing-github-arrow" aria-hidden>↗</span>
        </a>
      </footer>
    </div>
  );
}
