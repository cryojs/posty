import { useEffect, useRef, useState } from 'react';
import { BRAND } from '../../brand';
import { keysToDir, PAD, padKeyFor } from '../../lib/drivePad';
import { keyInput, setCameraKeys, watchKeys } from '../../lib/heldKeys';
import { useRobot } from '../../robot/store';

/** Remote control commands go out this often while driving; the robot stops if they stop. */
const SEND_MS = 100;

/** fast is the robot's own remote-control limit (teleop_max_* in config/robot.yaml) */
const SPEEDS = {
  slow: { v: 0.15, w: 0.6 },
  normal: { v: 0.25, w: 0.9 },
  fast: { v: 0.35, w: 1.2 },
} as const;
type Speed = keyof typeof SPEEDS;

/**
 * Remote control: hold a pad button (or WASD / arrows while this tab is open).
 * Commands stream at 10 Hz while held; letting go sends a stop, and the robot
 * also stops by itself half a second after the last command.
 */
export function DrivePanel() {
  const client = useRobot((s) => s.client);
  const motors = useRobot((s) => s.snapshot?.motors ?? null);
  const [speed, setSpeed] = useState<Speed>('normal');
  // the button under the pointer, and the one the keyboard is pressing
  const [held, setHeld] = useState<string | null>(null);
  const [keyHeld, setKeyHeld] = useState<{ key: string | null; fast: boolean }>({ key: null, fast: false });
  const pointer = useRef<[number, number] | null>(null);
  const sending = useRef(false);
  const locked = !!motors && !motors.armed;
  const name = BRAND.name.toLowerCase();

  // keys drive the robot while this panel is open
  useEffect(() => {
    setCameraKeys(false);
    return () => setCameraKeys(true);
  }, []);

  // light up the pad button the keys are pressing
  useEffect(
    () =>
      watchKeys(() => {
        const k = keyInput();
        setKeyHeld({ key: padKeyFor(keysToDir(k.x, k.y)), fast: k.fast });
      }),
    [],
  );

  useEffect(() => {
    if (!client?.teleop) return;
    const send = () => {
      const keys = keyInput();
      const dir = pointer.current ?? keysToDir(keys.x, keys.y);
      const moving = !!dir && (dir[0] !== 0 || dir[1] !== 0) && !locked;
      if (moving) {
        const { v, w } = SPEEDS[keys.fast ? 'fast' : speed];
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
  const pressed = held ?? keyHeld.key;
  // holding Shift shows fast as the speed in use
  const shown: Speed = keyHeld.fast && keyHeld.key ? 'fast' : speed;

  return (
    <div className="cr-card space-y-3 p-3">
        {locked && <p className="font-hand text-lg leading-tight text-mail-red">turn the motors on first (above) to drive {name}.</p>}
        <div className="flex items-center gap-4">
          <div className="grid shrink-0 grid-cols-3 gap-2" role="group" aria-label="Drive controls">
            {PAD.map((b) => (
              <button
                key={b.key}
                aria-label={b.aria}
                aria-pressed={pressed === b.key}
                data-held={pressed === b.key || undefined}
                disabled={locked}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  press(b.key, b.dir);
                }}
                onPointerUp={release}
                onPointerCancel={release}
                onLostPointerCapture={release}
                onContextMenu={(e) => e.preventDefault()}
                className={`cr-key grid h-12 w-12 touch-none select-none place-items-center text-xl ${b.key === 'stop' ? 'cr-key-stop' : ''}`}
              >
                {b.label}
              </button>
            ))}
          </div>
          <div className="min-w-0 flex-1 space-y-2">
            <div className="cr-label">speed</div>
            <div className="cr-seg flex-col text-sm" role="radiogroup" aria-label="Driving speed">
              {(Object.keys(SPEEDS) as Speed[]).map((s) => (
                <button key={s} role="radio" aria-checked={shown === s} onClick={() => setSpeed(s)}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        </div>
        <p className="text-xs leading-snug text-ink-soft">
          hold a button, or use <kbd className="cr-kbd">WASD</kbd> / arrows. hold <kbd className="cr-kbd">shift</kbd> to go fast. let go to stop.
        </p>
    </div>
  );
}
