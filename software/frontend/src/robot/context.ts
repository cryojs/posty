import type { Destination, Goal, Point2D } from './types';

/**
 * What the person is looking at in the control room, so "Posty, go there" means something.
 *
 * VoiceOS hears words but can't see the screen. While the control room is open it
 * publishes this on /web/context (std_msgs/String, JSON) about once a second, and
 * straight away when the mouse moves to a new spot; software/voice/context.py reads
 * it for "go there", "what am I pointing at" and the VoiceOS transcript hook.
 * Coordinates are floor-plan meters, like everything else in the UI.
 *
 *   {"page": "control", "panel": "deliver", "floor": 0, "sent_s": 1764300000.0,
 *    "cursor": {"x": 19.2, "y": 21.0, "place": "Room B", "idle_s": 1.4},
 *    "picked": {"x": 19.0, "y": 21.1, "label": "Room B"}}
 *
 * `idle_s` is how long the mouse has been still, so the robot never has to trust
 * the browser's clock.
 */
export interface ScreenContext {
  page: 'control' | 'demo';
  panel: string;
  floor?: number;
  sent_s: number;
  cursor?: { x: number; y: number; place?: string; idle_s: number };
  picked?: { x: number; y: number; label?: string };
}

/** The mouse on the map: where, the room under it (if any), and when it last moved (Date.now()). */
export interface Pointer {
  at: Point2D;
  place?: string;
  movedAt: number;
}

/** a spot this close to a named place counts as that place (context.py SNAP_M) */
export const SNAP_M = 2.5;
/** the mouse is "pointing" for this long after it last moved (context.py POINTING_S) */
export const POINTING_MS = 45_000;

const round = (v: number) => Math.round(v * 100) / 100;

export function buildContext(
  s: { pointer: Pointer | null; pendingGoal: Goal | null; panel: string; demo: boolean; floor?: number },
  now = Date.now(),
): ScreenContext {
  const ctx: ScreenContext = { page: s.demo ? 'demo' : 'control', panel: s.panel, floor: s.floor, sent_s: now / 1000 };
  if (s.pointer) {
    ctx.cursor = { x: round(s.pointer.at.x), y: round(s.pointer.at.y), idle_s: round(Math.max(0, now - s.pointer.movedAt) / 1000) };
    if (s.pointer.place) ctx.cursor.place = s.pointer.place;
  }
  if (s.pendingGoal) ctx.picked = { x: round(s.pendingGoal.position.x), y: round(s.pendingGoal.position.y), label: s.pendingGoal.label };
  return ctx;
}

/** The named place nearest a point, and how far it is. */
export function nearestPlace(p: Point2D, places: Destination[]): { place: Destination; off: number } | null {
  let best: { place: Destination; off: number } | null = null;
  for (const d of places) {
    const off = Math.hypot(d.position.x - p.x, d.position.y - p.y);
    if (!best || off < best.off) best = { place: d, off };
  }
  return best;
}

export interface Target {
  goal: Goal;
  /** how it was chosen: the mouse, or the trip picked by clicking */
  how: 'pointer' | 'picked';
  /** said back to people: "Room B", "the spot you pointed at near Room B" */
  name: string;
}

/**
 * Where "there" is, like context.py's ScreenContext.target: the mouse if it moved
 * recently, else the picked trip (or the other way round for "send it").
 */
export function resolveTarget(
  s: { pointer: Pointer | null; pendingGoal: Goal | null },
  places: Destination[],
  prefer: 'pointer' | 'picked' = 'pointer',
  now = Date.now(),
): Target | null {
  const fromPointer = (): Target | null => {
    const p = s.pointer;
    if (!p || now - p.movedAt > POINTING_MS) return null;
    const named = p.place ? places.find((d) => d.name === p.place) : undefined;
    const near = named ? { place: named, off: 0 } : nearestPlace(p.at, places);
    if (near && near.off <= SNAP_M) {
      return { how: 'pointer', name: near.place.name, goal: { position: near.place.position, floor: near.place.floor, label: near.place.name } };
    }
    const name = `the spot you pointed at${near ? ` near ${near.place.name}` : ''}`;
    return { how: 'pointer', name, goal: { position: p.at, label: name } };
  };
  const fromPicked = (): Target | null => {
    const g = s.pendingGoal;
    if (!g) return null;
    const near = nearestPlace(g.position, places);
    const name = g.label ?? (near && near.off <= SNAP_M ? near.place.name : `the spot you picked${near ? ` near ${near.place.name}` : ''}`);
    return { how: 'picked', name, goal: { ...g, label: g.label ?? name } };
  };
  return prefer === 'picked' ? (fromPicked() ?? fromPointer()) : (fromPointer() ?? fromPicked());
}

/** "the mouse is on Room B" for people, from the same data. */
export function describePointer(s: { pointer: Pointer | null; pendingGoal: Goal | null }, places: Destination[], now = Date.now()): string {
  const parts: string[] = [];
  const t = resolveTarget({ pointer: s.pointer, pendingGoal: null }, places, 'pointer', now);
  parts.push(t ? `You're pointing at ${t.name}.` : "You're not pointing at the map.");
  const picked = resolveTarget({ pointer: null, pendingGoal: s.pendingGoal }, places, 'picked', now);
  if (picked) parts.push(`A trip to ${picked.name} is picked; say "send it" to go.`);
  return parts.join(' ');
}
