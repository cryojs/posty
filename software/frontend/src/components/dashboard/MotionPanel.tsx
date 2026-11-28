import { useEffect, useState } from 'react';
import { useRobot } from '../../robot/store';
import type { Velocity } from '../../robot/types';
import { currentVelocity } from '../../robot/velocity';

/** full scale of the bars: a bit over the robot's 0.5 m/s Nav2 limit (robot.yaml) and the simulator's 0.6 */
const SPEED_SCALE = 0.6;
/** a bit over the 1.5 rad/s limit */
const TURN_SCALE = 1.6;
/** below these it reads as standing still or driving straight (the encoders resolve about 0.015 m/s) */
const STILL_MPS = 0.02;
const STRAIGHT_RADPS = 0.05;

const degPerS = (radps: number) => (radps * 180) / Math.PI;

/**
 * A bar that fills left of the middle for negative values and right for positive ones.
 * Speeds show reversing in red; `neutral` keeps both sides one colour (turning left isn't a warning).
 */
function CenterBar({ value, scale, label, neutral = false }: { value: number; scale: number; label: string; neutral?: boolean }) {
  const frac = Math.max(-1, Math.min(1, value / scale));
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={-scale}
      aria-valuemax={scale}
      aria-valuenow={Number(value.toFixed(2))}
      className="relative h-2.5 overflow-hidden rounded-full border border-ink/30 bg-paper"
    >
      <span className="absolute inset-y-0 left-1/2 w-px bg-ink/40" />
      <span
        className={`absolute inset-y-0 transition-[width,left] duration-150 ${neutral ? 'bg-ink/70' : value < 0 ? 'bg-mail-red' : 'bg-mail-blue'}`}
        style={frac < 0 ? { left: `${50 + frac * 50}%`, width: `${-frac * 50}%` } : { left: '50%', width: `${frac * 50}%` }}
      />
    </div>
  );
}

function Wheel({ side, mps, valid }: { side: string; mps: number; valid: boolean }) {
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-1 font-mono text-[10px] text-ink-faint">
        <span className="uppercase tracking-widest">{side} wheel</span>
        <span className="tabular-nums text-ink-soft">{valid ? `${mps.toFixed(2)} m/s` : '—'}</span>
      </div>
      <CenterBar value={valid ? mps : 0} scale={SPEED_SCALE} label={`${side} wheel speed`} />
    </div>
  );
}

function describe(v: Velocity) {
  const moving = Math.abs(v.linear) >= STILL_MPS;
  const turning = Math.abs(v.angular) >= STRAIGHT_RADPS;
  const heading = !moving ? (turning ? 'turning on the spot' : 'standing still') : v.linear > 0 ? 'forward' : 'reversing';
  const turn = !turning ? 'straight' : v.angular > 0 ? 'turning left' : 'turning right';
  return { heading, turn, moving, turning };
}

/**
 * How fast the robot is really going: forward speed, turn rate and each wheel,
 * measured from wheel odometry on the real robot (/web/velocity, docs/velocity.md)
 * and from the simulated motion in /demo. Says "speed unknown" with the reason
 * instead of showing a stale or made-up number.
 */
export function MotionPanel() {
  const raw = useRobot((s) => s.snapshot?.velocity ?? null);
  const simulated = useRobot((s) => s.client?.isSimulated ?? true);
  // the real robot sends a reading every 100 ms; re-check now and then so silence shows up as unknown
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (simulated) return;
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [simulated]);

  const v = simulated ? raw : currentVelocity(raw, Math.max(now, raw?.at ?? 0));
  if (!v) return null;
  const { heading, turn, turning } = describe(v);

  return (
    <section aria-label="motion" className="space-y-2.5 rounded-[6px_9px_7px_8px] border-2 border-ink/70 bg-card px-3 py-2.5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-mono text-[11px] font-bold uppercase tracking-widest text-ink">motion</h3>
        <span
          className={`font-mono text-[10px] uppercase tracking-widest ${v.valid ? 'text-stamp-green' : 'text-mail-red'}`}
          title={simulated ? 'from the simulator' : 'from wheel odometry, averaged over 0.4 s'}
        >
          {v.valid ? (simulated ? 'simulated' : 'measured') : 'speed unknown'}
        </span>
      </div>

      {v.valid ? (
        <>
          <div className="flex items-end justify-between gap-3">
            <div className="shrink-0 font-mono leading-none tabular-nums text-ink">
              <span className="text-3xl">{Math.abs(v.linear).toFixed(2)}</span>
              <span className="ml-1 text-sm text-ink-soft">m/s</span>
              <div className="mt-1 text-[11px] text-ink-faint">{(Math.abs(v.linear) * 3.6).toFixed(1)} km/h</div>
            </div>
            <span className="min-w-0 text-right font-hand text-xl leading-none text-ink-soft">{heading}</span>
          </div>
          <CenterBar value={v.linear} scale={SPEED_SCALE} label="forward speed" />
          <div className="flex items-center justify-between gap-2 font-mono text-xs text-ink-soft">
            <span className="flex items-center gap-1.5">
              <TurnArrow angular={turning ? v.angular : 0} />
              {turn}
            </span>
            <span className="tabular-nums">{turning ? `${Math.abs(degPerS(v.angular)).toFixed(0)}°/s` : ''}</span>
          </div>
          <CenterBar value={-v.angular} scale={TURN_SCALE} label="turn rate, left of centre is turning left" neutral />
        </>
      ) : (
        <p className="text-sm text-ink-soft" role="status" title={v.reason ?? undefined}>
          {(v.reason ?? 'no speed readings').toLowerCase().replace(/\.$/, '')}
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 border-t border-ink/15 pt-2">
        <Wheel side="left" mps={v.left} valid={v.valid} />
        <Wheel side="right" mps={v.right} valid={v.valid} />
      </div>
    </section>
  );
}

/** ↑ when straight; it leans the way the robot is turning. */
function TurnArrow({ angular }: { angular: number }) {
  const lean = Math.max(-1, Math.min(1, angular / TURN_SCALE)) * -60;
  return (
    <svg viewBox="0 0 12 12" className="h-3.5 w-3.5 shrink-0 text-ink" aria-hidden="true">
      <g transform={`rotate(${lean} 6 6)`} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 10.5V2" />
        <path d="M3 4.8 6 1.8 9 4.8" />
      </g>
    </svg>
  );
}
