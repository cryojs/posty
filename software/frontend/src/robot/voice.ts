import { BRAND } from '../brand';
import type { RobotClient } from './RobotClient';
import type { Destination } from './types';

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

/** The five VoiceOS tools in software/voice/posty_voice.py. */
export type VoiceTool = 'deliver_to' | 'where_is_posty' | 'stop_posty' | 'send_posty_home' | 'list_destinations';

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
  };
}

/** What the person asked, in words, e.g. "take this to Room B". */
export function heardText(c: Pick<VoiceCommand, 'tool' | 'said' | 'place'>): string {
  const name = BRAND.short;
  switch (c.tool) {
    case 'deliver_to':
      return `take this to ${c.place ?? c.said ?? 'somewhere'}`;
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
export function understand(text: string): { tool: VoiceTool; said?: string } {
  const t = text.toLowerCase();
  if (/\b(stop|cancel|halt|freeze)\b/.test(t)) return { tool: 'stop_posty' };
  if (/\b(where can|which (rooms|places)|list|options)\b/.test(t)) return { tool: 'list_destinations' };
  if (/\b(where|status|doing|there yet)\b/.test(t)) return { tool: 'where_is_posty' };
  if (/\b(come back|return|go home|home|base|dock)\b/.test(t)) return { tool: 'send_posty_home' };
  return { tool: 'deliver_to', said: text };
}

/** Run one voice tool against any RobotClient, the way software/voice/posty.py does on the robot. */
export async function runVoiceTool(client: RobotClient, tool: VoiceTool, said?: string): Promise<VoiceCommand> {
  const base = { id: nextId++, time: Date.now(), tool, said };
  const reply = (text: string, ok = true, place?: string): VoiceCommand => ({ ...base, reply: text, ok, place });
  const name = BRAND.short[0].toUpperCase() + BRAND.short.slice(1);
  const places = client.getBuilding().floors.flatMap((f) => f.destinations);
  const s = client.getSnapshot();
  const motorsOff = s.motors !== null && !s.motors.armed;
  const offText = `${name}'s motors are off. Someone has to turn them on in the control room first, then ask again.`;

  switch (tool) {
    case 'deliver_to': {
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
