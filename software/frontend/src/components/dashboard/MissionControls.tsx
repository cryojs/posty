import { BRAND } from '../../brand';
import { previewDistance, useRobot } from '../../robot/store';
import type { Building } from '../../robot/types';
import { fmtDuration, fmtMeters } from './format';

const SIM_SPEED = 0.6;

export function MissionControls({ building }: { building: Building }) {
  const {
    snapshot,
    pendingGoal,
    previewPath,
    clickMode,
    client,
    pickGoal,
    clearPending,
    sendPending,
    cancel,
    confirmElevator,
    returnHome,
    setClickMode,
  } = useRobot();
  const status = snapshot?.status;
  const trip = snapshot?.trip ?? null;
  const active = status === 'navigating' || status === 'blocked' || status === 'awaiting_elevator';
  const riding = status === 'riding';
  const multiFloor = building.floors.length > 1;
  const destinations = building.floors.flatMap((f) => f.destinations);
  const crossFloor = pendingGoal?.floor !== undefined && pendingGoal.floor !== snapshot?.floor;
  const dist = previewDistance(previewPath);
  const name = BRAND.name.toLowerCase();

  return (
    <section className="space-y-3">
      <div>
        <h3 className="font-hand text-2xl leading-none text-ink">where to?</h3>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {destinations.map((d, i) => {
            const selected = pendingGoal?.label === d.name;
            return (
              <button
                key={d.id}
                disabled={riding}
                onClick={() => pickGoal({ position: d.position, floor: d.floor, label: d.name })}
                style={{ rotate: `${[-1.5, 1, -0.5, 1.5, -1][i % 5]}deg` }}
                className={`rounded-[8px_11px_7px_10px] border-2 border-ink px-2.5 py-0.5 text-sm font-semibold transition ${
                  selected ? 'bg-marker shadow-[2px_2px_0_var(--color-ink)]' : 'bg-card hover:bg-marker/60'
                }`}
              >
                {d.name}
                {multiFloor && <span className="ml-1 font-mono text-[10px] font-normal text-ink-soft">F{d.floor}</span>}
              </button>
            );
          })}
        </div>
      </div>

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

      {pendingGoal && (
        // the "shipping label" for the pending delivery
        <div className="relative rotate-[-0.6deg] border-2 border-dashed border-ink bg-card p-3">
          <div className="flex items-baseline justify-between">
            <span className="font-mono text-[11px] font-bold uppercase tracking-widest text-ink-soft">deliver to</span>
            <button onClick={clearPending} className="font-hand text-lg text-ink-soft hover:text-mail-red">
              nvm
            </button>
          </div>
          <div className="font-hand text-3xl leading-tight text-ink">{pendingGoal.label ?? 'this spot right here'}</div>
          {previewPath && crossFloor ? (
            <p className="font-mono text-xs text-ink-soft">
              floor {pendingGoal.floor}, via the elevator · {fmtMeters(dist)} to the elevator first
            </p>
          ) : previewPath ? (
            <p className="font-mono text-xs text-ink-soft">
              {fmtMeters(dist)} away · about {fmtDuration((dist ?? 0) / SIM_SPEED)}
            </p>
          ) : (
            <p className="font-hand text-lg text-mail-red">hmm, {name} can’t get there.</p>
          )}
          <button disabled={!previewPath} onClick={sendPending} className="btn-stamp mt-2 w-full justify-center py-2 text-base">
            {active ? `change of plans, go here` : `send ${name}!`}
          </button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <button onClick={cancel} disabled={!active} className="btn-paper justify-center py-1.5 text-sm">
          ✋ stop
        </button>
        <button onClick={returnHome} disabled={riding} className="btn-paper justify-center py-1.5 text-sm">
          ⌂ go home
        </button>
      </div>

      {client?.addObstacle && (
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
    </section>
  );
}
