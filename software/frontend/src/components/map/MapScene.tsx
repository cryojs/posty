import { MapControls } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { MAP_COPY, currentMap, switchMap } from '../../data/maps';
import { worldSize } from '../../lib/grid';
import { moveInput } from '../../lib/heldKeys';
import { LocateIcon, RedoIcon } from '../icons';
import type { FloorPlan } from '../../robot/types';
import { type Layers, useRobot } from '../../robot/store';
import { BRAND } from '../../brand';
import { Battery } from '../dashboard/Battery';
import { DestinationLabelOverlay, DestinationLabelProjector, type LabelItem } from './DestinationLabels';
import { Map2D } from './Map2D';
import { SceneContents, isLargeMap } from './SceneContents';
import { COLORS, toScene } from './coords';

/** where the camera starts relative to the robot (meters): behind-left and up */
export const FOLLOW_OFFSET = new THREE.Vector3(-7, 9, 8);

/** Navigation camera, Google-Maps style: tilt (radians off straight down), zoom, and how far ahead to look. */
const NAV_TILT = 1.0;
const NAV_DISTANCE = 11;
/** look-ahead as a fraction of camera distance, which puts the robot in the lower part of the screen */
const NAV_LEAD = 0.3;

/** signed shortest turn from b to a */
function angleDiff(a: number, b: number): number {
  const d = a - b;
  return Math.atan2(Math.sin(d), Math.cos(d));
}

/**
 * 3D camera. While `follow` is on it slides along with the robot, keeping
 * whatever angle and zoom you've chosen. Left-drag pans (and stops following,
 * so you can go look anywhere), right-drag rotates, scroll zooms.
 *
 * While the robot is navigating, following works like turn-by-turn navigation:
 * the camera swings round behind the robot so the view faces where it's heading,
 * tilts toward the horizon, and looks a little ahead so the robot sits low on
 * the screen with the road in front of it. Zoom and tilt stay yours to adjust;
 * rotating the view yourself stops following, same as panning.
 *
 * Fog backs off as you zoom out so the far end of the building stays visible.
 */
