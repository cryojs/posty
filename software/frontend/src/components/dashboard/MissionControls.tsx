import { BRAND } from '../../brand';
import { previewDistance, useRobot } from '../../robot/store';
import type { Building } from '../../robot/types';
import { fmtDuration, fmtMeters } from './format';
import { RoomPicker } from './RoomPicker';

const SIM_SPEED = 0.6;

export function MissionControls({ building }: { building: Building }) {
  const {
    snapshot,
    pendingGoal,
    previewPath,
    clickMode,
    client,
    clearPending,
    sendPending,
    cancel,
    confirmElevator,
    returnHome,
    setClickMode,
    simSpeed,
    setSimSpeed,
    demo,
  } = useRobot();
  const status = snapshot?.status;
  const trip = snapshot?.trip ?? null;
  const active = status === 'navigating' || status === 'blocked' || status === 'awaiting_elevator';
  const riding = status === 'riding';
  const destinations = building.floors.flatMap((f) => f.destinations);
  const crossFloor = pendingGoal?.floor !== undefined && pendingGoal.floor !== snapshot?.floor;
  const dist = previewDistance(previewPath);
  const name = BRAND.name.toLowerCase();

  return (
    <section className="space-y-3">
      {trip && (status === 'awaiting_elevator' || riding) && (
        // the robot can't press elevator buttons, so a human has to call it
        <div className="rotate-[0.6deg] border-2 border-ink bg-marker/70 p-3">
          <span className="font-mono text-[11px] font-bold uppercase tracking-widest text-ink-soft">
            {trip.elevatorName} · floor {trip.fromFloor} → {trip.toFloor}
          </span>
          {riding ? (
            <p className="font-hand text-2xl leading-tight text-ink">riding to floor {trip.toFloor}…</p>
          ) : (
            <>
              <p className="font-hand text-2xl leading-tight text-ink">
                can someone call the elevator for {name}? (going to floor {trip.toFloor})
              </p>
              <button onClick={confirmElevator} className="btn-stamp mt-2 w-full justify-center py-2 text-base">
                elevator is here ✓
              </button>
            </>
          )}
        </div>
      )}

      {/* the shipping label: where it's going, how far, and the send button */}
      {/* z-20: the room list opens over the buttons below */}
      <div className="relative z-20 rotate-[-0.4deg] bg-card shadow-[2px_3px_0_rgba(31,42,68,.2)]">
        <div className="airmail h-1.5" />
        <div className="border-2 border-t-0 border-ink px-3 pb-3 pt-2">
          <div className="flex items-baseline justify-between">
            <span className="font-mono text-[11px] font-bold uppercase tracking-widest text-ink-soft">deliver to</span>
            {pendingGoal && (
              <button onClick={clearPending} className="font-hand text-lg leading-none text-ink-soft hover:text-mail-red">
                nvm
              </button>
            )}
          </div>
          <RoomPicker destinations={destinations} disabled={riding} />
          <div className="mt-1 min-h-5">
            {!pendingGoal ? (
              <p className="font-hand text-lg leading-tight text-ink-faint">or click anywhere on the map</p>
            ) : previewPath && crossFloor ? (
              <p className="font-mono text-xs text-ink-soft">
                floor {pendingGoal.floor}, via the elevator · {fmtMeters(dist)} to the elevator first
              </p>
            ) : previewPath ? (
              <p className="font-mono text-xs text-ink-soft">
                {fmtMeters(dist)} by route · about {fmtDuration((dist ?? 0) / SIM_SPEED / (client?.isSimulated ? simSpeed : 1))}
              </p>
            ) : (
              <p className="font-hand text-lg leading-tight text-mail-red">hmm, {name} can’t get there.</p>
            )}
          </div>
          <button
            disabled={!pendingGoal || !previewPath}
            onClick={sendPending}
            className="btn-stamp mt-2 w-full justify-center py-2 text-base"
          >
            {active && pendingGoal ? 'change of plans, go here' : `send ${name}!`}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button onClick={cancel} disabled={!active} className="btn-paper justify-center py-1.5 text-sm">
          ✋ stop
        </button>
        <button onClick={returnHome} disabled={riding} className="btn-paper justify-center py-1.5 text-sm">
          ⌂ go home
        </button>
      </div>

      {demo && client?.setTimeScale && (
        <div className="flex items-center justify-between gap-2">
          <span className="font-hand text-xl text-ink">sim speed</span>
          <div className="flex overflow-hidden rounded-[8px_11px_7px_10px] border-2 border-ink bg-card text-sm">
            {[1, 3, 10].map((x) => (
              <button
                key={x}
                onClick={() => setSimSpeed(x)}
                className={`px-2.5 py-0.5 font-mono font-bold ${simSpeed === x ? 'bg-ink text-card' : 'text-ink hover:bg-marker'}`}
              >
                {x}×
              </button>
            ))}
          </div>
        </div>
      )}

      {demo && client?.addObstacle && (
        <div className="flex items-center justify-between">
          <label className="flex cursor-pointer items-center gap-2 font-hand text-xl text-ink">
            <input
              type="checkbox"
              checked={clickMode === 'obstacle'}
              onChange={(e) => setClickMode(e.target.checked ? 'obstacle' : 'navigate')}
              className="h-4 w-4 accent-mail-red"
            />
            mess with {name} (drop boxes)
          </label>
          {(snapshot?.obstacles.length ?? 0) > 0 && (
            <button onClick={() => client.clearObstacles?.()} className="font-hand text-lg text-ink-soft hover:text-mail-red">
              tidy up ({snapshot!.obstacles.length})
            </button>
          )}
        </div>
      )}
      <p className="font-mono text-[10px] leading-relaxed text-ink-faint">
        keys: 1–0 pick a room · ⏎ send · space stop · esc never mind · h home · f follow · wasd look around
      </p>
    </section>
  );
}
