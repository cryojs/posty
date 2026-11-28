import { describe, expect, it } from 'vitest';
import { engBuilding } from '../data/engLg';
import { SimRobotClient } from './SimRobotClient';
import { buildContext, resolveTarget } from './context';
import { findPlace, heardText, isDeictic, parsePresence, parseVoice, runVoiceTool, understand } from './voice';

const places = engBuilding.floors.flatMap((f) => f.destinations);

function makeSim() {
  const sim = new SimRobotClient(engBuilding, { tickMs: 0, robotRadius: 0.2 });
  sim.connect();
  return sim;
}

describe('/web/voice messages', () => {
  it('reads what software/voice publishes', () => {
    const c = parseVoice(JSON.stringify({ tool: 'deliver_to', said: 'room bee', ok: true, reply: 'On my way to Room B.', place: 'Room B', stamp: 1 }))!;
    expect(c).toMatchObject({ tool: 'deliver_to', said: 'room bee', ok: true, place: 'Room B' });
    expect(heardText(c)).toBe('take this to Room B');
  });

  it('keeps refusals and ignores junk', () => {
    expect(parseVoice(JSON.stringify({ tool: 'deliver_to', said: 'room b', ok: false, reply: "Posty's motors are off." }))?.ok).toBe(false);
    expect(parseVoice('not json')).toBeNull();
    expect(parseVoice('{"hello": 1}')).toBeNull();
  });

  it('says each tool in words', () => {
    expect(heardText({ tool: 'stop_posty' })).toMatch(/stop/);
    expect(heardText({ tool: 'where_is_posty' })).toMatch(/where's/);
    expect(heardText({ tool: 'deliver_to', said: 'room b' })).toBe('take this to room b');
  });
});

describe('understanding the demo box', () => {
  it('finds places the way people say them', () => {
    for (const [said, name] of [
      ['room B', 'Room B'],
      ['Room bee.', 'Room B'],
      ['take this to the atrium please', 'Atrium'],
      ['hall c', 'Lecture hall C'],
      ['Posty, deliver this to lecture hall D', 'Lecture hall D'],
    ]) {
      expect(findPlace(said, places)?.name, said).toBe(name);
    }
    expect(findPlace('the moon', places)).toBeNull();
  });

  it('picks the tool VoiceOS would', () => {
    expect(understand('Posty, stop!').tool).toBe('stop_posty');
    expect(understand("where's posty?").tool).toBe('where_is_posty');
    expect(understand('where can it go?').tool).toBe('list_destinations');
    expect(understand('come back home').tool).toBe('send_posty_home');
    expect(understand('take this to room B')).toEqual({ tool: 'deliver_to', said: 'take this to room B' });
  });
});

describe('voice tools against the simulator', () => {
  it('delivers, reports and stops', async () => {
    const sim = makeSim();
    const go = await runVoiceTool(sim, 'deliver_to', 'room bee');
    expect(go.ok).toBe(true);
    expect(go.place).toBe('Room B');
    expect(go.reply).toMatch(/On my way to Room B/);
    expect(sim.getSnapshot().status).toBe('navigating');

    const where = await runVoiceTool(sim, 'where_is_posty');
    expect(where.reply).toMatch(/driving to Room B/);

    const stop = await runVoiceTool(sim, 'stop_posty');
    expect(stop.ok).toBe(true);
    expect(sim.getSnapshot().status).not.toBe('navigating');
  });

  it('says which places exist when it does not know one', async () => {
    const c = await runVoiceTool(makeSim(), 'deliver_to', 'the moon');
    expect(c.ok).toBe(false);
    expect(c.reply).toMatch(/Room B/);
  });

  it('lists destinations and goes home', async () => {
    const sim = makeSim();
    expect((await runVoiceTool(sim, 'list_destinations')).reply).toMatch(/Atrium/);
    await runVoiceTool(sim, 'deliver_to', 'room a');
    const home = await runVoiceTool(sim, 'send_posty_home');
    expect(home.ok).toBe(true);
    expect(sim.getSnapshot().goal?.label).toBe('home');
  });
});

describe('pointing at the map', () => {
  const roomB = places.find((p) => p.name === 'Room B')!;
  const pointer = (x: number, y: number, place?: string, ago = 0) => ({ at: { x, y }, place, movedAt: Date.now() - ago });

  it('knows when people mean "the place I am pointing at"', () => {
    for (const said of ['there', 'over there', 'this room', "where I'm pointing", 'it there', 'Posty, go there']) {
      expect(isDeictic(said), said).toBe(true);
    }
    for (const said of ['room B', 'the atrium', 'home', '']) expect(isDeictic(said), said).toBe(false);
    expect(understand('Posty, go there')).toEqual({ tool: 'send_posty_there' });
    expect(understand('take this over there').tool).toBe('send_posty_there');
    expect(understand('send it').tool).toBe('send_posty_there');
    expect(understand('send it').said).toBe('picked');
    expect(understand('go ahead posty').said).toBe('picked');
    expect(understand('what am I pointing at?').tool).toBe('what_am_i_pointing_at');
    expect(understand('which room is this').tool).toBe('what_am_i_pointing_at');
    expect(understand('is it there yet?').tool).toBe('where_is_posty');
    expect(understand('take this to room B').tool).toBe('deliver_to');
  });

  it('a sentence with no place but "here"/"that"/"cursor" means the pointer', async () => {
    for (const said of ['come here', 'move there', 'drive to this point', 'go to the room I am hovering', 'posty come over here please']) {
      expect(understand(said, places).tool, said).toBe('send_posty_there');
    }
    expect(understand('take this to room B', places).tool).toBe('deliver_to');
    expect(understand('is it there yet?', places).tool).toBe('where_is_posty');
    const c = await runVoiceTool(makeSim(), 'deliver_to', 'move over there now', { pointer: pointer(roomB.position.x, roomB.position.y), pendingGoal: null });
    expect(c.place).toBe('Room B');
  });

  it('"go there" drives to the room under the mouse', async () => {
    const sim = makeSim();
    const c = await runVoiceTool(sim, 'send_posty_there', undefined, { pointer: pointer(roomB.position.x + 0.4, roomB.position.y), pendingGoal: null });
    expect(c.ok).toBe(true);
    expect(c.place).toBe('Room B');
    expect(c.pointed).toBe('pointer');
    expect(c.via).toBe('control-room');
    expect(sim.getSnapshot().goal?.label).toBe('Room B');
    expect(heardText(c)).toMatch(/go there \(Room B\)/);
  });

  it('"take this there" goes through deliver_to too', async () => {
    const c = await runVoiceTool(makeSim(), 'deliver_to', 'there', { pointer: pointer(roomB.position.x, roomB.position.y, 'Room B'), pendingGoal: null });
    expect(c.tool).toBe('send_posty_there');
    expect(c.place).toBe('Room B');
  });

  it('"send it" sends the picked trip, and an old pointer does not count', async () => {
    const sim = makeSim();
    const pendingGoal = { position: roomB.position, label: 'Room B' };
    const c = await runVoiceTool(sim, 'send_posty_there', undefined, { pointer: pointer(0, 0, undefined, 10 * 60_000), pendingGoal });
    expect(c.pointed).toBe('picked');
    expect(c.place).toBe('Room B');
  });

  it('asks you to point when there is nothing to go on', async () => {
    const c = await runVoiceTool(makeSim(), 'send_posty_there');
    expect(c.ok).toBe(false);
    expect(c.reply).toMatch(/Point at a spot/);
  });

  it('says what you are pointing at', async () => {
    const c = await runVoiceTool(makeSim(), 'what_am_i_pointing_at', undefined, {
      pointer: pointer(roomB.position.x, roomB.position.y),
      pendingGoal: { position: roomB.position, label: 'Room B' },
    });
    expect(c.reply).toMatch(/pointing at Room B/);
    expect(c.reply).toMatch(/send it/);
  });
});

describe('/web/voiceos and /web/context', () => {
  it('reads the VoiceOS heartbeat', () => {
    expect(parsePresence(JSON.stringify({ online: true, tools: ['deliver_to', 7] }), 5)).toEqual({ online: true, tools: ['deliver_to'], seenAt: 5 });
    expect(parsePresence('nope')).toBeNull();
    expect(parsePresence('{}')).toBeNull();
  });

  it('builds what software/voice/context.py reads', () => {
    const now = 1_000_000;
    const ctx = buildContext(
      { pointer: { at: { x: 19.234, y: 21 }, place: 'Room B', movedAt: now - 1500 }, pendingGoal: { position: { x: 3, y: 4 }, label: 'Atrium' }, panel: 'deliver', demo: false, floor: 0 },
      now,
    );
    expect(ctx).toEqual({
      page: 'control',
      panel: 'deliver',
      floor: 0,
      sent_s: 1000,
      cursor: { x: 19.23, y: 21, place: 'Room B', idle_s: 1.5 },
      picked: { x: 3, y: 4, label: 'Atrium' },
    });
  });

  it('marks VoiceOS commands and keeps "go there" details', () => {
    const c = parseVoice(JSON.stringify({ tool: 'send_posty_there', ok: true, reply: 'On my way to Room B.', place: 'Room B', pointed: 'pointer', via: 'voiceos' }))!;
    expect(c.via).toBe('voiceos');
    expect(c.pointed).toBe('pointer');
    expect(parseVoice(JSON.stringify({ tool: 'stop_posty', reply: 'Stopped.' }))!.via).toBe('voiceos');
  });

  it('far from any room, "there" is a spot near the closest one', () => {
    const t = resolveTarget({ pointer: { at: { x: -50, y: -50 }, movedAt: Date.now() }, pendingGoal: null }, places)!;
    expect(t.name).toMatch(/^the spot you pointed at near /);
    expect(t.goal.position).toEqual({ x: -50, y: -50 });
  });
});
