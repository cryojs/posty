import { useFrame, useThree } from '@react-three/fiber';
import { type RefObject, useRef } from 'react';
import * as THREE from 'three';
import { useRobot } from '../../robot/store';
import type { Destination } from '../../robot/types';
import { DestinationPad } from './Markers';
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
export function DestinationLabelProjector({
  destinations,
  labels,
  maxDistance = Infinity,
}: {
  destinations: LabelItem[];
  labels: LabelRefs;
  /** hide labels further than this from the camera (meters), so a long building doesn't fill with text */
  maxDistance?: number;
}) {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const v = useRef(new THREE.Vector3());

  useFrame(() => {
    for (const d of destinations) {
      const el = labels.current?.get(d.id);
      if (!el) continue;
      const [x, , z] = toScene(d.position);
      v.current.set(x, LABEL_HEIGHT, z);
      const far = v.current.distanceTo(camera.position) > maxDistance;
      v.current.project(camera);
      const behind = v.current.z > 1;
      el.style.visibility = behind || far ? 'hidden' : 'visible';
      el.style.transform = `translate(-50%, -50%) translate(${((v.current.x + 1) / 2) * size.width}px, ${((1 - v.current.y) / 2) * size.height}px)`;
    }
  });

  return (
    <>
      {destinations.filter((d) => !d.passive).map((d) => (
        <DestinationPad key={d.id} position={d.position} />
      ))}
    </>
  );
}

/** DOM side: absolutely positioned buttons over the canvas. */
export function DestinationLabelOverlay({ destinations, labels }: { destinations: LabelItem[]; labels: LabelRefs }) {
  const pickGoal = useRobot((s) => s.pickGoal);
  const sendPending = useRobot((s) => s.sendPending);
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
            className="cr-tag absolute left-0 top-0 whitespace-nowrap px-1.5 text-[11px] !font-medium text-ink-soft"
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
          onPointerEnter={() => useRobot.getState().setPointer(d.position, d.name)}
          onPointerMove={() => useRobot.getState().setPointer(d.position, d.name)}
          onDoubleClick={() => void sendPending()}
          style={{ visibility: 'hidden' }}
          title={`Plan a trip to ${d.name} (double-click to send right away)`}
          className="cr-tag pointer-events-auto absolute left-0 top-0 whitespace-nowrap px-2.5 py-0.5 text-sm leading-tight transition-colors hover:!bg-marker"
        >
          {d.name}
        </button>
        ),
      )}
    </div>
  );
}
