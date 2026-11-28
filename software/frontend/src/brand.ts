import type { NavStatus } from './robot/types';

/** One place to rename the robot / site and set outside links. */
export const BRAND = {
  name: 'Posty Bot',
  /** for tight spots: the logo, the camera caption */
  short: 'posty',
  site: 'Posty Bot',
  tagline: 'a tiny robot that delivers your stuff.',
};

export const LINKS = {
  github: 'https://github.com/otterbox901/tx26-delivery-bot',
  /** TODO: set once the Devpost page exists */
  devpost: 'https://devpost.com/',
};

/** Human, slightly silly words for robot states. */
export const STATUS_COPY: Record<NavStatus, { label: string; tone: 'ink' | 'blue' | 'green' | 'amber' | 'red' }> = {
  idle: { label: 'napping', tone: 'ink' },
  navigating: { label: 'out for delivery', tone: 'blue' },
  awaiting_elevator: { label: 'waiting for the elevator', tone: 'amber' },
  riding: { label: 'riding the elevator', tone: 'blue' },
  arrived: { label: 'delivered!', tone: 'green' },
  cancelled: { label: 'called off', tone: 'amber' },
  blocked: { label: "stuck, something's in the way", tone: 'red' },
  driving: { label: 'remote control', tone: 'blue' },
};
