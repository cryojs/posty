import { useEffect, useRef, useState } from 'react';
import { BRAND } from '../brand';
import { Postmark, RobotDoodle } from './doodles';

type Phase = 'start' | 'arrive' | 'pickup' | 'leave' | 'lift' | 'done';

const FULL: Array<[Phase, number]> = [
  ['arrive', 350],
  ['pickup', 1650],
  ['leave', 2150],
  ['lift', 2850],
  ['done', 3500],
];

const CAPTIONS: Record<Phase, string> = {
  start: `waking ${BRAND.name.toLowerCase()} up…`,
  arrive: `waking ${BRAND.name.toLowerCase()} up…`,
  pickup: 'ooh, a parcel!',
  leave: 'ok, off we go →',
  lift: 'ok, off we go →',
  done: '',
};

function prefersReducedMotion() {
  return typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Launch screen: a parcel gets postmarked, Posty Bot rolls in, grabs it and
 * drives off, then the paper lifts away to reveal the page.
 *
 * `ready` lets the caller hold the screen until something has loaded
 * (e.g. the robot connection); the sequence pauses before driving off.
 */
export function Launch({
  ready = true,
  waitingText,
  onDone,
}: {
  ready?: boolean;
  waitingText?: string;
  onDone?: () => void;
}) {
  const [phase, setPhase] = useState<Phase>('start');
  const [reachedPickup, setReachedPickup] = useState(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  const clear = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  };

  // first half: roll in and pick up
  useEffect(() => {
    if (prefersReducedMotion()) {
      setPhase('lift');
      return;
    }
    timers.current.push(setTimeout(() => setPhase('arrive'), FULL[0][1]));
    timers.current.push(
      setTimeout(() => {
        setPhase('pickup');
        setReachedPickup(true);
      }, FULL[1][1]),
    );
    return clear;
  }, []);

  // second half: only once the page says it's ready
  useEffect(() => {
    if (!reachedPickup || !ready) return;
    const base = FULL[1][1];
    for (const [p, t] of FULL.slice(2)) timers.current.push(setTimeout(() => setPhase(p), t - base));
  }, [reachedPickup, ready]);

  useEffect(() => {
    if (phase === 'lift' && prefersReducedMotion()) {
      const t = setTimeout(() => setPhase('done'), 250);
      return () => clearTimeout(t);
    }
    if (phase === 'done') onDoneRef.current?.();
  }, [phase]);

  const skip = () => {
    if (!ready) return;
    clear();
    setPhase('lift');
    timers.current.push(setTimeout(() => setPhase('done'), 650));
  };

  if (phase === 'done') return null;

  const robotX =
    phase === 'start' ? '-75vw' : phase === 'leave' || phase === 'lift' ? '85vw' : '0px';
  const robotTransition =
    phase === 'arrive'
      ? 'transform 1.2s cubic-bezier(.2,.75,.25,1)'
      : phase === 'leave' || phase === 'lift'
        ? 'transform .85s cubic-bezier(.55,0,.8,.4)'
        : 'none';
  const hasParcel = phase === 'pickup' || phase === 'leave' || phase === 'lift';
  const caption = !ready && reachedPickup && waitingText ? waitingText : CAPTIONS[phase];

  return (
    <div
      onClick={skip}
      role="status"
      aria-label={`Loading ${BRAND.site}`}
      className="paper-bg fixed inset-0 z-[100] flex cursor-pointer flex-col items-center justify-center overflow-hidden"
      style={{
        transform: phase === 'lift' ? 'translateY(-104%)' : undefined,
        transition: phase === 'lift' ? 'transform .65s cubic-bezier(.7,0,.3,1)' : undefined,
      }}
    >
      {/* torn bottom edge, visible as the sheet lifts */}
      <svg className="absolute -bottom-3 left-0 h-4 w-full text-paper" viewBox="0 0 100 4" preserveAspectRatio="none" aria-hidden>
        <path d="M0 0 L100 0 L100 1.5 L96 3 L91 1.2 L86 3.4 L80 1.6 L74 3 L69 1 L63 3.2 L57 1.4 L51 3 L45 1.2 L39 3.4 L33 1.5 L27 3 L21 1.3 L15 3.3 L9 1.4 L4 3 L0 1.6 Z" fill="currentColor" />
      </svg>

      <div className="relative h-[200px] w-[min(640px,92vw)]">
        {/* pencil ground line */}
        <svg className="absolute bottom-6 left-0 h-3 w-full text-ink-soft" viewBox="0 0 640 12" preserveAspectRatio="none" aria-hidden>
          <path
            d="M4 6 C120 3 200 9 320 5 S520 8 636 5"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            fill="none"
            strokeDasharray="8 9"
            pathLength={1000}
            style={{ strokeDashoffset: 1000, animation: 'draw .7s ease-out .05s forwards' }}
          />
        </svg>

        {/* parcel waiting to be picked up */}
        <div
          className="absolute bottom-[34px] left-[58%] w-[18%] min-w-[84px]"
          style={{
            transition: 'transform .35s cubic-bezier(.3,1.6,.6,1), opacity .25s .15s',
            transform: hasParcel ? 'translate(-120%, -55%) rotate(-12deg) scale(.7)' : 'none',
            opacity: hasParcel ? 0 : 1,
          }}
        >
          <svg viewBox="0 0 100 70" className="w-full" aria-hidden>
            <path d="M6 10 L94 6 L96 64 L4 66 Z" fill="var(--color-kraft)" stroke="var(--color-ink)" strokeWidth="3" strokeLinejoin="round" />
            <path d="M48 8 L50 65" stroke="var(--color-card)" strokeWidth="9" />
            <path d="M14 22 L36 21 M14 30 L30 30" stroke="var(--color-ink)" strokeWidth="2" strokeLinecap="round" />
          </svg>
          <Postmark
            className="absolute left-1/2 top-1/2 w-[120%] text-mail-red"
            style={{
              transform: 'translate(-50%, -50%) scale(2.6) rotate(-28deg)',
              opacity: 0,
              animation: 'stamp-slam .32s cubic-bezier(.3,1.4,.5,1) .5s forwards',
            }}
          />
        </div>

        {/* Posty Bot */}
        <div
          className="absolute bottom-[14px] left-[24%] w-[26%] min-w-[120px]"
          style={{ transform: `translateX(${robotX})`, transition: robotTransition }}
        >
          <RobotDoodle className="w-full" rolling={phase !== 'pickup'} parcel={hasParcel} flagUp={hasParcel} />
        </div>
      </div>

      <p key={caption} className="fade-up mt-2 h-10 font-hand text-3xl text-ink">
        {caption}
      </p>
      {ready && <p className="absolute bottom-6 font-hand text-lg text-ink-faint">(click anywhere to skip)</p>}
    </div>
  );
}
