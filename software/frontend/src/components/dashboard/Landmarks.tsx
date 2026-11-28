import { useState } from 'react';
import { BRAND } from '../../brand';
import { LANDMARK_PREFIX } from '../../robot/RosbridgeRobotClient';
import { useRobot } from '../../robot/store';

/**
 * Landmarks: named spots on the robot's own SLAM map. Drive the robot somewhere,
 * name the spot and save it; it's kept on the robot next to the map
 * (web_bridge, landmarks.json). Saved spots show on the map and in the room
 * list, and "go" sends Nav2 there.
 */
export function Landmarks() {
  const client = useRobot((s) => s.client);
  useRobot((s) => s.snapshot?.mapVersion); // redraw when the list changes
  const pickGoal = useRobot((s) => s.pickGoal);
  const setPanel = useRobot((s) => s.setPanel);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  if (!client?.addLandmark) return null;

  const plan = client.getFloorPlan();
  const marks = plan.destinations.filter((d) => d.id.startsWith(LANDMARK_PREFIX));

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const problem = client.addLandmark!(name);
    setError(problem);
    if (!problem) setName('');
  };

  return (
    <section className="space-y-2 rotate-[0.3deg] border-2 border-ink bg-card p-3 shadow-[2px_3px_0_rgba(31,42,68,.2)]">
      <div className="font-mono text-[11px] font-bold uppercase tracking-widest text-ink-soft">landmarks on the robot's map</div>
      <form onSubmit={save} className="flex gap-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={40}
          placeholder="name this spot, e.g. whiteboard"
          aria-label="Landmark name"
          className="min-w-0 flex-1 border-b-2 border-dashed border-ink bg-transparent px-1 font-hand text-xl text-ink outline-none placeholder:text-ink-faint focus:border-solid"
        />
        <button type="submit" disabled={!name.trim()} className="btn-paper shrink-0 px-2 py-1 text-sm">
          📍 save here
        </button>
      </form>
      {error && <p className="font-hand text-lg leading-tight text-mail-red">{error}</p>}
      {marks.length === 0 ? (
        <p className="font-hand text-lg leading-tight text-ink-faint">
          drive {BRAND.name.toLowerCase()} to a spot, name it and save it. name one “home” to make it the dock.
        </p>
      ) : (
        <ul className="divide-y divide-dashed divide-ink/15">
          {marks.map((d) => (
            <li key={d.id} className="flex items-center gap-2 py-1">
              <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">{d.name}</span>
              <button
                onClick={() => {
                  pickGoal({ position: d.position, floor: d.floor, label: d.name });
                  setPanel('deliver');
                }}
                className="font-hand text-lg leading-none text-mail-blue hover:underline"
              >
                go →
              </button>
              <button
                onClick={() => client.removeLandmark?.(d.id)}
                aria-label={`Forget ${d.name}`}
                className="font-hand text-lg leading-none text-ink-faint hover:text-mail-red"
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