function FollowCamera({ plan }: { plan: FloorPlan }) {
  const camera = useThree((s) => s.camera);
  const scene = useThree((s) => s.scene);
  const controls = useRef<ComponentRef<typeof MapControls>>(null);
  const { w, h } = worldSize(plan.grid);
  const delta = useRef(new THREE.Vector3());
  const fwd = useRef(new THREE.Vector3());
  const right = useRef(new THREE.Vector3());
  const offset = useRef(new THREE.Vector3());
  const sph = useRef(new THREE.Spherical());
  /** where we last put the target and heading; if they change any other way, the user moved the view */
  const expected = useRef(new THREE.Vector3());
  const expectedAz = useRef(0);
  /** true while our own controls.update() is running, so its change event isn't mistaken for the user */
  const ours = useRef(false);
  /** smoothed robot position the camera hangs off, and the current look-ahead (meters) */
  const anchor = useRef(new THREE.Vector3());
  const lead = useRef(0);
  /** heading-up navigation mode was on last frame */
  const navLock = useRef(false);
  /** easing tilt and zoom into the navigation view; ends once there, so you can change them after */
  const settling = useRef(false);
  /** fly-to target from a log entry, eased toward over a few frames */
  const flyTo = useRef<THREE.Vector3 | null>(null);
  const seenFocus = useRef(useRobot.getState().focus?.seq ?? 0);

  const commit = (c: NonNullable<typeof controls.current>) => {
    ours.current = true;
    c.update();
    ours.current = false;
    expected.current.copy(c.target);
    expectedAz.current = c.getAzimuthalAngle();
  };

  useEffect(() => {
    const pose = useRobot.getState().snapshot?.pose ?? plan.dock;
    const [x, , z] = toScene(pose);
    const k = isLargeMap(plan) ? 1 : 0.9;
    camera.position.set(x + FOLLOW_OFFSET.x * k, FOLLOW_OFFSET.y * k, z + FOLLOW_OFFSET.z * k);
    const c = controls.current;
    if (!c) return;
    c.target.set(x, 0, z);
    anchor.current.copy(c.target);
    lead.current = 0;
    commit(c);
    const onChange = () => {
      if (ours.current) return;
      const st = useRobot.getState();
      const panned = c.target.distanceToSquared(expected.current) > 1e-6;
      const turned = navLock.current && Math.abs(angleDiff(c.getAzimuthalAngle(), expectedAz.current)) > 0.01;
      if (st.follow && (panned || turned)) st.setFollow(false);
      expected.current.copy(c.target);
      expectedAz.current = c.getAzimuthalAngle();
    };
    c.addEventListener('change', onChange);
    return () => c.removeEventListener('change', onChange);
  }, [camera, plan]);

  useFrame((_, dt) => {
    const c = controls.current;
    if (!c) return;
    const st = useRobot.getState();
    const pose = st.snapshot?.pose;
    const status = st.snapshot?.status;
    const navFollow = st.follow && !!pose && (status === 'navigating' || status === 'blocked');
    if (navFollow && !navLock.current) settling.current = true;
    if (!navFollow) settling.current = false;
    navLock.current = navFollow;
    if (!st.follow) {
      // the next follow glides from wherever the view is now
      anchor.current.copy(c.target);
      lead.current = 0;
    }

    if (st.focus && st.focus.seq !== seenFocus.current) {
      seenFocus.current = st.focus.seq;
      const [fx, , fz] = toScene(st.focus.at);
      flyTo.current = new THREE.Vector3(fx, 0, fz);
    }
    if (st.follow) flyTo.current = null;
    if (flyTo.current) {
      const k = 1 - Math.exp(-dt * 6);
      delta.current.subVectors(flyTo.current, c.target).setY(0).multiplyScalar(k);
      c.target.add(delta.current);
      camera.position.add(delta.current);
      commit(c);
      if (c.target.distanceTo(flyTo.current) < 0.05) flyTo.current = null;
    }

    // WASD / arrows: glide over the floor (the horizontal plane) relative to the
    // camera's compass heading, so it works at any tilt, even looking straight down.
    // Speed scales with zoom so it feels the same up close and zoomed out.
    const mv = moveInput();
    if (mv.x || mv.y) {
      if (st.follow) st.setFollow(false);
      flyTo.current = null;
      const dist = camera.position.distanceTo(c.target);
      const speed = Math.max(4, dist * 0.9) * (mv.fast ? 2.5 : 1);
      const az = c.getAzimuthalAngle();
      fwd.current.set(-Math.sin(az), 0, -Math.cos(az));
      right.current.set(Math.cos(az), 0, -Math.sin(az));
      delta.current
        .copy(fwd.current)
        .multiplyScalar(mv.y * speed * dt)
        .addScaledVector(right.current, mv.x * speed * dt);
      c.target.add(delta.current);
      camera.position.add(delta.current);
      commit(c);
    } else if (st.follow && pose) {
      const [x, , z] = toScene(pose);
      const k = 1 - Math.exp(-dt * 4);
      anchor.current.x += (x - anchor.current.x) * k;
      anchor.current.z += (z - anchor.current.z) * k;

      offset.current.subVectors(camera.position, c.target);
      if (navFollow) {
        // swing round behind the robot (azimuth θ − π/2 looks along its heading),
        // and on the way in, ease to the navigation tilt and zoom
        sph.current.setFromVector3(offset.current);
        const kr = 1 - Math.exp(-dt * 2.5);
        sph.current.theta += angleDiff(pose.theta - Math.PI / 2, sph.current.theta) * kr;
        if (settling.current) {
          const navDist = NAV_DISTANCE * (isLargeMap(plan) ? 1 : 0.9);
          sph.current.phi += (NAV_TILT - sph.current.phi) * kr;
          sph.current.radius += (navDist - sph.current.radius) * kr;
          if (Math.abs(NAV_TILT - sph.current.phi) < 0.01 && Math.abs(navDist - sph.current.radius) < 0.05) settling.current = false;
        }
        offset.current.setFromSpherical(sph.current);
      }

      // look ahead along the view's own heading: it tracks the robot's while navigating,
      // and the robot stays put on screen as the view turns
      const dist = offset.current.length();
      lead.current += ((navFollow ? dist * NAV_LEAD : 0) - lead.current) * (1 - Math.exp(-dt * 2));
      const az = Math.atan2(offset.current.x, offset.current.z);
      c.target.set(anchor.current.x - Math.sin(az) * lead.current, 0, anchor.current.z - Math.cos(az) * lead.current);
      camera.position.copy(c.target).add(offset.current);
      commit(c);
    }
    if (scene.fog instanceof THREE.Fog) {
      const d = camera.position.distanceTo(c.target);
      scene.fog.near = d * 2 + 10;
      scene.fog.far = d * 4 + 40;
    }
  });

  return (
    <MapControls
      ref={controls}
      makeDefault
      enableDamping={false}
      maxPolarAngle={Math.PI / 2.15}
      minDistance={2}
      maxDistance={Math.max(40, Math.max(w, h) * 1.2)}
    />
  );
}

