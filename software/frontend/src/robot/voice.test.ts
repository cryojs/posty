import { describe, expect, it } from 'vitest';
import { engBuilding } from '../data/engLg';
import { SimRobotClient } from './SimRobotClient';
import { findPlace, heardText, parseVoice, runVoiceTool, understand } from './voice';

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
