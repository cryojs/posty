import { BRAND } from '../../brand';
import { useRobot } from '../../robot/store';
import type { LogLevel } from '../../robot/types';

const MARK: Record<LogLevel, { ch: string; cls: string }> = {
  info: { ch: '·', cls: 'text-mail-blue' },
  success: { ch: '✓', cls: 'text-stamp-green' },
  warn: { ch: '!', cls: 'text-[#b8741a]' },
  error: { ch: '✗', cls: 'text-mail-red' },
};

/** The robot's diary: a ruled notebook page. */
export function EventLog() {
  const logs = useRobot((s) => s.logs);
  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <h3 className="font-hand text-2xl leading-none text-ink">{BRAND.name.toLowerCase()}’s diary</h3>
      <ol className="ruled sketch-soft mt-2 min-h-32 flex-1 overflow-y-auto py-1 pl-14 pr-2 font-mono text-[12px] leading-8">
        {logs.length === 0 && <li className="font-hand text-lg text-ink-faint">nothing yet…</li>}
        {logs.map((l) => (
          <li key={l.id} className="relative truncate text-ink" title={l.message}>
            <span className="absolute -left-12 text-[10px] text-ink-faint">
              {new Date(l.time).toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit' })}
            </span>
            <span className={`mr-1.5 font-bold ${MARK[l.level].cls}`}>{MARK[l.level].ch}</span>
            {l.message}
          </li>
        ))}
      </ol>
    </section>
  );
}
