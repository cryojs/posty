import type { SVGProps } from 'react';

/** Small line icons in the site's ink style: round caps, drawn on a 16×16 grid, colored by currentColor. */
function Icon({ children, ...p }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 16 16"
      width="1em"
      height="1em"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      {...p}
    >
      {children}
    </svg>
  );
}

/** GPS "find me": a ring with four ticks and a dot, like the locate button on a map app. */
export function LocateIcon(p: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...p}>
      <circle cx="8" cy="8" r="4.6" />
      <circle cx="8" cy="8" r="1.6" fill="currentColor" stroke="none" />
      <path d="M8 1v2.2M8 12.8V15M1 8h2.2M12.8 8H15" />
    </Icon>
  );
}

/** Four corner brackets: show the whole thing. */
export function FitIcon(p: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...p}>
      <path d="M2 5.5V2h3.5M10.5 2H14v3.5M14 10.5V14h-3.5M5.5 14H2v-3.5" />
    </Icon>
  );
}

/** Arrow out of a box corner: open bigger. */
export function ExpandIcon(p: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...p}>
      <path d="M9 2h5v5M14 2 8.5 7.5M7 3H3.5A1.5 1.5 0 0 0 2 4.5v8A1.5 1.5 0 0 0 3.5 14h8a1.5 1.5 0 0 0 1.5-1.5V9" />
    </Icon>
  );
}

/** Circular arrow: start over. */
export function RedoIcon(p: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...p}>
      <path d="M13.5 8A5.5 5.5 0 1 1 11.6 3.8" />
      <path d="M12.2 1.4v3.1H9.1" />
    </Icon>
  );
}

/* --- log icons: one per kind of event ------------------------------------ */

/** Plug: connected / system. */
export function PlugIcon(p: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...p}>
      <path d="M6 1.5v3M10 1.5v3M4 4.5h8v2.5a4 4 0 0 1-8 0zM8 11v3.5" />
    </Icon>
  );
}

/** Parcel with speed lines: off on a delivery. */
export function DepartIcon(p: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...p}>
      <path d="M6.5 4.5h7.5v8H6.5zM6.5 7.5H14M10.2 4.5v3" />
      <path d="M1.5 6.5h3M2.5 9.5h2.5M1.5 12h3" />
    </Icon>
  );
}

/** Check in a circle: delivered. */
export function ArriveIcon(p: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...p}>
      <circle cx="8" cy="8" r="6.3" />
      <path d="m5 8.3 2 2 4-4.3" />
    </Icon>
  );
}

/** Octagon with a bar: stopped by a human. */
export function StopIcon(p: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...p}>
      <path d="M5.4 1.7h5.2l3.7 3.7v5.2l-3.7 3.7H5.4l-3.7-3.7V5.4z" />
      <path d="M5.5 8h5" />
    </Icon>
  );
}

/** Path bending around a block: found a way around. */
export function RerouteIcon(p: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...p}>
      <rect x="6" y="6.3" width="3.4" height="3.4" rx="0.6" />
      <path d="M2 8h1.5c0-4 8-4 8 0H14M12 6l2 2-2 2" />
    </Icon>
  );
}

/** No-entry sign: stuck. */
export function BlockedIcon(p: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...p}>
      <circle cx="8" cy="8" r="6.3" />
      <path d="M3.6 12.4 12.4 3.6" />
    </Icon>
  );
}

/** Pin with a question mark: can't get there. */
export function UnreachableIcon(p: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...p}>
      <path d="M8 14.5s-4.8-4.4-4.8-8a4.8 4.8 0 0 1 9.6 0c0 3.6-4.8 8-4.8 8z" />
      <path d="M6.6 5.2a1.5 1.5 0 1 1 2 1.4c-.4.2-.6.5-.6.9" />
      <circle cx="8" cy="9.4" r="0.35" fill="currentColor" />
    </Icon>
  );
}

/** Cardboard box: something dropped in the way. */
export function BoxIcon(p: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...p}>
      <path d="M2 5 8 2l6 3v6.5l-6 3-6-3zM2 5l6 3 6-3M8 8v6.5" />
    </Icon>
  );
}

