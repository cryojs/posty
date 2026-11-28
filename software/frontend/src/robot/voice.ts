import { BRAND } from '../brand';
import { describePointer, type Pointer, resolveTarget } from './context';
import type { RobotClient } from './RobotClient';
import type { Destination, Goal } from './types';

/**
 * Voice commands, the hackathon's VoiceOS integration as the control room sees it.
 *
 * On the real robot, software/voice/posty.py runs each VoiceOS tool and publishes
 * what happened on /web/voice (std_msgs/String, JSON):
 *   {"tool": "deliver_to", "said": "room b", "ok": true,
 *    "reply": "On my way to Room B, about 12 m away.", "place": "Room B", "stamp": 1764300000.1}
 * In /demo there is no VoiceOS, so `runVoiceTool` plays the same tools against the
 * simulator and produces the same events.
 */

/** The VoiceOS tools in software/voice/posty_voice.py. */
export type VoiceTool =
  | 'deliver_to'
  | 'send_posty_there'
  | 'what_am_i_pointing_at'
  | 'where_is_posty'
  | 'stop_posty'
  | 'send_posty_home'
  | 'list_destinations';

/** What's on the control-room screen, for "go there" (see context.ts). */
export interface ScreenState {
  pointer: Pointer | null;
  pendingGoal: Goal | null;
}

export interface VoiceCommand {
  id: number;
  /** ms, Date.now() clock */
  time: number;
  tool: VoiceTool | string;
  /** what the person named, e.g. "room bee" (deliver_to only) */
  said?: string;
  /** what the robot said back, or why it couldn't */
  reply: string;
  ok: boolean;
  /** the place it understood, e.g. "Room B" */
  place?: string;
  /** who heard it: VoiceOS, or the control room's own talk box / microphone */
  via?: 'voiceos' | 'control-room';
  /** for "go there": whether it went by the mouse or the trip picked on the map */
  pointed?: 'pointer' | 'picked';
}

/** A /web/voiceos heartbeat: software/voice is running inside VoiceOS. */
export interface VoiceOsPresence {
  online: boolean;
  tools: string[];
  /** when we last heard it (Date.now() clock) */
  seenAt: number;
}

/** VoiceOS counts as connected for this long after its last heartbeat (it sends every 3 s). */
export const VOICEOS_FRESH_MS = 10_000;

export function parsePresence(data: string, now = Date.now()): VoiceOsPresence | null {
  try {
    const v = JSON.parse(data);
    if (!v || typeof v !== 'object' || typeof v.online !== 'boolean') return null;
    return { online: v.online, tools: Array.isArray(v.tools) ? v.tools.filter((t: unknown) => typeof t === 'string') : [], seenAt: now };
  } catch {
    return null;
  }
}

let nextId = 1;

/** A /web/voice message -> a VoiceCommand, or null if it isn't one. */
export function parseVoice(data: string): VoiceCommand | null {
  let v: Record<string, unknown>;
  try {
    v = JSON.parse(data);
  } catch {
    return null;
  }
  if (!v || typeof v !== 'object' || typeof v.tool !== 'string') return null;
  const str = (x: unknown) => (typeof x === 'string' && x ? x : undefined);
  return {
    id: nextId++,
    time: Date.now(),
    tool: v.tool,
    said: str(v.said),
    reply: str(v.reply) ?? '',
    ok: v.ok !== false,
    place: str(v.place),
    via: v.via === 'control-room' ? 'control-room' : 'voiceos',
    pointed: v.pointed === 'pointer' || v.pointed === 'picked' ? v.pointed : undefined,
  };
}

/** What the person asked, in words, e.g. "take this to Room B". */
export function heardText(c: Pick<VoiceCommand, 'tool' | 'said' | 'place'> & { pointed?: VoiceCommand['pointed'] }): string {
  const name = BRAND.short;
  switch (c.tool) {
    case 'deliver_to':
      return `take this to ${c.place ?? c.said ?? 'somewhere'}`;
    case 'send_posty_there':
      return c.said === 'picked' || c.pointed === 'picked' ? `${name}, send it` : `${name}, go there${c.place ? ` (${c.place})` : ''}`;
    case 'what_am_i_pointing_at':
      return 'what am I pointing at?';
    case 'where_is_posty':
      return `where's ${name}?`;
    case 'stop_posty':
      return `${name}, stop!`;
    case 'send_posty_home':
      return `${name}, go home`;
    case 'list_destinations':
      return `where can ${name} go?`;
    default:
      return c.tool.replace(/_/g, ' ');
  }
}

// --- the /demo stand-in for software/voice -------------------------------

