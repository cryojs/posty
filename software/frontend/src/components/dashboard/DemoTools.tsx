import { BRAND } from '../../brand';
import { useShallow } from 'zustand/react/shallow';
import { useRobot } from '../../robot/store';

/** Simulator-only toys for the public demo, folded away so they don't crowd the real controls. */
export function DemoTools() {
  const { client, demo, simSpeed, setSimSpeed, clickMode, setClickMode, boxes } = useRobot(
    useShallow((s) => ({
      client: s.client,
      demo: s.demo,
      simSpeed: s.simSpeed,
      setSimSpeed: s.setSimSpeed,
      clickMode: s.clickMode,
      setClickMode: s.setClickMode,
      boxes: s.snapshot?.obstacles.length ?? 0,
    })),
  );
  if (!demo || !client?.isSimulated) return null;
  return (
    <details className="cr-card group px-3 py-2">
      <summary className="cr-title cursor-pointer list-none !text-base text-ink-soft hover:!text-mail-blue">
        <span className="inline-block text-sm text-ink-soft transition-transform group-open:rotate-90">▸</span> demo toys
      </summary>
      <div className="mt-2 space-y-2 pb-1">
        {client.setTimeScale && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm text-ink">sim speed</span>
            <div className="cr-seg text-sm">
              {[1, 3, 10].map((x) => (
                <button key={x} onClick={() => setSimSpeed(x)} aria-pressed={simSpeed === x}>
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
