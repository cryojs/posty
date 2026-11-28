import { type FormEvent, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { BRAND } from '../../brand';
import { POINTING_MS, resolveTarget } from '../../robot/context';
import { useRobot } from '../../robot/store';
import { heardText, understand, VOICEOS_FRESH_MS, type VoiceCommand } from '../../robot/voice';
import { MicIcon, SendIcon, SpeakerIcon } from '../icons';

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

/** A dot and a word: is VoiceOS running software/voice and talking to this robot? (/web/voiceos heartbeats) */
function VoiceOsDot() {
  const presence = useRobot((s) => s.voiceos);
  const simulated = useRobot((s) => !!s.client?.isSimulated);
  const now = useNow(2000);
  const live = !!presence?.online && now - presence.seenAt < VOICEOS_FRESH_MS;
  return (
    <span
      title={
        live
          ? `VoiceOS is connected: ${presence!.tools.join(', ')}`
          : simulated
            ? 'VoiceOS drives the real robot; here, talk below'
            : 'VoiceOS isn’t running the Posty app (software/voice/README.md)'
      }
      className={`inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider ${live ? 'text-stamp-green' : 'text-ink-faint'}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${live ? 'animate-pulse bg-stamp-green' : 'bg-ink/25'}`} />
      VoiceOS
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

/** Mic + text in one bar. What you say or type goes through the same tools VoiceOS uses. */
function Composer() {
  const tryVoice = useRobot((s) => s.tryVoice);
  const [text, setText] = useState('');
  const say = useCallback(
    (sentence: string) => {
      const places = useRobot.getState().client?.getBuilding().floors.flatMap((f) => f.destinations) ?? [];
      const { tool, said } = understand(sentence, places);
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
    <form onSubmit={submit} className="flex items-center gap-1.5 border-t-[1.5px] border-dashed border-ink/20 p-1.5">
      <button
        type="button"
        onPointerDown={(e) => {
          e.preventDefault();
          if (mic.listening) mic.stop();
          else mic.start();
        }}
        aria-pressed={mic.listening}
        aria-label={mic.listening ? 'Stop listening' : 'Talk'}
        title="Talk (or hold V)"
        className={`grid h-8 w-8 shrink-0 place-items-center rounded-full transition-colors ${
          mic.listening ? 'animate-pulse bg-mail-red text-card' : 'bg-marker text-ink hover:bg-ink hover:text-marker'
        }`}
      >
        <MicIcon className="text-[16px]" />
      </button>
      <input
        value={mic.listening ? mic.interim : text}
        readOnly={mic.listening}
        onChange={(e) => setText(e.target.value)}
        placeholder={mic.listening ? 'listening…' : (mic.problem ?? 'say or type… hold V to talk')}
        aria-label={`Say something to ${BRAND.short}`}
        className={`min-w-0 flex-1 bg-transparent px-1 text-sm text-ink outline-none ${mic.problem && !mic.listening ? 'placeholder:text-mail-red' : 'placeholder:text-ink-faint'}`}
      />
      {text.trim() && !mic.listening && (
        <button type="submit" aria-label="Send" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-ink text-card hover:-translate-y-px">
          <SendIcon className="text-[15px]" />
        </button>
      )}
    </form>
  );
}

/** Read replies aloud, or not. */
function SpeakToggle() {
  const speak = useRobot((s) => s.speak);
  const setSpeak = useRobot((s) => s.setSpeak);
  return (
    <button
      onClick={() => setSpeak(!speak)}
      aria-pressed={speak}
      title={speak ? `${BRAND.short} reads replies aloud` : 'Replies are silent'}
      className={`text-[15px] ${speak ? 'text-ink-soft hover:text-ink' : 'text-ink-faint hover:text-ink-soft'}`}
    >
      <SpeakerIcon muted={!speak} />
    </button>
  );
}

/** The voice tab: a conversation with Posty (from here or VoiceOS), and a bar to talk. */
export function VoicePanel({ title }: { title: ReactNode }) {
  const voice = useRobot((s) => s.voice);
  const list = useRef<HTMLOListElement>(null);
  // oldest at the top, like a chat; keep the newest in view
  const thread = [...voice].reverse();
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight, behavior: 'smooth' });
  }, [voice.length]);
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        {title}
        <span className="flex items-center gap-3">
          <VoiceOsDot />
          <SpeakToggle />
        </span>
      </div>
      <div className="overflow-hidden rounded-[9px_12px_8px_11px] border-[1.5px] border-ink/35 bg-card">
        <ol ref={list} className="max-h-72 min-h-28 space-y-2.5 overflow-y-auto px-2.5 py-2.5">
          {thread.length === 0 && (
            <li className="py-4 text-center font-hand text-lg leading-snug text-ink-faint">point at a room and say “go there”</li>
          )}
          {thread.map((c) => (
            <li key={c.id} className="space-y-1">
              <p className="ml-auto w-fit max-w-[85%] rounded-[12px_12px_3px_12px] bg-marker px-2.5 py-0.5 font-hand text-lg leading-snug text-ink">
                {heardText(c)}
              </p>
              <p
                className={`w-fit max-w-[85%] rounded-[12px_12px_12px_3px] px-2.5 py-1 text-[13px] leading-snug ${
                  c.ok ? 'bg-paper-2 text-ink' : 'bg-mail-red/10 text-mail-red'
                }`}
              >
                {c.reply}
                <time className="ml-2 font-mono text-[9px] tabular-nums text-ink-faint" title={c.via === 'control-room' ? 'said here' : 'via VoiceOS'}>
                  {fmtTime(c.time)}
                  {c.via !== 'control-room' && ' · VoiceOS'}
                </time>
              </p>
            </li>
          ))}
        </ol>
        <Composer />
      </div>
    </section>
  );
}