const LETTERS: Record<string, string> = { ay: 'a', bee: 'b', be: 'b', see: 'c', sea: 'c', dee: 'd', ee: 'e', eff: 'f', gee: 'g', aitch: 'h' };
const FILLER = new Set(['the', 'to', 'please', 'posty', 'take', 'this', 'it', 'send', 'deliver', 'go', 'bring', 'drive', 'parcel', 'package']);
const HOME_WORDS = new Set(['home', 'dock', 'base', 'lobby']);
// like context.py is_deictic(): what's left of "go over there" once the filler is gone
const DEICTIC_FILLER = new Set(['the', 'to', 'please', 'posty', 'over', 'right', 'go', 'take', 'send', 'deliver', 'drive', 'bring', 'head', 'just', 'now', 'ok', 'okay', 'can', 'you', 'up', 'on', 'map']);
const DEICTIC = new Set([
  'there', 'here', 'this', 'that', 'it', 'it there', 'this there', 'it here', 'this here',
  'this one', 'that one', 'this room', 'that room', 'this spot', 'that spot', 'this place', 'that place',
  'cursor', 'my cursor', 'pointer', 'my pointer', 'mouse', 'my mouse', 'selection', 'selected', 'spot',
  'where i m pointing', 'where im pointing', 'where i am pointing', 'where i m hovering', 'where i am hovering',
  'where i m looking', 'where my cursor is', 'where my mouse is', 'where the cursor is', 'where the mouse is',
  'spot i picked', 'spot i clicked', 'room i picked', 'room i clicked', 'place i picked',
  'what i m pointing at', 'what i picked', 'what i clicked',
]);

// any of these, in a sentence that names no place, means "where I'm pointing" ("come here", "move there")
const POINTER_WORDS = /\b(there|here|this|that|cursor|mouse|pointer|pointing|pointed|hovering|highlighted|selected|picked|clicked)\b/;

export function mentionsPointer(said: string): boolean {
  return POINTER_WORDS.test(said.toLowerCase());
}

/** The place named somewhere in a sentence ("move to room b now"), or null. No guessing. */
function namedIn(said: string, places: Destination[]): Destination | null {
  const text = ` ${normalize(said)} `;
  return [...places].sort((a, b) => b.name.length - a.name.length).find((d) => text.includes(` ${normalize(d.name)} `)) ?? null;
}

/** True for "there", "this room", "where I'm pointing"... (not "room B"). */
export function isDeictic(said: string): boolean {
  const words = said.toLowerCase().replace(/[^a-z ]+/g, ' ').split(/\s+/).filter((w) => w && !DEICTIC_FILLER.has(w));
  return DEICTIC.has(words.join(' '));
}

/** like places.py normalize(): "Take this to Room Bee!" -> "room b" */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !FILLER.has(w))
    .map((w) => LETTERS[w] ?? w)
    .join(' ');
}

/**
 * The destination someone named, or null: the exact name, then a name inside a longer
 * sentence ("take it to room b please"), then a short form of a name ("hall c" for "Lecture hall C").
 */
export function findPlace(said: string, places: Destination[]): Destination | null {
  const text = normalize(said);
  if (!text) return null;
  const key = (d: Destination) => normalize(d.name);
  return (
    places.find((d) => key(d) === text) ??
    // the longest name that appears in what was said ("room b" before "b")
    [...places].sort((a, b) => key(b).length - key(a).length).find((d) => ` ${text} `.includes(` ${key(d)} `)) ??
    places.find((d) => ` ${key(d)} `.includes(` ${text} `)) ??
    null
  );
}

/**
 * A typed sentence -> which tool VoiceOS would pick, for the demo's "say something" box.
 * A crude stand-in for VoiceOS's agent, good enough for the examples we show.
 */
