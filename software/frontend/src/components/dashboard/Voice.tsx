import { type FormEvent, type ReactNode, useEffect, useState } from 'react';
import { BRAND } from '../../brand';
import { useRobot } from '../../robot/store';
import { heardText, understand, type VoiceCommand, type VoiceTool } from '../../robot/voice';
import { MicIcon } from '../icons';

/** how long the "heard" banner stays over the map */
const BANNER_MS = 7000;

const fmtTime = (t: number) => new Date(t).toLocaleTimeString([], { hour12: false });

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
          {BRAND.short} heard · via VoiceOS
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

/** Example phrases for the demo, one per VoiceOS tool. */
const EXAMPLES: { label: string; tool: VoiceTool; said?: string }[] = [
  { label: `“take this to room B”`, tool: 'deliver_to', said: 'room B' },
  { label: `“send ${BRAND.short} to the atrium”`, tool: 'deliver_to', said: 'the atrium' },
  { label: `“where's ${BRAND.short}?”`, tool: 'where_is_posty' },
  { label: `“${BRAND.short}, stop!”`, tool: 'stop_posty' },
  { label: `“go home”`, tool: 'send_posty_home' },
  { label: `“where can it go?”`, tool: 'list_destinations' },
];

/** In /demo there's no VoiceOS on the visitor's computer: run the same tools from buttons or a typed sentence. */
function TryVoice() {
  const tryVoice = useRobot((s) => s.tryVoice);
  const [text, setText] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    const { tool, said } = understand(text);
    void tryVoice(tool, said);
    setText('');
  };
  return (
    <div className="space-y-2 rounded-[7px_10px_6px_9px] border-[1.5px] border-dashed border-ink/40 p-2.5">
      <p className="text-xs leading-snug text-ink-soft">
        On the robot you just say it to VoiceOS. Here, try the same commands:
      </p>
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
          placeholder={`type it: “${BRAND.short}, take this to hall C”`}
          aria-label="Type a voice command"
          className="min-w-0 flex-1 rounded-[6px_9px_7px_8px] border-[1.5px] border-ink bg-card px-2 py-1 text-sm text-ink placeholder:text-ink-faint"
        />
        <button type="submit" className="rounded-[7px_10px_6px_9px] border-2 border-ink bg-ink px-2.5 text-sm font-semibold text-card hover:-translate-y-px">
          say it
        </button>
      </form>
    </div>
  );
}

/** The voice tab: what people asked by voice and what the robot said back, newest first. */
export function VoicePanel({ title }: { title: ReactNode }) {
  const voice = useRobot((s) => s.voice);
  const demo = useRobot((s) => s.demo && !!s.client?.isSimulated);
  return (
    <section className="space-y-2">
      {title}
      {demo && <TryVoice />}
      <ol className="sketch-soft max-h-72 min-h-24 overflow-y-auto bg-card py-1">
        {voice.length === 0 && (
          <li className="px-3 py-2 font-hand text-lg leading-snug text-ink-faint">
            {demo ? 'nothing said yet… try a command above' : `nothing said yet… ask VoiceOS “${BRAND.short}, take this to room B”`}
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
            <time className="shrink-0 font-mono text-[10px] tabular-nums text-ink-faint">{fmtTime(c.time)}</time>
          </li>
        ))}
      </ol>
    </section>
  );
}
