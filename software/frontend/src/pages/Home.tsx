import { Link } from 'react-router-dom';
import { BRAND } from '../brand';
import { PaperCityScene } from '../components/city/PaperCity';
import { RobotDoodle } from '../components/doodles';

/** Paper colours the letters are cut from, in turn. */
const LETTER_COLORS = ['#d64534', '#2f5aa8', '#f2c14e', '#3f7d4e'];

/** Each letter cut from a different colour of paper, set down a little crooked. */
function PaperLetters({ text, className = '' }: { text: string; className?: string }) {
  let n = 0;
  return (
    <span className={`paper-letters ${className}`} aria-label={text}>
      {[...text].map((ch, i) => {
        if (ch === ' ') return <span key={i}>&nbsp;</span>;
        const k = n++;
        return (
          <span
            key={i}
            aria-hidden
            style={{ color: LETTER_COLORS[k % LETTER_COLORS.length], rotate: `${k % 2 ? 3 : -3}deg`, translate: `0 ${k % 3 === 1 ? -0.04 : 0}em` }}
          >
            {ch}
          </span>
        );
      })}
    </span>
  );
}

/** The posty bot logo as a paper sticker. */
function PaperLogo() {
  return (
    <span className="paper-btn inline-flex -rotate-2 items-center gap-1.5 px-3 py-1.5">
      <RobotDoodle className="h-8 w-9 -scale-x-100" />
      <span className="text-2xl leading-none text-ink">{BRAND.short}</span>
      <span className="mt-0.5 -rotate-6 rounded-md bg-mail-red px-1.5 text-xs font-bold uppercase tracking-wider text-card">bot</span>
    </span>
  );
}

/**
 * The living paper city, with the logo, log in, the headline and the order button
 * laid over it in papercraft lettering. The old home page is at /classic.
 */
export function Home() {
  // fade in with CSS (no timers, so it works even while the city is busy loading)
  const show = 'paper-in';

  return (
    <div className="relative h-dvh overflow-hidden bg-[#5b5854]">
      <PaperCityScene className="absolute inset-0" />

      <header className={`pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center justify-between px-4 py-3 sm:px-6 ${show}`}>
        <Link to="/" aria-label={`${BRAND.site} home`} className="pointer-events-auto">
          <PaperLogo />
        </Link>
        <Link to="/login" className="paper-btn pointer-events-auto rotate-1 px-4 py-1.5 text-lg">
          log in
        </Link>
      </header>

      <div className={`pointer-events-none absolute inset-x-0 top-[11%] z-10 flex flex-col items-center px-4 text-center ${show}`}>
        <h1 className="text-5xl leading-tight sm:text-7xl">
          <PaperLetters text={`meet ${BRAND.name.toLowerCase()}.`} />
        </h1>
        <p className="paper-letters mt-1 text-lg text-ink sm:text-2xl">{BRAND.tagline}</p>
        <Link
          to="/demo"
          className="paper-btn paper-btn-red pointer-events-auto mt-7 -rotate-2 px-10 py-3 text-3xl sm:text-4xl"
        >
          order
        </Link>
      </div>
    </div>
  );
}
