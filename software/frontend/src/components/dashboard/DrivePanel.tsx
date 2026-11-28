import { useEffect, useRef, useState } from 'react';
import { BRAND } from '../../brand';
import { keyInput, setCameraKeys } from '../../lib/heldKeys';
import { useRobot } from '../../robot/store';

/** Remote control commands go out this often while driving; the robot stops if they stop. */
const SEND_MS = 100;

const SPEEDS = {
  slow: { v: 0.15, w: 0.6 },
  normal: { v: 0.3, w: 1.0 },
} as const;
type Speed = keyof typeof SPEEDS;

/** pad layout: [forward, turn] in -1..1 (turn + is left) */
const PAD: { key: string; label: string; aria: string; dir: [number, number] }[] = [
  { key: 'fl', label: '↖', aria: 'forward left', dir: [1, 1] },
  { key: 'f', label: '↑', aria: 'forward', dir: [1, 0] },
  { key: 'fr', label: '↗', aria: 'forward right', dir: [1, -1] },
  { key: 'l', label: '↺', aria: 'spin left', dir: [0, 1] },
  { key: 'stop', label: '■', aria: 'stop', dir: [0, 0] },
  { key: 'r', label: '↻', aria: 'spin right', dir: [0, -1] },
  { key: 'bl', label: '↙', aria: 'back left', dir: [-1, -1] },
  { key: 'b', label: '↓', aria: 'back', dir: [-1, 0] },
  { key: 'br', label: '↘', aria: 'back right', dir: [-1, 1] },
];

/**
 * Remote control: hold a pad button (or WASD / arrows while this tab is open).
 * Commands stream at 10 Hz while held; letting go sends a stop, and the robot
 * also stops by itself half a second after the last command.
 */
export function DrivePanel() {
  const client = useRobot((s) => s.client);
  const motors = useRobot((s) => s.snapshot?.motors ?? null);
  const [speed, setSpeed] = useState<Speed>('slow');
  const [held, setHeld] = useState<string | null>(null);
  const pointer = useRef<[number, number] | null>(null);
  const sending = useRef(false);
  const locked = !!motors && !motors.armed;
  const name = BRAND.name.toLowerCase();

  // keys drive the robot while this panel is open
  useEffect(() => {
    setCameraKeys(false);
    return () => setCameraKeys(true);
  }, []);

  useEffect(() => {
    if (!client?.teleop) return;
    const send = () => {
      const keys = keyInput();
      const dir: [number, number] | null = pointer.current ?? (keys.x || keys.y ? [keys.y, -keys.x] : null);
      const moving = !!dir && (dir[0] !== 0 || dir[1] !== 0) && !locked;
      if (moving) {
        const { v, w } = SPEEDS[keys.fast ? 'normal' : speed];
        client.teleop!(dir![0] * v, dir![1] * w);
        sending.current = true;
      } else if (sending.current) {
        client.teleop!(0, 0);
        sending.current = false;
      }
    };
    const timer = setInterval(send, SEND_MS);
    const stop = () => {
      pointer.current = null;
      setHeld(null);
      send();
    };
    window.addEventListener('blur', stop);
    document.addEventListener('visibilitychange', stop);
    return () => {
      clearInterval(timer);
      window.removeEventListener('blur', stop);
      document.removeEventListener('visibilitychange', stop);
      if (sending.current) client.teleop!(0, 0);
      sending.current = false;
    };
  }, [client, speed, locked]);

  if (!client?.teleop) {
    return <p className="font-hand text-xl text-ink-soft">this robot can't be driven by remote control.</p>;
  }

  const press = (key: string, dir: [number, number]) => {
    pointer.current = dir;
    setHeld(key);
  };
  const release = () => {
    pointer.current = null;
    setHeld(null);
  };

  return (
    <section className="space-y-3">
      {locked && (
        <p className="font-hand text-lg leading-tight text-mail-red">turn the motors on first (above) to drive {name}.</p>
      )}
      <div className="flex items-center gap-4">
        <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Drive controls">
          {PAD.map((b) => (
            <button
              key={b.key}
              aria-label={b.aria}
              disabled={locked}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                press(b.key, b.dir);
              }}
              onPointerUp={release}
              onPointerCancel={release}
              onLostPointerCapture={release}
              onContextMenu={(e) => e.preventDefault()}
              className={`grid h-12 w-12 touch-none select-none place-items-center rounded-[8px_11px_7px_10px] border-2 border-ink text-xl font-bold shadow-[2px_2px_0_var(--color-ink)] transition-transform disabled:opacity-40 ${
                held === b.key ? 'translate-x-px translate-y-px bg-marker shadow-none' : b.key === 'stop' ? 'bg-paper-2 text-ink-soft' : 'bg-card text-ink'
              }`}
            >
              {b.label}
            </button>
          ))}
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <div>
            <div className="font-mono text-[11px] font-bold uppercase tracking-widest text-ink-soft">speed</div>
            <div className="mt-1 flex overflow-hidden rounded-[8px_11px_7px_10px] border-2 border-ink bg-card text-sm">
              {(Object.keys(SPEEDS) as Speed[]).map((s) => (
                <button
                  key={s}
                  onClick={() => setSpeed(s)}
                  aria-pressed={speed === s}
                  className={`flex-1 px-2 py-0.5 font-semibold ${speed === s ? 'bg-ink text-card' : 'text-ink hover:bg-marker'}`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
          <p className="text-xs leading-snug text-ink-soft">
            hold a button, or <kbd className="font-mono">WASD</kbd> / arrows. shift for normal speed. let go to stop.
          </p>
        </div>
      </div>
    </section>
  );
}
