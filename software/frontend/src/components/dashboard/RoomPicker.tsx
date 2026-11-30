import { useEffect, useId, useRef, useState } from 'react';
import { useRobot } from '../../robot/store';
import type { Destination } from '../../robot/types';

/**
 * The address line on the shipping label: shows where the parcel is going and
 * opens a list of rooms. Each room shows its keyboard number and how far it is
 * from the robot (straight line). Arrow keys / Enter / Esc work while it's open.
 */
export function RoomPicker({ destinations, disabled }: { destinations: Destination[]; disabled?: boolean }) {
  const pendingGoal = useRobot((s) => s.pendingGoal);
  const pickGoal = useRobot((s) => s.pickGoal);
  const pose = useRobot((s) => s.snapshot?.pose);
  const multiFloor = new Set(destinations.map((d) => d.floor)).size > 1;
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const listId = useId();

  const selectedIdx = destinations.findIndex((d) => d.name === pendingGoal?.label);
  const label = pendingGoal
    ? (pendingGoal.label ?? `the spot at ${pendingGoal.position.x.toFixed(1)}, ${pendingGoal.position.y.toFixed(1)} m`)
    : null;

  // close when clicking anywhere else
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', onDown);
    return () => window.removeEventListener('pointerdown', onDown);
  }, [open]);

  // keep the highlighted row in view
  useEffect(() => {
    if (open) list.current?.children[hi]?.scrollIntoView({ block: 'nearest' });
  }, [open, hi]);

  const choose = (d: Destination) => {
    pickGoal({ position: d.position, floor: d.floor, label: d.name });
    setOpen(false);
  };

  const onKey = (e: React.KeyboardEvent) => {
    // handled here, so the control room's global shortcuts don't also fire
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        setHi(Math.max(0, selectedIdx));
        setOpen(true);
      }
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      setHi((h) => (h + (e.key === 'ArrowDown' ? 1 : -1) + destinations.length) % destinations.length);
    } else if (e.key === 'Enter' || e.key === ' ') {
      const d = destinations[hi];
      if (d) choose(d);
    } else if (e.key === 'Escape' || e.key === 'Tab') {
      setOpen(false);
      if (e.key === 'Tab') return;
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => {
          setHi(Math.max(0, selectedIdx));
          setOpen((o) => !o);
        }}
        onKeyDown={onKey}
        className="group mt-1.5 flex w-full items-center justify-between gap-2 rounded-[10px_13px_9px_12px] bg-[#eef3f4] px-3 py-1.5 text-left shadow-[inset_0_1px_2px_rgba(31,42,68,.14)] outline-none hover:bg-[#e6eef1] focus-visible:ring-2 focus-visible:ring-mail-blue disabled:opacity-50"
      >
        <span className={`truncate font-paper text-xl font-semibold leading-tight ${label ? 'text-ink' : 'text-ink-faint'}`}>
          {label ?? 'pick a room…'}
        </span>
        <svg
          viewBox="0 0 16 16"
          className={`h-4 w-4 shrink-0 text-ink transition-transform ${open ? 'rotate-180' : ''}`}
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          <path d="m3.5 6 4.5 4.5L12.5 6" />
        </svg>
      </button>

      {open && (
        // a little index card of rooms
        <ul
          ref={list}
          id={listId}
          role="listbox"
          aria-label="Rooms"
          className="cr-card absolute left-0 right-0 top-full z-30 mt-2 max-h-72 overflow-y-auto py-1 !shadow-[0_0_0_1px_rgba(31,42,68,.1),0_14px_30px_rgba(31,42,68,.25)]"
        >
          {destinations.map((d, i) => {
            const selected = i === selectedIdx;
            const away = pose ? Math.hypot(d.position.x - pose.x, d.position.y - pose.y) : null;
            return (
              <li
                key={d.id}
                role="option"
                aria-selected={selected}
                onPointerEnter={() => setHi(i)}
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => choose(d)}
                className={`mx-1 flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 ${
                  i === hi ? 'bg-[#e3eef4]' : ''
                }`}
              >
                {/* the key that picks it, as a tiny stamp */}
                <span className="cr-kbd grid h-5 w-5 shrink-0 place-items-center !p-0 text-ink-soft">
                  {i < 10 ? (i + 1) % 10 : ''}
                </span>
                <span className="min-w-0 flex-1 truncate font-paper text-sm font-semibold text-ink">
                  {d.name}
                  {multiFloor && <span className="ml-1.5 font-mono text-[10px] font-normal text-ink-soft">floor {d.floor}</span>}
                </span>
                {away !== null && away < 1 ? (
                  <span className="font-hand text-base text-stamp-green">here</span>
                ) : (
                  away !== null && <span className="font-mono text-[11px] text-ink-faint">{Math.round(away)} m</span>
                )}
                {selected && (
                  <svg viewBox="0 0 16 16" className="h-4 w-4 shrink-0 text-mail-red" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="m3.5 8.5 3 3 6-7" />
                  </svg>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
