import { type FormEvent, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { BRAND } from '../../brand';
import { POINTING_MS, resolveTarget } from '../../robot/context';
import { useRobot } from '../../robot/store';
import { heardText, understand, VOICEOS_FRESH_MS, type VoiceCommand, type VoiceTool } from '../../robot/voice';
import { MicIcon } from '../icons';

/** how long the "heard" banner stays over the map */
const BANNER_MS = 7000;

const fmtTime = (t: number) => new Date(t).toLocaleTimeString([], { hour12: false });
const viaText = (c: VoiceCommand) => (c.via === 'control-room' ? 'in the control room' : 'via VoiceOS');

/** A clock that ticks, for things that go stale ("VoiceOS connected" for 10 s after its heartbeat). */
function useNow(everyMs: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return now;
}

/** "🎙 Posty heard: take this to Room B", over the map for a few seconds after each voice command. */
export function VoiceBanner() {
  const latest = useRobot((s) => s.voice[0]);
  const [shown, setShown] = useState<VoiceCommand | null>(null);

  useEffect(() => {
    if (!latest) return;
    setShown(latest);
    const t = setTimeout(() => setShown(null), BANNER_MS);
    return () => clearTimeout(t);
  }, [latest]);

  if (!shown) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-16 z-10 flex justify-center px-3" role="status" aria-live="polite">
      <div
        key={shown.id}
        className="voice-pop max-w-lg rotate-[-1deg] rounded-[10px_14px_9px_12px] border-2 border-ink bg-card px-4 py-2.5 shadow-[4px_4px_0_var(--color-ink)]"
      >
        <p className="flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-widest text-ink-soft">
          <span className="grid h-6 w-6 place-items-center rounded-full bg-marker text-ink">
            <MicIcon className="text-[14px]" />
          </span>
          {BRAND.short} heard · {viaText(shown)}
          {shown.pointed && <span className="rounded-sm bg-mail-blue px-1 text-card">{shown.pointed === 'picked' ? 'picked on map' : 'pointed on map'}</span>}
        </p>
        <p className="mt-1 font-hand text-3xl leading-tight text-ink">“{heardText(shown)}”</p>
        <p className={`mt-0.5 text-sm leading-snug ${shown.ok ? 'text-ink-soft' : 'text-mail-red'}`}>
          {shown.ok ? '↳ ' : '✗ '}
          {shown.reply}
        </p>
      </div>
    </div>
  );
}

/**
 * Bottom-left of the map: what "there" means right now. VoiceOS gets the same thing
 * on /web/context, so saying "Posty, go there" while pointing just works.
 */
export function PointerHint() {
  const pointer = useRobot((s) => s.pointer);
  const pendingGoal = useRobot((s) => s.pendingGoal);
  const client = useRobot((s) => s.client);
  const now = useNow(2000);
  if (!client) return null;
  const places = client.getBuilding().floors.flatMap((f) => f.destinations);
  const there = resolveTarget({ pointer, pendingGoal: null }, places, 'pointer', now);
  const picked = resolveTarget({ pointer: null, pendingGoal }, places, 'picked', now);
  if (!there && !picked) return null;
  const fresh = pointer && now - pointer.movedAt < POINTING_MS;
  return (
    <div className="pointer-events-none absolute bottom-3 left-3 z-10 max-w-[60%] space-y-1">
      {there && fresh && (
        <p className="w-fit rounded-[7px_10px_6px_9px] border-2 border-ink bg-card px-2 py-0.5 text-sm text-ink shadow-[2px_2px_0_var(--color-ink)]">
          <span className="mr-1.5 inline-grid h-5 w-5 place-items-center rounded-full bg-marker align-[-4px]">
            <MicIcon className="text-[12px]" />
          </span>
          “go there” = <b>{there.name}</b>
        </p>
      )}
      {picked && (
        <p className="w-fit rounded-[7px_10px_6px_9px] border-2 border-ink bg-card px-2 py-0.5 text-sm text-ink shadow-[2px_2px_0_var(--color-ink)]">
          “send it” = <b>{picked.name}</b>
        </p>
      )}
    </div>
  );
}

