import { useId, type CSSProperties, type ReactNode } from 'react';

/* Small hand-drawn SVG pieces. A light turbulence filter gives every line a
   slight pen wobble so nothing looks vector-perfect. */

export function Rough({ id, scale = 1.6 }: { id: string; scale?: number }) {
  return (
    <filter id={id} x="-10%" y="-10%" width="120%" height="120%">
      <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="3" />
      <feDisplacementMap in="SourceGraphic" scale={scale} />
    </filter>
  );
}

/** Side view of Posty Bot: a boxy little bot with a parcel and a mailbox flag. */
export function RobotDoodle({
  className,
  rolling = false,
  flagUp = true,
  parcel = true,
  style,
}: {
  className?: string;
  rolling?: boolean;
  flagUp?: boolean;
  parcel?: boolean;
  style?: CSSProperties;
}) {
  const f = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 140 120" className={className} style={style} aria-hidden>
      <defs>
        <Rough id={f} />
      </defs>
      <g
        filter={`url(#${f})`}
        stroke="var(--color-ink)"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      >
        <g className={rolling ? 'bob' : undefined}>
          {/* parcel */}
          {parcel && (
            <g>
              <path d="M44 22 L92 20 L94 50 L42 51 Z" fill="var(--color-kraft)" />
              <path d="M67 21 L68 51" stroke="var(--color-card)" strokeWidth="5" />
              <path d="M67 21 L68 51" strokeWidth="1.5" strokeDasharray="3 4" />
              <path d="M60 15 Q67 22 68 21 Q72 14 78 16" strokeWidth="2.5" />
            </g>
          )}
          {/* body */}
          <path d="M28 50 Q27 46 32 46 L108 45 Q113 45 113 50 L114 88 Q114 92 109 92 L33 93 Q28 93 28 88 Z" fill="var(--color-card)" />
          {/* airmail band */}
          <path d="M29 62 L113 61 L113 70 L29 71 Z" fill="var(--color-mail-red)" strokeWidth="2" />
          <path d="M44 62 L40 71 M60 62 L56 71 M76 61 L72 70 M92 61 L88 70 M106 61 L102 70" stroke="var(--color-card)" strokeWidth="3.5" />
          {/* face: sensor window + eyes */}
          <path d="M96 75 Q96 73 99 73 L108 73 Q110 73 110 75 L110 84 Q110 86 108 86 L99 86 Q96 86 96 84 Z" fill="var(--color-ink)" />
          <circle cx="101" cy="79" r="1.5" fill="var(--color-card)" stroke="none" />
          <circle cx="106" cy="79" r="1.5" fill="var(--color-card)" stroke="none" />
          {/* mailbox flag */}
          <path d={flagUp ? 'M32 46 L32 20' : 'M32 46 L32 38'} strokeWidth="2.5" />
          <path
            d={flagUp ? 'M32 20 L48 22 L47 31 L32 30' : 'M32 38 L46 46'}
            fill="var(--color-mail-red)"
            strokeWidth="2.5"
          />
        </g>
        {/* wheels */}
        {[44, 98].map((cx) => (
          <g key={cx}>
            <circle cx={cx} cy="98" r="12" fill="var(--color-ink)" />
            <g className={rolling ? 'wheel' : undefined}>
              <circle cx={cx} cy="98" r="5" fill="var(--color-paper)" strokeWidth="2" />
              <path d={`M${cx - 4} ${98} L${cx + 4} ${98}`} strokeWidth="2" />
            </g>
          </g>
        ))}
      </g>
    </svg>
  );
}

/** Loopy hand-drawn arrow, pointing right/down by default. Rotate with CSS. */
export function Arrow({ className, style }: { className?: string; style?: CSSProperties }) {
  const f = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 120 70" className={className} style={style} aria-hidden>
      <defs>
        <Rough id={f} scale={2} />
      </defs>
      <g filter={`url(#${f})`} stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" fill="none">
        <path d="M6 12 C30 6 52 10 58 26 C63 40 46 46 42 36 C38 24 62 22 78 34 C90 43 100 52 108 58" />
        <path d="M95 59 L109 59 L104 45" />
      </g>
    </svg>
  );
}