/** Broom: tidied up. */
export function BroomIcon(p: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...p}>
      <path d="M13.5 2.5 8.2 7.8M5.8 7l3.2 3.2-2.4 4.3c-1.8-.4-4.6-3.2-5-5z" />
      <path d="M4.2 11.6 2.8 13" />
    </Icon>
  );
}

/** Elevator doors with up/down arrows. */
export function ElevatorIcon(p: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...p}>
      <rect x="1.8" y="1.8" width="12.4" height="12.4" rx="1.5" />
      <path d="M8 1.8v12.4M4.9 7.2 3.6 5.6h2.6zM11.1 8.8l1.3 1.6H9.8z" />
    </Icon>
  );
}

/** Low battery. */
export function BatteryIcon(p: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...p}>
      <rect x="1.5" y="4.5" width="11.5" height="7" rx="1.3" />
      <path d="M14.5 6.8v2.4M3.8 6.8v2.4" />
    </Icon>
  );
}

/** Trash can: clear the log. */
export function ClearIcon(p: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...p}>
      <path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4" />
    </Icon>
  );
}

/** A microphone on a stand: someone said it out loud (VoiceOS). */
export function MicIcon(p: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...p}>
      <rect x="5.6" y="1.6" width="4.8" height="8" rx="2.4" />
      <path d="M3.2 7.6a4.8 4.8 0 0 0 9.6 0M8 12.4V14.6M5.6 14.6h4.8" />
    </Icon>
  );
}

/** A speaker with sound waves (`muted`: crossed out), for reading replies aloud. */
export function SpeakerIcon({ muted, ...p }: SVGProps<SVGSVGElement> & { muted?: boolean }) {
  return (
    <Icon {...p}>
      <path d="M2 6.2h2.6L8 3.4v9.2L4.6 9.8H2z" />
      {muted ? <path d="M10.6 6l3.4 4M14 6l-3.4 4" /> : <path d="M10.6 5.6a3.4 3.4 0 0 1 0 4.8M12.6 3.8a6 6 0 0 1 0 8.4" />}
    </Icon>
  );
}

/** An arrow going up and away: send. */
export function SendIcon(p: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...p}>
      <path d="M8 13V3.4M3.8 7.4L8 3.2l4.2 4.2" />
    </Icon>
  );
}

/** The stop button: a red stop-sign octagon with a raised hand. Full colour, 20×20. */
export function HaltIcon(p: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" width="1.25em" height="1.25em" aria-hidden {...p}>
      <path d="M6.6 1.5h6.8l5.1 5.1v6.8l-5.1 5.1H6.6l-5.1-5.1V6.6z" fill="var(--color-mail-red)" stroke="var(--color-ink)" strokeWidth="1.4" strokeLinejoin="round" />
      {/* a palm with four fingers up and a thumb out */}
      <path
        d="M7.2 11.4V7.1M9.1 10.6V5.9M11 10.6V6.2M12.8 11V7.4M7.2 11.4c0 2.2 1.3 3.4 3.1 3.4s2.9-1.3 2.9-3.2v-1.4l1-1.5"
        fill="none"
        stroke="#fffdf7"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** The go-home button: Posty's dock, a little house with a blue roof and a red door. Full colour, 20×20. */
export function DockIcon(p: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" width="1.25em" height="1.25em" aria-hidden {...p}>
      <path d="M3.6 9.2v8.3h12.8V9.2" fill="#fffdf7" stroke="var(--color-ink)" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M1.6 10 10 2.6l8.4 7.4z" fill="var(--color-mail-blue)" stroke="var(--color-ink)" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M8.2 17.5v-4.6h3.6v4.6" fill="var(--color-mail-red)" stroke="var(--color-ink)" strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M13.4 4.6V2.8h1.6v3.2" fill="#fffdf7" stroke="var(--color-ink)" strokeWidth="1.2" strokeLinejoin="round" />
    </svg>
  );
}