/** Is VoiceOS running software/voice and talking to this robot? (/web/voiceos heartbeats) */
export function VoiceOsStatus() {
  const presence = useRobot((s) => s.voiceos);
  const simulated = useRobot((s) => !!s.client?.isSimulated);
  const now = useNow(2000);
  const live = !!presence?.online && now - presence.seenAt < VOICEOS_FRESH_MS;
  const text = simulated ? 'VoiceOS: on the real robot' : live ? 'VoiceOS connected' : 'VoiceOS not connected';
  return (
    <span
      title={
        live
          ? `VoiceOS is running ${BRAND.short}'s voice tools: ${presence!.tools.join(', ')}`
          : simulated
            ? 'On the real robot, VoiceOS drives it. Here, use the talk box.'
            : 'Start VoiceOS with the Posty app (software/voice/README.md)'
      }
      className={`inline-flex items-center gap-1.5 rounded-full border-[1.5px] px-2 py-px font-mono text-[10px] font-bold uppercase tracking-wider ${
        live ? 'border-stamp-green text-stamp-green' : 'border-ink/30 text-ink-faint'
      }`}
    >
      <span className={`h-2 w-2 rounded-full ${live ? 'animate-pulse bg-stamp-green' : 'bg-ink/25'}`} />
      {text}
    </span>
  );
}

// --- the browser's own microphone (Web Speech API: Chrome, Edge, Safari) -------------

interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
}

function makeRecognition(): Recognition | null {
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return Ctor ? new Ctor() : null;
}

/** Push-to-talk: click the mic, or hold V. What you said goes through the same tools VoiceOS uses. */
function useMicrophone(onHeard: (text: string) => void) {
  const rec = useRef<Recognition | null>(null);
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const heardRef = useRef(onHeard);
  heardRef.current = onHeard;

  const start = useCallback(() => {
    if (rec.current) return;
    const r = makeRecognition();
    if (!r) {
      setProblem('this browser has no speech recognition; try Chrome or Edge, or type instead');
      return;
    }
    r.lang = 'en-US';
    r.interimResults = true;
    r.continuous = false;
    let final = '';
    r.onresult = (e) => {
      let text = '';
      for (let i = 0; i < e.results.length; i++) {
        text += e.results[i][0].transcript;
        if (e.results[i].isFinal) final = text;
      }
      setInterim(text);
    };
    r.onerror = (e) => setProblem(e.error === 'not-allowed' ? 'the browser blocked the microphone' : e.error === 'no-speech' ? 'didn’t catch that' : e.error);
    r.onend = () => {
      rec.current = null;
      setListening(false);
      setInterim('');
      if (final.trim()) heardRef.current(final.trim());
    };
    setProblem(null);
    rec.current = r;
    setListening(true);
    try {
      r.start();
    } catch {
      rec.current = null;
      setListening(false);
    }
  }, []);
  const stop = useCallback(() => rec.current?.stop(), []);

  // hold V to talk (not while typing in a box)
  useEffect(() => {
    const typing = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      return !!t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));
    };
    const down = (e: KeyboardEvent) => {
      if ((e.key === 'v' || e.key === 'V') && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey && !typing(e)) {
        e.preventDefault();
        start();
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === 'v' || e.key === 'V') stop();
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      rec.current?.abort();
    };
  }, [start, stop]);

  return { listening, interim, problem, start, stop };
}

/** Example phrases, one per tool, including the ones that use what you're pointing at. */
const EXAMPLES: { label: string; tool: VoiceTool; said?: string }[] = [
  { label: `“take this to room B”`, tool: 'deliver_to', said: 'room B' },
  { label: `“go there” (point at the map)`, tool: 'send_posty_there' },
  { label: `“what am I pointing at?”`, tool: 'what_am_i_pointing_at' },
  { label: `“send it”`, tool: 'send_posty_there', said: 'picked' },
  { label: `“where's ${BRAND.short}?”`, tool: 'where_is_posty' },
  { label: `“${BRAND.short}, stop!”`, tool: 'stop_posty' },
  { label: `“go home”`, tool: 'send_posty_home' },
  { label: `“where can it go?”`, tool: 'list_destinations' },
];