/** Snap back to the robot. Dark while following; turns highlighter-yellow once you've wandered off. */
function FollowButton() {
  const follow = useRobot((s) => s.follow);
  const setFollow = useRobot((s) => s.setFollow);
  return (
    <button
      onClick={() => setFollow(true)}
      title={`Follow ${BRAND.name} again (F)`}
      className={`pointer-events-auto rounded-[9px_12px_8px_11px] border-2 border-ink px-3 py-1 text-sm font-semibold shadow-[2px_2px_0_var(--color-ink)] ${
        follow ? 'bg-ink text-card' : 'bg-marker text-ink hover:-translate-y-px'
      }`}
    >
      <span className="inline-flex items-center gap-1.5">
        <LocateIcon className="text-[15px]" />
        {follow ? `following ${BRAND.name.toLowerCase()}` : `back to ${BRAND.name.toLowerCase()}`}
      </span>
    </button>
  );
}

/** Battery level, sat with the other map controls. Hidden when nothing measures it. */
function BatteryChip() {
  const level = useRobot((s) => s.snapshot?.battery);
  if (level == null) return null;
  return (
    <span className="pointer-events-auto rounded-[9px_12px_8px_11px] border-2 border-ink bg-card px-3 py-[5px] text-ink shadow-[2px_2px_0_var(--color-ink)]">
      <Battery level={level} />
    </span>
  );
}

const LAYER_COPY: Record<keyof Layers, { label: string; hint: string }> = {
  plan: { label: 'floor plan', hint: 'the architect’s drawing of the floor' },
  lidar: { label: 'lidar', hint: 'what the robot’s lidar has mapped so far, plus its live sweep' },
};

/**
 * Which map to drive on: the TMU floor plan (rooms) or Olive's lidar map. Picking one reopens
 * the page with ?map=, so the robot client starts fresh on that map. Hidden on the pretend building.
 */
