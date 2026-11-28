import { useId, type ReactNode } from 'react';
import { RobotDoodle, Rough } from '../doodles';

/** Wraps an SVG doodle in the pen-wobble filter. */
function Doodle({ children, viewBox = '0 0 160 110', className = 'h-full w-full' }: { children: ReactNode; viewBox?: string; className?: string }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg viewBox={viewBox} className={className} aria-hidden>
      <defs>
        <Rough id={id} scale={1.8} />
      </defs>
      <g
        filter={`url(#${id})`}
        stroke="var(--color-ink)"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      >
        {children}
      </g>
    </svg>
  );
}

/** A tiny floor plan used by the first two steps. */
function MiniPlan() {
  return (
    <>
      <rect x="12" y="10" width="136" height="90" rx="3" fill="var(--color-card)" />
      <path d="M12 52 H62 M80 52 H148 M95 10 V36" />
      <path d="M40 74 h22 v12 h-22 Z" fill="var(--color-paper-2)" strokeWidth="2" />
    </>
  );
}

const Pin = ({ x, y }: { x: number; y: number }) => (
  <g transform={`translate(${x} ${y})`}>
    <path d="M0 0 C-9 -12 -9 -22 0 -22 C9 -22 9 -12 0 0 Z" fill="var(--color-mail-red)" />
    <circle cx="0" cy="-15" r="3" fill="var(--color-card)" />
  </g>
);

export function StepPick() {
  return (
    <Doodle>
      <MiniPlan />
      <Pin x={124} y={38} />
      {/* cursor */}
      <path d="M100 64 L100 88 L106 82 L111 93 L115 91 L110 80 L118 80 Z" fill="var(--color-card)" />
      <path d="M112 50 q4 -4 8 -2 M118 58 q5 -1 7 2" stroke="var(--color-mail-red)" strokeWidth="2" />
    </Doodle>
  );
}

export function StepPlan() {
  return (
    <Doodle>
      <MiniPlan />
      <Pin x={124} y={38} />
      <circle cx="26" cy="36" r="6" fill="var(--color-ink)" />
      <path
        d="M32 36 C50 36 60 40 70 52 C78 64 96 66 104 52 C110 42 116 34 122 34"
        stroke="var(--color-mail-blue)"
        strokeDasharray="5 6"
        strokeWidth="3"
      />
    </Doodle>
  );
}

export function StepDrive() {
  return (
    <div className="relative h-full w-full">
      <Doodle>
        <path d="M6 96 C50 94 110 98 154 95" strokeDasharray="7 8" stroke="var(--color-ink-soft)" />
        {/* box in the way */}
        <path d="M104 66 L132 65 L133 95 L103 95 Z" fill="#e8913a" />
        <path d="M104 66 L118 58 L144 58 L132 65 M133 95 L144 86 L144 58" fill="#d07b2a" />
        {/* swerve arrow */}
        <path d="M70 46 C92 22 128 24 146 40" stroke="var(--color-mail-red)" strokeWidth="2.6" strokeDasharray="5 5" />
        <path d="M138 32 L147 41 L135 44" stroke="var(--color-mail-red)" strokeWidth="2.6" />
      </Doodle>
      <RobotDoodle rolling className="absolute bottom-[10%] left-[4%] w-[44%]" />
    </div>
  );
}

export function StepDelivered() {
  return (
    <Doodle>
      <path d="M38 40 L114 36 L118 96 L34 98 Z" fill="var(--color-kraft)" />
      <path d="M76 38 L77 97" stroke="var(--color-card)" strokeWidth="9" />
      <path d="M50 52 L66 52 M50 60 L62 60" strokeWidth="2" />
      {/* big check */}
      <path d="M58 74 C66 80 72 88 76 94 C88 70 110 44 138 18" stroke="var(--color-stamp-green)" strokeWidth="7" />
      {/* sparkles */}
      <path d="M130 70 l0 10 M125 75 l10 0 M24 24 l0 8 M20 28 l8 0" stroke="var(--color-mail-red)" />
    </Doodle>
  );
}

/* ---------- zone header illustrations ---------- */

export function BrowserArt() {
  return (
    <Doodle viewBox="0 0 160 90">
      <rect x="10" y="8" width="140" height="76" rx="6" fill="var(--color-card)" />
      <path d="M10 22 H150" />
      <circle cx="20" cy="15" r="2.5" fill="var(--color-mail-red)" stroke="none" />
      <circle cx="29" cy="15" r="2.5" fill="#e0a43a" stroke="none" />
      <circle cx="38" cy="15" r="2.5" fill="var(--color-stamp-green)" stroke="none" />
      {/* map + sidebar */}
      <rect x="18" y="30" width="80" height="46" rx="2" fill="var(--color-paper-2)" strokeWidth="2" />
      <path d="M24 58 C40 58 50 40 66 44 S84 40 90 36" stroke="var(--color-mail-red)" strokeWidth="2.4" />
      <rect x="106" y="30" width="36" height="20" rx="2" fill="var(--color-ink)" strokeWidth="2" />
      <path d="M106 58 H142 M106 66 H134 M106 74 H138" strokeWidth="2" />
    </Doodle>
  );
}

export function BrainArt() {
  return (
    <Doodle viewBox="0 0 160 90">
      {/* a little board with ROS-ish nodes wired together */}
      <rect x="22" y="10" width="116" height="72" rx="5" fill="#d9ead3" />
      {[
        [48, 30],
        [80, 24],
        [112, 34],
        [60, 60],
        [100, 62],
      ].map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r="8" fill={i === 1 ? 'var(--color-mail-blue)' : 'var(--color-card)'} />
      ))}
      <path d="M56 29 L72 25 M88 26 L104 32 M52 37 L58 52 M68 61 L92 62 M108 41 L102 54 M84 31 L96 55" strokeWidth="2" />
      <path d="M14 30 H22 M14 46 H22 M14 62 H22 M138 30 H146 M138 46 H146 M138 62 H146" strokeWidth="2.4" />
    </Doodle>
  );
}

export function HardwareArt() {
  return (
    <div className="relative mx-auto h-full w-full">
      <Doodle viewBox="0 0 160 90">
        {/* "parts" scattered around: screws, a wire */}
        <path d="M14 80 C30 60 40 86 58 70" stroke="var(--color-mail-red)" strokeWidth="2.4" />
        <path d="M120 78 l10 -4 M124 72 l3 8" strokeWidth="2" />
        <circle cx="140" cy="20" r="5" strokeWidth="2" />
        <path d="M137 20 h6" strokeWidth="2" />
        <circle cx="22" cy="18" r="4" strokeWidth="2" />
        <text x="100" y="22" fontFamily="var(--font-hand)" fontSize="15" fill="var(--color-ink-soft)" stroke="none">
          ?
        </text>
      </Doodle>
      <RobotDoodle parcel={false} flagUp={false} className="absolute left-1/2 top-1/2 w-[46%] -translate-x-1/2 -translate-y-1/2" />
    </div>
  );
}
