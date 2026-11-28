import { useEffect, useState } from 'react';
import { BRAND } from '../brand';
import { RobotDoodle } from './doodles';

/** shown at least this long, so it never just flickers */
const MIN_MS = 900;
const FADE_MS = 650;

/**
 * The loading screen: Posty carrying a parcel across a sheet of evening-sky paper while
 * the paper city folds itself up behind. It lifts once `ready` (and the fonts) are in.
 */
export function PaperLoader({ ready, label = 'folding paris…' }: { ready: boolean; label?: string }) {
  const [shownAt] = useState(() => performance.now());
  const [fonts, setFonts] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [gone, setGone] = useState(false);

  useEffect(() => {
    let live = true;
    (document.fonts?.ready ?? Promise.resolve()).then(() => live && setFonts(true));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!ready || !fonts) return;
    const wait = Math.max(0, MIN_MS - (performance.now() - shownAt));
    const t1 = setTimeout(() => setLeaving(true), wait);
    const t2 = setTimeout(() => setGone(true), wait + FADE_MS);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [ready, fonts, shownAt]);

  if (gone) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={`Loading ${BRAND.short}`}
      className="paper-loader fixed inset-0 z-50 flex flex-col items-center justify-center gap-6"
      style={{ opacity: leaving ? 0 : 1, transition: `opacity ${FADE_MS}ms ease, transform ${FADE_MS}ms ease`, transform: leaving ? 'scale(1.03)' : undefined }}
    >
      <div className="paper-loader-card flex flex-col items-center gap-3 px-10 pb-6 pt-7">
        <div className="paper-loader-bot">
          <RobotDoodle className="h-20 w-24 -scale-x-100" />
        </div>
        <p className="paper-title mb-2 text-5xl">
          {[...BRAND.short].map((ch, i) => (
            <span key={i} style={{ color: ['#d64534', '#2f5aa8', '#f2b632', '#3f7d4e', '#d64534'][i % 5] }}>
              {ch}
            </span>
          ))}
        </p>
        <div className="paper-loader-track" aria-hidden>
          <span />
        </div>
        <p className="font-hand text-2xl text-ink-soft">{label}</p>
      </div>
    </div>
  );
}