function MapSwitch() {
  const current = currentMap();
  if (current === 'placeholder') return null;
  return (
    <fieldset className="space-y-1 border-b border-dashed border-ink/25 pb-2">
      <legend className="mb-1 font-mono text-[10px] font-bold uppercase tracking-widest text-ink-soft">map</legend>
      {(Object.keys(MAP_COPY) as (keyof typeof MAP_COPY)[]).map((m) => (
        <label key={m} className="flex cursor-pointer items-start gap-2 text-sm text-ink">
          <input
            type="radio"
            name="map"
            checked={current === m}
            onChange={() => switchMap(m)}
            className="mt-0.5 h-3.5 w-3.5 accent-mail-blue"
          />
          <span>
            <span className="font-semibold">{MAP_COPY[m].label}</span>
            <span className="block text-xs text-ink-soft">{MAP_COPY[m].hint}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

function Toolbar({ hasPlan }: { hasPlan: boolean }) {
  const layers = useRobot((s) => s.layers);
  const setLayer = useRobot((s) => s.setLayer);
  const resetLidar = useRobot((s) => s.resetLidar);
  const [layersOpen, setLayersOpen] = useState(false);
  const keys = (Object.keys(LAYER_COPY) as (keyof Layers)[]).filter((k) => hasPlan || k !== 'plan');
  return (
    <div className="pointer-events-auto flex flex-wrap items-center gap-2">
      <FollowButton />
      <BatteryChip />
      <div className="relative">
        <button
          onClick={() => setLayersOpen((o) => !o)}
          aria-expanded={layersOpen}
          className="rounded-[9px_12px_8px_11px] border-2 border-ink bg-card px-3 py-1 text-sm font-semibold text-ink shadow-[2px_2px_0_var(--color-ink)] hover:bg-marker"
        >
          layers ▾
        </button>
        {layersOpen && (
          <div className="absolute left-0 top-full z-10 mt-1.5 w-56 space-y-1.5 rounded-[9px_12px_8px_11px] border-2 border-ink bg-card p-2.5 shadow-[3px_3px_0_var(--color-ink)]">
            <MapSwitch />
            {keys.map((k) => (
              <label key={k} className="flex cursor-pointer items-start gap-2 text-sm text-ink">
                <input type="checkbox" checked={layers[k]} onChange={(e) => setLayer(k, e.target.checked)} className="mt-0.5 h-3.5 w-3.5 accent-mail-blue" />
                <span>
                  <span className="font-semibold">{LAYER_COPY[k].label}</span>
                  <span className="block text-xs text-ink-soft">{LAYER_COPY[k].hint}</span>
                </span>
              </label>
            ))}
            {layers.lidar && (
              <button onClick={resetLidar} className="text-sm text-ink-soft hover:text-mail-red">
                <span className="inline-flex items-center gap-1">
                  <RedoIcon className="text-[13px]" /> forget the lidar map and start over
                </span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function MapScene({ plan }: { plan: FloorPlan }) {
  const clickMode = useRobot((s) => s.clickMode);
  const poseAnchor = useRobot((s) => s.poseAnchor);
  const labels = useRef(new Map<string, HTMLElement>());
  const client = useRobot((s) => s.client);
  const large = isLargeMap(plan);
  // rooms are clickable labels; elevators on this floor get a passive label
  const labelItems: LabelItem[] = [
    ...plan.destinations,
    ...(client?.getBuilding().elevators ?? [])
      .filter((e) => e.doors[plan.floor])
      .map((e) => ({ id: e.id, name: `▲▼ ${e.name}`, position: e.doors[plan.floor], passive: true })),
  ];
  const { w, h } = worldSize(plan.grid);
  const aspect = w / h;
  const name = BRAND.name.toLowerCase();

  return (
    <div className="relative h-full w-full">
      <Canvas flat shadows dpr={[1, 2]} camera={{ fov: 45, near: 0.1, far: Math.max(200, Math.max(w, h) * 4) }}>
        <color attach="background" args={[COLORS.background]} />
        <fog attach="fog" args={[COLORS.background, 30, 80]} />
        <FollowCamera plan={plan} />
        <SceneContents plan={plan} />
        <DestinationLabelProjector destinations={labelItems} labels={labels} maxDistance={large ? 70 : Infinity} />
      </Canvas>
      <DestinationLabelOverlay destinations={labelItems} labels={labels} />

      <div className="pointer-events-none absolute left-3 right-3 top-3 flex flex-col items-start gap-2">
        <Toolbar hasPlan={!!plan.planImage} />
        {clickMode !== 'navigate' && (
          <p className="rounded-sm bg-marker px-1.5 font-hand text-xl leading-tight text-ink">
            {clickMode === 'obstacle'
              ? 'click the floor to drop a box in the way'
              : poseAnchor
                ? `now click the way ${name} is facing`
                : `click where ${name} is standing`}
          </p>
        )}
      </div>

      {/* always-on overview of the whole floor; click it to send */}
      <div
        className="absolute bottom-3 right-3 hidden overflow-hidden rounded-[6px_9px_7px_8px] border-2 border-ink bg-card shadow-[3px_3px_0_var(--color-ink)] sm:block"
        style={large ? { width: 'min(46%, 520px)', aspectRatio: `${aspect}` } : { width: 'min(30%, 260px)', aspectRatio: `${aspect}` }}
      >
        <Map2D plan={plan} mini />
      </div>
    </div>
  );
}
