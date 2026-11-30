import type { IconName } from '../components/how/icons';

/**
 * Content for /how ("how posty works").
 * Media lives in `public/how/`. To fill a placeholder, drop the file there and set its `src`.
 */

/** One stop on the route a spoken request travels, from your voice down to the wheels. */
export interface RouteStop {
  name: string;
  where: string;
  does: string;
  icon: IconName;
  /** what this stop says or passes on, shown in Posty's handwriting */
  says?: string;
}

export const ROUTE: RouteStop[] = [
  { name: 'You', where: 'anywhere near a mic', does: 'Say where the parcel goes, or point at a room on the map and say “go there”.', icon: 'mic', says: '“Posty, take this to room B.”' },
  { name: 'VoiceOS', where: 'on your computer', does: 'Hears you and picks the right Posty tool.', icon: 'plug', says: 'deliver_to("room B")' },
  { name: 'Control room', where: 'in your browser', does: 'Shows what Posty heard, where it is going and what its lidar sees.', icon: 'screen' },
  { name: 'rosbridge', where: 'over Wi-Fi', does: 'One websocket carries every message to the robot and back.', icon: 'bridge' },
  { name: 'Raspberry Pi', where: 'on the robot', does: 'ROS 2 finds Posty on the map with the lidar and plans a route around people.', icon: 'chip' },
  { name: 'ESP32', where: 'on the robot', does: 'Turns the route into wheel speeds, 25 times a second.', icon: 'gear' },
  { name: 'Two hub motors', where: 'under the deck', does: 'Roll Posty down the hall to room B.', icon: 'wheel', says: 'delivered!' },
];

/** A line on the packing slip. `pin` places a numbered marker on the robot photo (percent of width/height). */
export interface Part {
  qty: string;
  name: string;
  does: string;
  pin?: { x: number; y: number };
}

export const PARTS: Part[] = [
  { qty: '2', name: 'hoverboard hub motors', does: 'wheels with the motors built in', pin: { x: 86, y: 26 } },
  { qty: '2', name: 'metal axle clamps', does: 'our CAD design, bolts each axle to the deck', pin: { x: 37, y: 23 } },
  { qty: '1', name: 'LD19 lidar', does: 'spins a laser all the way round to see walls', pin: { x: 55, y: 28 } },
  { qty: '1', name: 'USB webcam', does: 'what you see in the control room', pin: { x: 59, y: 15 } },
  { qty: '1', name: 'cardboard tray', does: 'holds the delivery', pin: { x: 72, y: 66 } },
  { qty: '∞', name: 'green tape', does: 'holds everything else', pin: { x: 76, y: 38 } },
  { qty: '1', name: 'Raspberry Pi 4B', does: 'runs ROS 2: maps, plans, drives' },
  { qty: '1', name: 'ESP32', does: 'keeps both wheels at the right speed' },
  { qty: '2', name: 'ZS-X11H motor drivers', does: 'turn the ESP32’s signals into motor power' },
  { qty: '1', name: 'hoverboard battery', does: 'powers the motors' },
  { qty: '1', name: 'wooden deck', does: 'everything rides on it' },
];

/** Smaller photos under the pinned one in "what's inside". */
export const INSIDE_SNAPS: Array<{ src: string; caption: string; alt: string }> = [
  { src: 'how/one-board.jpg', caption: 'the wiring, under the tape', alt: 'Posty from above: the Raspberry Pi, ESP32 and motor drivers taped to the deck' },
  { src: 'how/first-load.jpg', caption: 'ready to roll', alt: 'Posty in a hallway carrying a tray of cans' },
];

/** The build, oldest first. Without `src` an entry shows as an empty photo slot. */
export interface Moment {
  title: string;
  /** time of day on Nov 28, 2026, when we know it */
  when?: string;
  /** image, or a short muted .mp4 that loops while on screen */
  src?: string;
  poster?: string;
  /** photo shape: landscape by default */
  tall?: boolean;
}

export const BUILD: Moment[] = [
  { title: 'it starts at a hackathon', src: 'how/the-start.jpg' },
  { title: 'found the ENG floor plan', src: 'how/floor-plan.jpg' },
  { title: 'first run down the hall', when: '11:05 am', src: 'how/first-run.mp4', poster: 'how/first-run.jpg' },
  { title: 'Posty’s first lidar map', when: '11:24 am', src: 'how/lidar-map.png' },
  { title: 'everything on one board', when: '3:32 pm', src: 'how/one-board.mp4', poster: 'how/one-board.jpg' },
  { title: 'carrying its first load', when: '3:43 pm', src: 'how/first-load.mp4', poster: 'how/first-load.jpg' },
  { title: 'delivered', when: '3:51 pm', src: 'how/delivered.mp4', poster: 'how/delivered.jpg', tall: true },
  { title: 'demo day: first place', src: 'how/demo-day.jpg' },
];

/**
 * The demo video on the hero postcard. Empty for now: drop the file in `public/how/` and set
 * e.g. { src: 'how/demo.mp4', poster: 'how/demo-poster.jpg' }. It plays with sound when clicked.
 */
export const DEMO_VIDEO: { src?: string; poster?: string } = {};

/** Everyone who built Posty, by GitHub account (contributors here and to the hardware repo), A to Z. */
export const TEAM: string[] = ['Andre5123', 'cryojs', 'harrywei535', 'kadiralpay08', 'keon-e', 'OlivierA-Y', 'otterbox901', 'ShAkEuP134'].sort((a, b) =>
  a.localeCompare(b, 'en', { sensitivity: 'base' }),
);
