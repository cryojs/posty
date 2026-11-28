import { OrbitControls } from '@react-three/drei';
import { Canvas, useThree } from '@react-three/fiber';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { worldSize } from '../../lib/grid';
import type { FloorPlan } from '../../robot/types';
import { useRobot } from '../../robot/store';
import { BRAND } from '../../brand';
import { DestinationLabelOverlay, DestinationLabelProjector, type LabelItem } from './DestinationLabels';
import { SceneContents } from './SceneContents';
import { COLORS } from './coords';

type View = 'perspective' | 'top';

function CameraRig({ plan, view }: { plan: FloorPlan; view: View }) {
  const camera = useThree((s) => s.camera);
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
  const { w, h } = worldSize(plan.grid);
  const cx = plan.grid.origin.x + w / 2;
  const cz = -(plan.grid.origin.y + h / 2);

  useEffect(() => {
    if (view === 'top') camera.position.set(cx, Math.max(w, h) * 1.05, cz + 0.01);
    // pull back far enough that the whole width fits, including the elevator at the east wall
    else camera.position.set(cx, Math.max(w * 0.7, h * 1.1), cz + Math.max(w * 0.8, h * 1.05));
    controls.current?.target.set(cx, 0, cz);
    controls.current?.update();
  }, [view, camera, cx, cz, w, h]);

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enableRotate={view === 'perspective'}
      maxPolarAngle={Math.PI / 2.15}
      minDistance={3}
      maxDistance={40}
    />
  );
}

export function MapScene({ plan }: { plan: FloorPlan }) {
  const [view, setView] = useState<View>('perspective');
  const clickMode = useRobot((s) => s.clickMode);
  const labels = useRef(new Map<string, HTMLElement>());
  const client = useRobot((s) => s.client);
  // rooms are clickable labels; elevators on this floor get a passive label
  const labelItems: LabelItem[] = [
    ...plan.destinations,
    ...(client?.getBuilding().elevators ?? [])
      .filter((e) => e.doors[plan.floor])
      .map((e) => ({ id: e.id, name: `▲▼ ${e.name}`, position: e.doors[plan.floor], passive: true })),
  ];

  return (
    <div className="relative h-full w-full">
      <Canvas flat shadows dpr={[1, 2]} camera={{ fov: 45, near: 0.1, far: 200 }}>
        <color attach="background" args={[COLORS.background]} />
        <fog attach="fog" args={[COLORS.background, 28, 60]} />
        <CameraRig plan={plan} view={view} />
        <SceneContents plan={plan} />
        <DestinationLabelProjector destinations={labelItems} labels={labels} />
      </Canvas>
      <DestinationLabelOverlay destinations={labelItems} labels={labels} />

      <div className="pointer-events-none absolute left-3 top-3 flex flex-col items-start gap-2">
        <div className="pointer-events-auto flex overflow-hidden rounded-[9px_12px_8px_11px] border-2 border-ink bg-card text-sm shadow-[2px_2px_0_var(--color-ink)]">
          {(['perspective', 'top'] as const).map((v) => (
            <button
              key={v}
              onClick={() => setView(v)}
              className={`px-3 py-1 font-semibold ${view === v ? 'bg-ink text-card' : 'text-ink hover:bg-marker'}`}
            >
              {v === 'top' ? 'bird’s eye' : '3D'}
            </button>
          ))}
        </div>
        <span className="-rotate-2 rounded-[4px_7px_5px_6px] border-[2.5px] border-mail-blue bg-card px-2 py-0.5 font-mono text-sm font-bold uppercase tracking-wider text-mail-blue">
          floor {plan.floor}
        </span>
        <p className="font-hand text-xl leading-tight text-ink-soft">
          {clickMode === 'obstacle'
            ? 'click the floor to drop a box in the way'
            : `click anywhere on the floor (or a room) to send ${BRAND.name.toLowerCase()}`}
        </p>
      </div>

      {/* legend, like the key on a hand-drawn map */}
      <div className="pointer-events-none absolute bottom-3 left-3 hidden -rotate-1 rounded-sm bg-card/90 px-3 py-2 font-hand text-lg leading-snug text-ink shadow-[1px_2px_0_rgba(31,42,68,.25)] sm:block">
        <div className="flex items-center gap-2">
          <span className="inline-block h-0.5 w-6 bg-mail-red" /> where it’s going
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-block w-6 border-t-2 border-dashed border-mail-blue" /> the plan (not sent yet)
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-block h-3 w-3 bg-[#e8913a]" /> stuff in the way
        </div>
      </div>
    </div>
  );
}
