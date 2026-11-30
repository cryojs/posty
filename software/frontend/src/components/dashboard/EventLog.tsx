import { type ComponentType, type ReactNode, type SVGProps, useState } from 'react';
import { useRobot } from '../../robot/store';
import type { LogEntry, LogKind, LogLevel } from '../../robot/types';
import {
  ArriveIcon,
  BatteryIcon,
  BlockedIcon,
  BoxIcon,
  BroomIcon,
  ClearIcon,
  DepartIcon,
  ElevatorIcon,
  LocateIcon,
  MicIcon,
  PlugIcon,
  RerouteIcon,
  StopIcon,
  UnreachableIcon,
} from '../icons';

type IconC = ComponentType<SVGProps<SVGSVGElement>>;

const KIND_ICON: Record<LogKind, IconC> = {
  system: PlugIcon,
  depart: DepartIcon,
  arrive: ArriveIcon,
  stop: StopIcon,
  reroute: RerouteIcon,
  blocked: BlockedIcon,
  unreachable: UnreachableIcon,
  obstacle: BoxIcon,
  tidy: BroomIcon,
  elevator: ElevatorIcon,
  battery: BatteryIcon,
  voice: MicIcon,
};

/** for entries from clients that don't tag a kind */
const LEVEL_ICON: Record<LogLevel, IconC> = {
  info: PlugIcon,
  success: ArriveIcon,
  warn: BlockedIcon,
  error: BlockedIcon,
};

const TONE: Record<LogLevel, string> = {
  info: 'text-mail-blue bg-mail-blue/10',
  success: 'text-stamp-green bg-stamp-green/12',
  warn: 'text-[#b8741a] bg-[#e0a43a]/15',
  error: 'text-mail-red bg-mail-red/10',
};

/** voice commands stand out in highlighter yellow, whatever happened next */
const VOICE_TONE = 'text-ink bg-marker';

type Filter = 'all' | 'trips' | 'voice' | 'issues';
const TRIP_KINDS: LogKind[] = ['depart', 'arrive', 'stop', 'elevator'];
const isIssue = (l: LogEntry) => l.level === 'warn' || l.level === 'error';
const isTrip = (l: LogEntry) => !!l.kind && TRIP_KINDS.includes(l.kind);
const isVoice = (l: LogEntry) => l.kind === 'voice';
const FILTERS: Record<Exclude<Filter, 'all'>, (l: LogEntry) => boolean> = { trips: isTrip, voice: isVoice, issues: isIssue };

const fmtTime = (t: number) => new Date(t).toLocaleTimeString([], { hour12: false });

/** What the robot has been up to, newest first. Entries with a place jump the map there. */
export function EventLog({ title }: { title?: ReactNode }) {
  const logs = useRobot((s) => s.logs);
  const clearLogs = useRobot((s) => s.clearLogs);
  const focusOn = useRobot((s) => s.focusOn);
  const floor = useRobot((s) => s.snapshot?.floor);
  const [filter, setFilter] = useState<Filter>('all');
  // starts folded up: the map and the controls come first
  const [open, setOpen] = useState(false);
  const issues = logs.filter(isIssue).length;
  const shown = filter === 'all' ? logs : logs.filter(FILTERS[filter]);

  return (
    <section className={`flex flex-col ${open ? 'flex-1 !shrink' : ''}`}>
      <div className="flex items-center justify-between gap-2">
        <h3>
          <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="group flex items-baseline gap-2 text-left">
            <span aria-hidden className={`inline-block text-sm text-ink-soft transition-transform ${open ? 'rotate-90' : ''}`}>
              ▸
            </span>
            <span className="cr-title group-hover:text-mail-blue">{title ?? 'logbook'}</span>
            {!open && logs.length > 0 && (
              <span className="cr-label">
                {logs.length}
                {issues > 0 && <span className="text-mail-red"> · {issues} issues</span>}
              </span>
            )}
          </button>
        </h3>
        {open && (
          <div className="flex items-center gap-2">
          <div className="cr-seg text-xs">
            {(['all', 'trips', 'voice', 'issues'] as const).map((f) => (
              <button key={f} onClick={() => setFilter(f)} aria-pressed={filter === f} className="!px-2 !py-0.5">
                {f}
                {f === 'issues' && issues > 0 && (
                  <span className={`ml-1 ${filter === f ? 'text-marker' : 'text-mail-red'}`}>{issues}</span>
                )}
              </button>
            ))}
          </div>
          <button
            onClick={clearLogs}
            disabled={logs.length === 0}
            title="Clear the logbook"
            aria-label="Clear the logbook"
            className="text-ink-soft hover:text-mail-red disabled:opacity-30"
          >
            <ClearIcon className="text-base" />
          </button>
          </div>
        )}
      </div>

      {open && <ol className="cr-card mt-2 min-h-32 flex-1 overflow-y-auto py-1">
        {shown.length === 0 && (
          <li className="cr-label px-3 py-2">
            {logs.length === 0 ? 'nothing yet…' : `no ${filter} to show`}
          </li>
        )}
        {shown.map((l) => {
          const Icon = (l.kind && KIND_ICON[l.kind]) || LEVEL_ICON[l.level];
          const jump = l.at && (l.floor === undefined || l.floor === floor);
          const body = (
            <>
              <span className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full ${l.kind === 'voice' ? VOICE_TONE : TONE[l.level]}`}>
                <Icon className="text-[14px]" />
              </span>
              <span className="min-w-0 flex-1 text-[13px] leading-snug text-ink">
                {l.message}
                {(l.count ?? 1) > 1 && <span className="ml-1.5 rounded-full bg-ink/10 px-1.5 font-mono text-[10px] text-ink-soft">×{l.count}</span>}
              </span>
              <span className="flex shrink-0 flex-col items-end gap-0.5">
                <time className="font-mono text-[10px] tabular-nums text-ink-faint">{fmtTime(l.time)}</time>
                {jump && <LocateIcon className="text-[12px] text-ink-faint transition-colors group-hover:text-mail-blue" />}
              </span>
            </>
          );
          return (
            <li key={l.id} className="border-b border-ink/[.07] last:border-b-0">
              {jump ? (
                <button
                  onClick={() => focusOn(l.at!)}
                  title="Show this spot on the map"
                  className="group flex w-full items-start gap-2.5 px-2.5 py-1.5 text-left hover:bg-marker/30"
                >
                  {body}
                </button>
              ) : (
                <div className="flex items-start gap-2.5 px-2.5 py-1.5">{body}</div>
              )}
            </li>
          );
        })}
      </ol>}
    </section>
  );
}
