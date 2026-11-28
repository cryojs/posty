import { BRAND } from '../../brand';
import { useRobot } from '../../robot/store';

/** Simulator-only toys for the public demo, folded away so they don't crowd the real controls. */
export function DemoTools() {
  const { client, demo, simSpeed, setSimSpeed, clickMode, setClickMode, snapshot } = useRobot();
  if (!demo || !client?.isSimulated) return null;
  const boxes = snapshot?.obstacles.length ?? 0;
  return (
    <details className="group rounded-[7px_10px_6px_9px] border-[1.5px] border-dashed border-ink/40 px-3 py-1.5">
      <summary className="cursor-pointer list-none font-hand text-xl text-ink-soft group-open:text-ink">
        <span className="inline-block transition-transform group-open:rotate-90">▸</span> demo toys
      </summary>
      <div className="mt-2 space-y-2 pb-1">
        {client.setTimeScale && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm text-ink">sim speed</span>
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
        {client.addObstacle && (
          <div className="flex items-center justify-between">
            <label className="flex cursor-pointer items-center gap-2 text-sm text-ink">
              <input
                type="checkbox"
                checked={clickMode === 'obstacle'}
                onChange={(e) => setClickMode(e.target.checked ? 'obstacle' : 'navigate')}
                className="h-4 w-4 accent-mail-red"
              />
              clicks drop boxes in {BRAND.name.toLowerCase()}'s way
            </label>
            {boxes > 0 && (
              <button onClick={() => client.clearObstacles?.()} className="text-sm text-ink-soft hover:text-mail-red">
                tidy up ({boxes})
              </button>
            )}
          </div>
        )}
      </div>
    </details>
  );
}