export function Squiggle({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 200 14" preserveAspectRatio="none" className={className} aria-hidden>
      <path
        d="M2 9 C20 2 30 13 48 7 S78 2 96 8 S128 13 146 6 S180 4 198 8"
        stroke="currentColor"
        strokeWidth="3"
        fill="none"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Round post-office cancellation mark with wavy lines. */
export function Postmark({
  top = 'POSTY BOT',
  bottom = 'OUT FOR DELIVERY',
  middle,
  className,
  style,
}: {
  top?: string;
  bottom?: string;
  middle?: ReactNode;
  className?: string;
  style?: CSSProperties;
}) {
  const id = useId().replace(/:/g, '');
  const date = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' }).toUpperCase();
  return (
    <svg viewBox="0 0 220 120" className={className} style={style} aria-hidden>
      <defs>
        <Rough id={`r${id}`} scale={2.4} />
        <path id={`t${id}`} d="M22 60 A38 38 0 0 1 98 60" />
        <path id={`b${id}`} d="M18 60 A42 42 0 0 0 102 60" />
      </defs>
      <g filter={`url(#r${id})`} stroke="currentColor" fill="none" strokeWidth="2.5">
        <circle cx="60" cy="60" r="50" />
        <circle cx="60" cy="60" r="30" strokeWidth="1.5" />
        {[34, 50, 66, 82].map((y) => (
          <path key={y} d={`M116 ${y} q12 -8 24 0 t24 0 t24 0 t24 0`} />
        ))}
        <text fontFamily="var(--font-mono)" fontSize="10" fontWeight="700" fill="currentColor" stroke="none" letterSpacing="1.5">
          <textPath href={`#t${id}`} startOffset="50%" textAnchor="middle">
            {top}
          </textPath>
        </text>
        <text fontFamily="var(--font-mono)" fontSize="8.5" fontWeight="700" fill="currentColor" stroke="none" letterSpacing="1">
          <textPath href={`#b${id}`} startOffset="50%" textAnchor="middle" dominantBaseline="hanging">
            {bottom}
          </textPath>
        </text>
        <text x="60" y="64" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="11" fontWeight="700" fill="currentColor" stroke="none">
          {middle ?? date}
        </text>
      </g>
    </svg>
  );
}

/** A postage stamp frame with arbitrary content. */
export function Stamp({
  children,
  className,
  value = '1¢',
  style,
}: {
  children: ReactNode;
  className?: string;
  value?: string;
  style?: CSSProperties;
}) {
  return (
    <div className={`stamp drop-shadow-[1px_2px_0_rgba(31,42,68,0.35)] ${className ?? ''}`} style={style}>
      <div className="relative h-full w-full border border-ink/40 bg-paper-2 p-2">
        {children}
        <span className="absolute right-1.5 top-1 font-mono text-[10px] font-bold text-mail-red">{value}</span>
      </div>
    </div>
  );
}

/** Hand-drawn star / sparkle. */
export function Sparkle({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden>
      <path
        d="M20 3 C21 14 24 18 37 20 C24 22 21 26 20 37 C19 26 16 22 3 20 C16 18 19 14 20 3 Z"
        fill="currentColor"
        stroke="var(--color-ink)"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Wordmark: tiny robot + handwritten name. */
export function Logo({ className }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 ${className ?? ''}`}>
      <RobotDoodle className="h-8 w-9 -scale-x-100" />
      <span className="font-hand text-3xl font-bold leading-none text-ink">posty</span>
      <span className="mt-1 -rotate-6 rounded-sm bg-mail-red px-1 font-mono text-[10px] font-bold uppercase tracking-wider text-card">
        bot
      </span>
    </span>
  );
}
