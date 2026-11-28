import { useFrame, useThree } from '@react-three/fiber';
import { type RefObject, useRef } from 'react';
import * as THREE from 'three';
import { useRobot } from '../../robot/store';
import type { Destination } from '../../robot/types';
import { toScene } from './coords';

export type LabelRefs = RefObject<Map<string, HTMLElement>>;

/** A text label pinned to a spot on the map. `passive` labels (e.g. elevators) are not clickable goals. */
export type LabelItem = Pick<Destination, 'id' | 'name' | 'position'> & { passive?: boolean };

const LABEL_HEIGHT = 1.35;

/**
 * Lives inside the <Canvas>: each frame, projects destination points to screen
 * space and moves the matching DOM labels (rendered by <DestinationLabelOverlay>).
 * Plain DOM instead of drei <Html> avoids one React root per label.
 */
export function DestinationLabelProjector({ destinations, labels }: { destinations: LabelItem[]; labels: LabelRefs }) {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const v = useRef(new THREE.Vector3());

  useFrame(() => {
    for (const d of destinations) {
      const el = labels.current?.get(d.id);
      if (!el) continue;
      const [x, , z] = toScene(d.position);
      v.current.set(x, LABEL_HEIGHT, z).project(camera);
      const behind = v.current.z > 1;
      el.style.visibility = behind ? 'hidden' : 'visible';
      el.style.transform = `translate(-50%, -50%) translate(${((v.current.x + 1) / 2) * size.width}px, ${((1 - v.current.y) / 2) * size.height}px)`;
    }
  });

  return (
    <>
      {destinations.filter((d) => !d.passive).map((d) => (
        <mesh key={d.id} position={toScene(d.position, 0.01)} rotation-x={-Math.PI / 2}>
          <circleGeometry args={[0.12, 24]} />
          <meshBasicMaterial color="#d64534" transparent opacity={0.55} />
        </mesh>
      ))}
    </>
  );
}

/** DOM side: absolutely positioned buttons over the canvas. */
export function DestinationLabelOverlay({ destinations, labels }: { destinations: LabelItem[]; labels: LabelRefs }) {
  const pickGoal = useRobot((s) => s.pickGoal);
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {destinations.map((d) =>
        d.passive ? (
          <span
            key={d.id}
            ref={(el) => {
              if (el) labels.current?.set(d.id, el);
              else labels.current?.delete(d.id);
            }}
            style={{ visibility: 'hidden' }}
            className="absolute left-0 top-0 whitespace-nowrap rounded-[4px_6px_5px_5px] border-2 border-ink bg-card px-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-ink"
          >
            {d.name}
          </span>
        ) : (
        <button
          key={d.id}
          ref={(el) => {
            if (el) labels.current?.set(d.id, el);
            else labels.current?.delete(d.id);
          }}
          onClick={() => pickGoal({ position: d.position, label: d.name })}
          style={{ visibility: 'hidden' }}
          title={`Send ${d.name}`}
          className="pointer-events-auto absolute left-0 top-0 whitespace-nowrap rounded-[10px_14px_9px_13px] border-2 border-ink bg-card px-2 pb-0.5 font-hand text-lg leading-tight text-ink shadow-[2px_2px_0_var(--color-ink)] transition-colors hover:bg-marker"
        >
          {d.name}
        </button>
        ),
      )}
    </div>
  );
}