/** Talk to Posty right here: the mic, a text box, and example buttons. Same tools as VoiceOS. */
function TalkToPosty() {
  const tryVoice = useRobot((s) => s.tryVoice);
  const speak = useRobot((s) => s.speak);
  const setSpeak = useRobot((s) => s.setSpeak);
  const [text, setText] = useState('');
  const say = useCallback(
    (sentence: string) => {
      const { tool, said } = understand(sentence);
      void tryVoice(tool, said);
    },
    [tryVoice],
  );
  const mic = useMicrophone(say);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    say(text);
    setText('');
  };
  return (
    <div className="space-y-2 rounded-[7px_10px_6px_9px] border-[1.5px] border-dashed border-ink/40 p-2.5">
      <div className="flex items-center gap-2">
        <button
          onPointerDown={(e) => {
            e.preventDefault();
            if (mic.listening) mic.stop();
            else mic.start();
          }}
          aria-pressed={mic.listening}
          title="Click to talk, or hold V"
          className={`grid h-10 w-10 shrink-0 place-items-center rounded-full border-2 border-ink shadow-[2px_2px_0_var(--color-ink)] ${
            mic.listening ? 'animate-pulse bg-mail-red text-card' : 'bg-marker text-ink hover:-translate-y-px'
          }`}
        >
          <MicIcon className="text-[18px]" />
        </button>
        <p className="min-w-0 flex-1 text-xs leading-snug text-ink-soft">
          {mic.listening ? (
            <span className="font-hand text-lg text-ink">{mic.interim || 'listening…'}</span>
          ) : mic.problem ? (
            <span className="text-mail-red">{mic.problem}</span>
          ) : (
            <>
              Talk to {BRAND.short}: click the mic or <b>hold V</b>. Point at the map and say “go there”. Or use VoiceOS (hold{' '}
              <kbd className="font-mono">Ctrl+Alt</kbd>).
            </>
          )}
        </p>
        <label className="flex shrink-0 cursor-pointer items-center gap-1 text-[11px] text-ink-soft" title={`${BRAND.short} reads its replies out loud`}>
          <input type="checkbox" checked={speak} onChange={(e) => setSpeak(e.target.checked)} className="h-3 w-3 accent-mail-blue" />
          voice
        </label>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {EXAMPLES.map((x) => (
          <button
            key={x.label}
            onClick={() => void tryVoice(x.tool, x.said)}
            className="rounded-[7px_10px_6px_9px] border-[1.5px] border-ink bg-card px-2 py-0.5 text-xs font-semibold text-ink hover:bg-marker"
          >
            {x.label}
          </button>
        ))}
      </div>
      <form onSubmit={submit} className="flex gap-1.5">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={`type it: “${BRAND.short}, take this there”`}
          aria-label={`Say something to ${BRAND.short}`}
          className="min-w-0 flex-1 rounded-[6px_9px_7px_8px] border-[1.5px] border-ink bg-card px-2 py-1 text-sm text-ink placeholder:text-ink-faint"
        />
        <button type="submit" className="rounded-[7px_10px_6px_9px] border-2 border-ink bg-ink px-2.5 text-sm font-semibold text-card hover:-translate-y-px">
          say it
        </button>
      </form>
    </div>
  );
}

/** The voice tab: talk to Posty, and what people asked by voice and what the robot said back, newest first. */
export function VoicePanel({ title }: { title: ReactNode }) {
  const voice = useRobot((s) => s.voice);
  return (
    <section className="space-y-2">
      {title}
      <VoiceOsStatus />
      <TalkToPosty />
      <ol className="sketch-soft max-h-72 min-h-24 overflow-y-auto bg-card py-1">
        {voice.length === 0 && (
          <li className="px-3 py-2 font-hand text-lg leading-snug text-ink-faint">
            nothing said yet… point at a room and say “{BRAND.short}, go there”
          </li>
        )}
        {voice.map((c) => (
          <li key={c.id} className="flex items-start gap-2.5 border-b border-dashed border-ink/10 px-2.5 py-1.5 last:border-b-0">
            <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-marker text-ink">
              <MicIcon className="text-[14px]" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-hand text-xl leading-tight text-ink">“{heardText(c)}”</span>
              <span className={`block text-[13px] leading-snug ${c.ok ? 'text-ink-soft' : 'text-mail-red'}`}>
                {BRAND.short}: {c.reply}
              </span>
            </span>
            <span className="flex shrink-0 flex-col items-end gap-0.5">
              <time className="font-mono text-[10px] tabular-nums text-ink-faint">{fmtTime(c.time)}</time>
              <span className="font-mono text-[9px] uppercase tracking-wider text-ink-faint">{c.via === 'control-room' ? 'here' : 'VoiceOS'}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
