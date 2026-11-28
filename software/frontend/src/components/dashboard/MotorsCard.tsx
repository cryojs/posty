import { useState } from 'react';
import { describeFault } from '../../robot/RosbridgeRobotClient';
import { useRobot } from '../../robot/store';

/**
 * The real robot's motors. They start off; a person turns them on here. Stops,
 * faults and lost connections turn them off again, and this card says why.
 * Not shown for the simulator (its snapshot has no motors).
 */
export function MotorsCard() {
  const motors = useRobot((s) => s.snapshot?.motors ?? null);
  const client = useRobot((s) => s.client);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!motors || !client?.enableMotors) return null;

  const on = motors.armed;
  const offline = !motors.connected || !motors.feedback;
  const faults = motors.faults.map(describeFault);
  const why = error ?? (offline ? 'the Pi has no link to the drive ESP32' : faults.length ? faults.join(', ') : motors.problem);

  const enable = async () => {
    setBusy(true);
    setError(null);
    setError(await client.enableMotors!());
    setBusy(false);
  };

  return (
    <section
      className={`flex items-center gap-3 rounded-[7px_10px_6px_9px] border-2 px-3 py-2 ${
        on ? 'border-stamp-green bg-stamp-green/8' : 'border-mail-red/70 bg-mail-red/5'
      }`}
    >
      <span className={`h-3 w-3 shrink-0 rounded-full ${on ? 'animate-pulse bg-stamp-green' : 'bg-mail-red'}`} />
      <div className="min-w-0 flex-1">
        <div className="font-mono text-[11px] font-bold uppercase tracking-widest text-ink">
          motors {on ? 'on' : motors.arming || busy ? 'starting…' : 'off'}
          {on && motors.source !== 'idle' && <span className="ml-1.5 text-ink-soft">· {motors.source === 'nav' ? 'auto' : 'remote'}</span>}
        </div>
        {!on && why && <p className="truncate text-xs text-ink-soft" title={why}>{why.toLowerCase()}</p>}
      </div>
      {on ? (
        <button onClick={() => client.disableMotors?.()} className="btn-paper shrink-0 px-2.5 py-1 text-sm">
          turn off
        </button>
      ) : (
        <button onClick={enable} disabled={busy || offline || motors.arming} className="btn-stamp shrink-0 px-3 py-1 text-sm">
          turn on
        </button>
      )}
    </section>
  );
}