export function understand(text: string, places: Destination[] = []): { tool: VoiceTool; said?: string } {
  const t = text.toLowerCase().replace(/[’']/g, "'");
  if (/\b(stop|cancel|halt|freeze)\b/.test(t)) return { tool: 'stop_posty' };
  if (/\bwhat('s| is| am i)\b.*\b(pointing|this|that|hovering|cursor|mouse)\b|\bwhich room is (this|that)\b/.test(t)) return { tool: 'what_am_i_pointing_at' };
  if (/^\s*(posty,? )?(send it|go ahead|go|do it|let's go|send)( posty)?[.!]*\s*$/.test(t)) return { tool: 'send_posty_there', said: 'picked' };
  if (isDeictic(t.replace(/\b(posty|take this|take it|deliver this|bring this|send it|send this)\b/g, ' ').replace(/\bto\b/g, ' '))) return { tool: 'send_posty_there' };
  if (/\b(where can|which (rooms|places)|list|options)\b/.test(t)) return { tool: 'list_destinations' };
  if (/\b(where|status|doing|there yet)\b/.test(t)) return { tool: 'where_is_posty' };
  if (/\b(come back|return|go home|home|base|dock)\b/.test(t)) return { tool: 'send_posty_home' };
  // "come here", "move there", "drive to this point": no place named, so it's the pointer
  // (needs the places to tell "take this to room B" from "come here")
  if (places.length && mentionsPointer(t) && !namedIn(t, places) && !findPlace(t, places)) return { tool: 'send_posty_there' };
  return { tool: 'deliver_to', said: text };
}

/** Run one voice tool against any RobotClient, the way software/voice/posty.py does on the robot. */
export async function runVoiceTool(
  client: RobotClient,
  tool: VoiceTool,
  said?: string,
  screen: ScreenState = { pointer: null, pendingGoal: null },
): Promise<VoiceCommand> {
  const base = { id: nextId++, time: Date.now(), tool, said, via: 'control-room' as const };
  const reply = (text: string, ok = true, place?: string, pointed?: VoiceCommand['pointed']): VoiceCommand => ({ ...base, reply: text, ok, place, pointed });
  const name = BRAND.short[0].toUpperCase() + BRAND.short.slice(1);
  const places = client.getBuilding().floors.flatMap((f) => f.destinations);
  const s = client.getSnapshot();
  const motorsOff = s.motors !== null && !s.motors.armed;
  const offText = `${name}'s motors are off. Someone has to turn them on in the control room first, then ask again.`;

  switch (tool) {
    case 'deliver_to': {
      if (isDeictic(said ?? '') || (mentionsPointer(said ?? '') && !namedIn(said ?? '', places))) return runVoiceTool(client, 'send_posty_there', said, screen);
      const words = normalize(said ?? '');
      if (HOME_WORDS.has(words)) return runVoiceTool(client, 'send_posty_home', said);
      const place = findPlace(said ?? '', places);
      if (!place) return reply(`I don't know a place called '${said}'. ${name} can go to: ${places.map((p) => p.name).join(', ')}.`, false);
      if (motorsOff) return reply(offText, false, place.name);
      const ok = await client.sendGoal({ position: place.position, floor: place.floor, label: place.name });
      if (!ok) return reply(`${name} can't get to ${place.name} right now.`, false, place.name);
      const m = client.getSnapshot().distanceRemaining;
      return reply(`On my way to ${place.name}, about ${m.toFixed(0)} m away.`, true, place.name);
    }
    case 'send_posty_there': {
      const target = resolveTarget(screen, places, said === 'picked' ? 'picked' : 'pointer');
      if (!target) return reply('Point at a spot on the map (or click a room), then ask again.', false);
      if (motorsOff) return reply(offText, false, target.name, target.how);
      const ok = await client.sendGoal(target.goal);
      if (!ok) return reply(`${name} can't get to ${target.name} right now.`, false, target.name, target.how);
      const m = client.getSnapshot().distanceRemaining;
      return reply(`On my way to ${target.name}, about ${m.toFixed(0)} m away.`, true, target.name, target.how);
    }
    case 'what_am_i_pointing_at':
      return reply(describePointer(screen, places));
    case 'send_posty_home': {
      if (motorsOff) return reply(offText, false, 'home');
      const ok = await client.returnHome();
      return ok ? reply('Heading home to the dock.', true, 'home') : reply(`${name} can't get home right now.`, false, 'home');
    }
    case 'stop_posty':
      client.cancel();
      client.disableMotors?.();
      return reply(client.disableMotors ? 'Stopped, and the motors are off. Turn them back on in the control room to drive again.' : 'Stopped.');
    case 'list_destinations':
      return reply(`${name} can go to: ${places.map((p) => p.name).join(', ')}.`);
    case 'where_is_posty': {
      const here = places.length
        ? places.reduce((a, b) => (Math.hypot(b.position.x - s.pose.x, b.position.y - s.pose.y) < Math.hypot(a.position.x - s.pose.x, a.position.y - s.pose.y) ? b : a))
        : null;
      const off = here ? Math.hypot(here.position.x - s.pose.x, here.position.y - s.pose.y) : 0;
      const where = !here ? 'somewhere' : off < 2 ? `at ${here.name}` : `near ${here.name} (${off.toFixed(0)} m away)`;
      const doing =
        s.status === 'navigating' && s.goal
          ? `driving to ${s.goal.label ?? 'a spot'}, ${s.distanceRemaining.toFixed(0)} m to go`
          : s.status === 'arrived' && s.goal
            ? `delivered to ${s.goal.label ?? 'the spot'}`
            : 'waiting';
      return reply(`${name} is ${where}, ${doing}.${motorsOff ? ' Its motors are off.' : ''}`);
    }
  }
}
