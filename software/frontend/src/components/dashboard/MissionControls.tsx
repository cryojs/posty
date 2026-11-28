import { BRAND } from '../../brand';
import { previewDistance, useRobot } from '../../robot/store';
import type { FloorPlan } from '../../robot/types';
import { fmtDuration, fmtMeters } from './format';

const SIM_SPEED = 0.6;

export function MissionControls({ plan }: { plan: FloorPlan }) {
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
    returnHome,
    setClickMode,
  } = useRobot();
  const status = snapshot?.status;
  const active = status === 'navigating' || status === 'blocked';
  const dist = previewDistance(previewPath);
  const name = BRAND.name.toLowerCase();

  return (
    <section className="space-y-3">
      <div>
        <h3 className="font-hand text-2xl leading-none text-ink">where to?</h3>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {plan.destinations.map((d, i) => {
            const selected = pendingGoal?.label === d.name;
            return (
              <button
                key={d.id}
                onClick={() => pickGoal({ position: d.position, label: d.name })}
                style={{ rotate: `${[-1.5, 1, -0.5, 1.5, -1][i % 5]}deg` }}
                className={`rounded-[8px_11px_7px_10px] border-2 border-ink px-2.5 py-0.5 text-sm font-semibold transition ${
                  selected ? 'bg-marker shadow-[2px_2px_0_var(--color-ink)]' : 'bg-card hover:bg-marker/60'
                }`}
              >
                {d.name}
              </button>
            );
          })}
        </div>
      </div>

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
          {previewPath ? (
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
        <button onClick={returnHome} className="btn-paper justify-center py-1.5 text-sm">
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
