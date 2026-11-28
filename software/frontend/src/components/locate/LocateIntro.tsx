import { Line, useTexture } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { type RefObject, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { Line2 } from 'three-stdlib';
import { BRAND } from '../../brand';
import { worldSize } from '../../lib/grid';
import { useRobot } from '../../robot/store';
import type { FloorPlan } from '../../robot/types';
import { FOLLOW_OFFSET } from '../map/MapScene';
import { isLargeMap } from '../map/SceneContents';
import { COLORS, toScene } from '../map/coords';
import { GlobeLights, OrigamiGlobe, PEEK, SPACE, latLonToVec, placeGlobeCamera } from './OrigamiGlobe';
import { type Station, STATIONS, closestStation } from './stations';

/**
 * The order transition: the landing page's paper globe spins, finds you, swings to the
 * closest station, and dives through the "atmosphere" onto that station's floor plan,
 * ending exactly where the control room's 3D camera starts so the fade-out is seamless.
 *
 * Location never leaves the browser; if it's denied or slow we fly to the station anyway.
 */

type Phase = 'spin' | 'toUser' | 'toStation' | 'hold' | 'dive' | 'reveal' | 'done';

interface Timeline {
  phase: Phase;
  /** when the current phase started (s) */
  at: number;
  /** camera on the globe, as lat/lon while spinning, then as a direction */
  lat: number;
  lon: number;
  dir: THREE.Vector3;
  distance: number;
  lift: number;
  fromLat: number;
  fromLon: number;
  fromDistance: number;
  fromLift: number;
  /** spin speed in degrees of longitude per second, carried into the slow-down */
  spin: number;
  user: { lat: number; lon: number; found: boolean } | null;
  station: Station;
  km: number;
  userAt: number | null;
  stationAt: number | null;
  arc: number;
  /** 0 = space, 1 = paper */
  paper: number;
  globe: number;
  plan: number;
  planStart: number | null;
  fade: number;
  skip: boolean;
  /** the clock waits for the globe to be drawn, so it starts in the landing page's pose */
  started: boolean;
}

const PLAN_TIME = 2.4;
const NEAR_KM = 1;
const PAPER = new THREE.Color(COLORS.background);
const SPACE_COLOR = new THREE.Color(SPACE);

const now = () => performance.now() / 1000;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const easeOutBack = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2);

function prefersReducedMotion() {
  return typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function newTimeline(): Timeline {
  return {
    phase: 'spin',
    at: now(),
    lat: PEEK.lat,
    lon: PEEK.lon,
    dir: latLonToVec(PEEK.lat, PEEK.lon),
    distance: PEEK.distance,
    lift: PEEK.lift,
    fromLat: PEEK.lat,
    fromLon: PEEK.lon,
    fromDistance: PEEK.distance,
    fromLift: PEEK.lift,
    spin: 0,
    user: null,
    station: STATIONS[0],
    km: 0,
    userAt: null,
    stationAt: null,
    arc: 0,
    paper: 0,
    globe: 1,
    plan: 0,
    planStart: null,
    fade: 1,
    skip: false,
    started: false,
  };
}

const userDir = (T: Timeline) => latLonToVec(T.user!.lat, T.user!.lon);
const stationDir = (T: Timeline) => latLonToVec(T.station.lat, T.station.lon);
const isNear = (T: Timeline) => !T.user?.found || T.km < NEAR_KM;

/** Advance the whole sequence by one frame. */
function step(T: Timeline, t: number, dt: number, ready: boolean) {
  if (!T.started && !T.skip) {
    T.at = t;
    return;
  }
  const age = t - T.at;
  const go = (p: Phase) => {
    T.phase = p;
    T.at = t;
    T.fromLat = T.lat;
    T.fromLon = T.lon;
    T.fromDistance = T.distance;
    T.fromLift = T.lift;
  };

  if (T.skip && ready && T.phase !== 'reveal' && T.phase !== 'done') {
    T.paper = 1;
    T.globe = 0;
    T.plan = 1;
    T.planStart = t - PLAN_TIME;
    go('reveal');
    return;
  }

  switch (T.phase) {
    case 'spin': {
      // whip round, then idle-spin until we know where you are
      const target = age < 1.3 || T.user ? 290 : 70;
      T.spin += (target - T.spin) * (1 - Math.exp(-dt * (age < 1.3 ? 5 : 2)));
      T.lon += T.spin * dt;
      const e = easeInOut(clamp01(age / 1.4));
      T.distance = PEEK.distance + (2.7 - PEEK.distance) * e;
      T.lift = PEEK.lift * (1 - e);
      T.dir = latLonToVec(T.lat, T.lon, 1, T.dir);
      if (age >= 1.3 && T.user) go('toUser');
      break;
    }
    case 'toUser': {
      // keep turning the same way and coast to a stop over the user (a Hermite curve
      // that starts at the current spin speed, so there's no lurch)
      const D = 1.4;
      const m0 = T.spin * D;
      let delta = (((T.user!.lon - T.fromLon) % 360) + 360) % 360;
      while (delta < m0 / 2.5) delta += 360;
      const p = clamp01(age / D);
      const h = (p ** 3 - 2 * p ** 2 + p) * m0 + (-2 * p ** 3 + 3 * p ** 2) * delta;
      T.lon = T.fromLon + h;
      T.lat = T.fromLat + (T.user!.lat - T.fromLat) * easeInOut(p);
      T.distance = T.fromDistance + (2.5 - T.fromDistance) * easeInOut(p);
      T.lift = 0;
      T.dir = latLonToVec(T.lat, T.lon, 1, T.dir);
      if (p >= 1) {
        T.spin = 0;
        T.userAt = t;
        go('toStation');
      }
      break;
    }
    case 'toStation': {
      // a beat on "found you", then follow the route over to the station
      const near = isNear(T);
      const beat = T.user!.found ? 0.6 : 0.1;
      const D = near ? 0.7 : 1.9;
      const p = clamp01((age - beat) / D);
      const a = userDir(T);
      const b = stationDir(T);
      if (T.stationAt == null && (near ? age >= beat : p > 0.8)) T.stationAt = t;
      if (!near) {
        const angle = a.angleTo(b);
        const e = easeInOut(p);
        const q = new THREE.Quaternion().setFromUnitVectors(a, b);
        T.dir.copy(a).applyQuaternion(new THREE.Quaternion().slerp(q, e));
        T.distance = T.fromDistance + Math.sin(Math.PI * p) * Math.min(1, angle / 1.2) * 0.9;
        T.arc = clamp01(p * 1.25);
      } else {
        T.dir.copy(b);
      }
      if (p >= 1) go('hold');
      break;
    }
    case 'hold':
      if (ready && age > 0.5) go('dive');
      break;
    case 'dive': {
      // straight down onto the station; the sky turns to paper on the way
      const D = 1.9;
      const p = clamp01(age / D);
      T.dir.copy(stationDir(T));
      T.distance = 1 + (T.fromDistance - 1) * (0.03 / (T.fromDistance - 1)) ** smooth(0, 1, p);
      T.lift = 0;
      T.paper = smooth(0.3, 0.85, p);
      T.globe = 1 - smooth(0.7, 0.95, p);
      T.plan = smooth(0.62, 0.88, p);
      if (p >= 0.62 && T.planStart == null) T.planStart = t;
      if (T.planStart != null && t - T.planStart >= PLAN_TIME) go('reveal');
      break;
    }
    case 'reveal': {
      T.fade = 1 - smooth(0, 0.6, age);
      if (age >= 0.6) T.phase = 'done';
      break;
    }
  }
}

/* ───────────────────────── globe canvas ───────────────────────── */

function GlobeRig({ T }: { T: Timeline }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  useFrame(() => placeGlobeCamera(camera, T.dir, T.distance, T.lift));
  return null;
}

const PIN_UP = new THREE.Vector3(0, 1, 0);

/** A map pin standing on the globe at lat/lon. It pops in at `born` and keeps a steady size on screen. */
function Pin({
  T,
  lat,
  lon,
  born,
  color,
  tag,
  ping,
}: {
  T: Timeline;
  lat: number;
  lon: number;
  born: (T: Timeline) => number | null;
  color: string;
  /** label in the DOM, moved to sit above the pin */
  tag: RefObject<HTMLDivElement | null>;
  ping?: boolean;
}) {
  const group = useRef<THREE.Group>(null);
  const ring = useRef<THREE.Mesh>(null);
  const head = useRef<THREE.Mesh>(null);
  const size = useThree((s) => s.size);
  const screen = useMemo(() => new THREE.Vector3(), []);
  const normal = useMemo(() => latLonToVec(lat, lon), [lat, lon]);
  const quat = useMemo(() => new THREE.Quaternion().setFromUnitVectors(PIN_UP, normal), [normal]);
  const camDir = useMemo(() => new THREE.Vector3(), []);

  useFrame(({ camera }) => {
    const g = group.current;
    if (!g) return;
    const b = born(T);
    const t = now();
    const pop = b == null ? 0 : easeOutBack(clamp01((t - b) / 0.45));
    const alt = T.distance - 1;
    const s = 0.07 * Math.min(1, Math.max(0.012, alt / 1.5)) * pop;
    g.scale.setScalar(Math.max(s, 1e-6));
    g.visible = pop > 0;
    if (ring.current) {
      const k = ((t - (b ?? t)) % 1.4) / 1.4;
      ring.current.scale.setScalar(0.6 + k * 2.4);
      (ring.current.material as THREE.MeshBasicMaterial).opacity = (1 - k) * 0.8;
    }
    if (tag.current && head.current) {
      camDir.copy(camera.position).normalize();
      const facing = camDir.dot(normal) > 0.25;
      tag.current.style.opacity = pop > 0.5 && facing && T.phase !== 'dive' && T.phase !== 'reveal' ? '1' : '0';
      head.current.getWorldPosition(screen).project(camera);
      const x = ((screen.x + 1) / 2) * size.width;
      const y = ((1 - screen.y) / 2) * size.height;
      tag.current.style.transform = `translate(${x}px, ${y}px) translate(-50%, -140%)`;
    }
  });

  return (
    <group ref={group} position={normal} quaternion={quat} visible={false}>
      {/* head and needle */}
      <mesh ref={head} position={[0, 1.15, 0]}>
        <sphereGeometry args={[0.32, 16, 12]} />
        <meshStandardMaterial color={color} roughness={0.6} />
      </mesh>
      <mesh position={[0, 0.5, 0]} rotation={[Math.PI, 0, 0]}>
        <coneGeometry args={[0.14, 1, 10]} />
        <meshStandardMaterial color={COLORS.ink} roughness={0.8} />
      </mesh>
      {ping && (
        <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
          <ringGeometry args={[0.35, 0.5, 32]} />
          <meshBasicMaterial color={color} transparent depthWrite={false} side={THREE.DoubleSide} />
        </mesh>
      )}
    </group>
  );
}

/** Dashed route from you to the station, drawn as the camera follows it. */
function RouteArc({ T }: { T: Timeline }) {
  const line = useRef<Line2>(null);
  const N = 72;
  const pts = useMemo(() => {
    const a = userDir(T);
    const b = stationDir(T);
    const q = new THREE.Quaternion().setFromUnitVectors(a, b);
    const angle = a.angleTo(b);
    const out: THREE.Vector3[] = [];
    for (let i = 0; i <= N; i++) {
      const f = i / N;
      const v = a.clone().applyQuaternion(new THREE.Quaternion().slerp(q, f));
      out.push(v.setLength(1.012 + Math.sin(Math.PI * f) * Math.min(0.25, angle * 0.15)));
    }
    return out;
  }, [T]);

  useFrame(() => {
    const l = line.current;
    if (!l) return;
    const n = Math.max(2, Math.round(T.arc * N) + 1);
    const flat: number[] = [];
    for (let i = 0; i < n; i++) flat.push(pts[i].x, pts[i].y, pts[i].z);
    l.geometry.setPositions(flat);
    l.computeLineDistances();
    l.visible = T.arc > 0;
  });

  return <Line ref={line} points={pts.slice(0, 2)} color={COLORS.red} lineWidth={3} dashed dashSize={0.035} gapSize={0.025} />;
}

const TAG =
  'pointer-events-none absolute left-0 top-0 whitespace-nowrap rounded-[4px_6px_5px_7px] border-2 border-ink bg-card px-2 font-hand text-xl leading-tight text-ink shadow-[2px_2px_0_var(--color-ink)] transition-opacity duration-300';

function GlobeStage({ T, located }: { T: Timeline; located: boolean }) {
  const youTag = useRef<HTMLDivElement>(null);
  const stationTag = useRef<HTMLDivElement>(null);
  return (
    <>
      <Canvas flat dpr={[1, 2]} gl={{ alpha: true, antialias: true }} camera={{ fov: PEEK.fov }}>
        <GlobeRig T={T} />
        <GlobeLights />
        <Suspense fallback={null}>
          <OrigamiGlobe onReady={() => {
            T.started = true;
          }} />
        </Suspense>
        {located && T.user && (
          <>
            {T.user.found && <Pin T={T} lat={T.user.lat} lon={T.user.lon} born={(t) => t.userAt} color="#ffe36e" tag={youTag} ping />}
            {T.user.found && !isNear(T) && <RouteArc T={T} />}
            <Pin T={T} lat={T.station.lat} lon={T.station.lon} born={(t) => t.stationAt} color={COLORS.red} tag={stationTag} />
          </>
        )}
      </Canvas>
      <div ref={youTag} className={TAG} style={{ opacity: 0 }}>
        you
      </div>
      <div ref={stationTag} className={TAG} style={{ opacity: 0 }}>
        {T.station.name}
      </div>
    </>
  );
}

/* ───────────────────────── floor-plan canvas ───────────────────────── */

function PlanImage({ plan, url }: { plan: FloorPlan; url: string }) {
  const tex = useTexture(url);
  useLayoutEffect(() => {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    tex.needsUpdate = true;
  }, [tex]);
  const { w, h } = worldSize(plan.grid);
  return (
    <mesh rotation-x={-Math.PI / 2} position={[plan.grid.origin.x + w / 2, 0.002, -(plan.grid.origin.y + h / 2)]}>
      <planeGeometry args={[w, h]} />
      <meshBasicMaterial map={tex} toneMapped={false} />
    </mesh>
  );
}

/**
 * Top-down over the station with north up (matching the globe), then down and round
 * to the control room's follow camera behind the robot.
 */
function PlanRig({ T, plan }: { T: Timeline; plan: FloorPlan }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const scene = useThree((s) => s.scene);
  const size = useThree((s) => s.size);
  const { w, h } = worldSize(plan.grid);

  const path = useMemo(() => {
    const k = isLargeMap(plan) ? 1 : 0.9;
    const end = FOLLOW_OFFSET.clone().multiplyScalar(k);
    const r1 = end.length();
    const phi1 = Math.acos(end.y / r1);
    const theta1 = Math.atan2(end.x, end.z);
    // compass north in the map frame, then in the scene (x, -y)
    const a = (T.station.mapXBearing * Math.PI) / 180;
    const theta0 = Math.atan2(-Math.cos(a), Math.sin(a));
    let dTheta = theta1 - theta0;
    dTheta = Math.atan2(Math.sin(dTheta), Math.cos(dTheta));
    const fit = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * Math.min(1, size.width / Math.max(1, size.height));
    const r0 = Math.max(w, h) / 0.3 / fit;
    return { r0, r1, phi1, theta0, dTheta };
  }, [plan, T, camera, size, w, h]);

  const target = useMemo(() => new THREE.Vector3(), []);
  const sph = useMemo(() => new THREE.Spherical(), []);

  useFrame(() => {
    const pose = useRobot.getState().snapshot?.pose ?? plan.dock;
    const [x, , z] = toScene(pose);
    target.set(x, 0, z);
    const q = T.planStart == null ? 0 : clamp01((now() - T.planStart) / PLAN_TIME);
    const { r0, r1, phi1, theta0, dTheta } = path;
    const r = r0 * (r1 / r0) ** smooth(0, 1, q);
    sph.set(r, Math.max(0.002, phi1 * smooth(0.4, 1, q)), theta0 + dTheta * smooth(0.35, 1, q));
    camera.position.setFromSpherical(sph).add(target);
    camera.up.set(0, 1, 0);
    camera.lookAt(target);
    camera.near = Math.max(0.1, r * 0.005);
    camera.far = Math.max(r * 3, 200, Math.max(w, h) * 4);
    camera.updateProjectionMatrix();
    if (scene.fog instanceof THREE.Fog) {
      // same fog rule as the control room's camera
      scene.fog.near = r * 2 + 10;
      scene.fog.far = r * 4 + 40;
    }
  });
  return null;
}

function PlanStage({ T, plan }: { T: Timeline; plan: FloorPlan }) {
  return (
    <Canvas flat dpr={[1, 2]} camera={{ fov: 45, near: 0.1, far: 2000 }}>
      <color attach="background" args={[COLORS.background]} />
      <fog attach="fog" args={[COLORS.background, 30, 80]} />
      <PlanRig T={T} plan={plan} />
      {plan.planImage && (
        <Suspense fallback={null}>
          <PlanImage plan={plan} url={plan.planImage} />
        </Suspense>
      )}
    </Canvas>
  );
}

/* ───────────────────────── overlay ───────────────────────── */

/** Paper stars, scattered once. */
function Stars() {
  const stars = useMemo(
    () =>
      Array.from({ length: 70 }, (_, i) => ({
        x: (Math.sin(i * 91.7) * 0.5 + 0.5) * 100,
        y: (Math.sin(i * 47.3 + 1) * 0.5 + 0.5) * 100,
        s: 0.25 + ((Math.sin(i * 13.1) * 0.5 + 0.5) ** 2) * 0.6,
      })),
    [],
  );
  return (
    <svg className="absolute inset-0 h-full w-full" preserveAspectRatio="none" viewBox="0 0 100 100" aria-hidden>
      {stars.map((s, i) => (
        <circle key={i} cx={s.x} cy={s.y} r={s.s * 0.18} fill={COLORS.robot} opacity={0.5 + s.s * 0.6} />
      ))}
    </svg>
  );
}

function caption(phase: Phase, T: Timeline, ready: boolean): string {
  const name = BRAND.short;
  switch (phase) {
    case 'spin':
      return 'finding you…';
    case 'toUser':
      return T.user?.found ? 'finding you…' : "couldn't find you, so let's head to the station";
    case 'toStation':
    case 'hold':
      if (!ready && phase === 'hold') return `calling ${name}…`;
      if (!T.user?.found) return `${name} lives at ${T.station.name}`;
      return isNear(T)
        ? `found you! ${name} is right here at ${T.station.name}`
        : `found you! closest station: ${T.station.name} · ${T.km < 100 ? T.km.toFixed(1) : Math.round(T.km).toLocaleString()} km`;
    case 'dive':
      return 'zooming in…';
    default:
      return '';
  }
}

export function LocateIntro({
  ready,
  plan,
  target,
  onDone,
}: {
  /** hold before the dive until the robot (and its map) is connected */
  ready: boolean;
  plan: FloorPlan | undefined;
  /** the control room's map panel, so the last frame lines up with it exactly */
  target: RefObject<HTMLElement | null>;
  onDone: () => void;
}) {
  const T = useRef<Timeline>(null as unknown as Timeline);
  T.current ??= newTimeline();
  const [phase, setPhase] = useState<Phase>('spin');
  const [located, setLocated] = useState(false);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const stars = useRef<HTMLDivElement>(null);
  const globe = useRef<HTMLDivElement>(null);
  const planWrap = useRef<HTMLDivElement>(null);
  const readyRef = useRef(ready && !!plan);
  readyRef.current = ready && !!plan;
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  // find the user (stays in the browser), then the closest station
  useEffect(() => {
    const tl = T.current;
    const settle = (lat: number, lon: number, found: boolean) => {
      if (tl.user) return;
      const c = closestStation(lat, lon);
      tl.user = { lat, lon, found };
      tl.station = c.station;
      tl.km = found ? c.km : 0;
      setLocated(true);
    };
    const fallback = () => settle(STATIONS[0].lat, STATIONS[0].lon, false);
    if (prefersReducedMotion()) {
      tl.skip = true;
      fallback();
      return;
    }
    const timer = setTimeout(fallback, 9000);
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (p) => settle(p.coords.latitude, p.coords.longitude, true),
        fallback,
        { enableHighAccuracy: false, timeout: 8000, maximumAge: 10 * 60 * 1000 },
      );
    } else fallback();
    return () => clearTimeout(timer);
  }, []);

  // one clock drives everything; DOM fades are written directly so React only re-renders on phase changes
  useEffect(() => {
    const tl = T.current;
    let last = now();
    let raf = 0;
    const mix = new THREE.Color();
    const loop = () => {
      const t = now();
      step(tl, t, Math.min(0.05, t - last), readyRef.current);
      last = t;
      if (root.current) {
        root.current.style.backgroundColor = mix.copy(SPACE_COLOR).lerp(PAPER, tl.paper).getStyle();
        root.current.style.opacity = String(tl.fade);
        root.current.dataset.paper = tl.paper > 0.5 ? '1' : '0';
      }
      if (stars.current) stars.current.style.opacity = String(1 - tl.paper);
      if (globe.current) globe.current.style.opacity = String(tl.globe);
      if (planWrap.current) planWrap.current.style.opacity = String(tl.plan);
      setPhase(tl.phase);
      if (tl.phase === 'done') {
        onDoneRef.current();
        return;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  // line the floor-plan stage up with the real map panel underneath
  const planMounted = !!plan && ready && (phase === 'hold' || phase === 'dive' || phase === 'reveal');
  useLayoutEffect(() => {
    if (!planMounted) return;
    const measure = () => setRect(target.current?.getBoundingClientRect() ?? null);
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [planMounted, target]);

  const skip = () => {
    T.current.skip = true;
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        T.current.skip = true;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (phase === 'done') return null;
  const text = caption(phase, T.current, ready && !!plan);

  return (
    <div
      ref={root}
      onClick={skip}
      role="status"
      aria-label={`Finding the closest ${BRAND.name} station`}
      className="group fixed inset-0 z-[100] cursor-pointer overflow-hidden"
      style={{ backgroundColor: SPACE }}
      data-paper="0"
    >
      <div ref={stars} className="absolute inset-0">
        <Stars />
      </div>

      {planMounted && (
        <div
          ref={planWrap}
          className="absolute"
          style={{
            opacity: 0,
            ...(rect ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height } : { inset: 0 }),
          }}
        >
          <PlanStage T={T.current} plan={plan!} />
        </div>
      )}

      <div ref={globe} className="absolute inset-0">
        <GlobeStage T={T.current} located={located} />
      </div>

      <p
        key={text}
        aria-live="polite"
        className="fade-up absolute inset-x-4 bottom-[12%] text-center font-hand text-3xl text-card transition-colors [text-shadow:0_2px_8px_rgba(18,26,44,.9)] group-data-[paper=1]:text-ink group-data-[paper=1]:[text-shadow:none] sm:text-4xl"
      >
        {text}
      </p>
      <p className="absolute inset-x-0 bottom-5 text-center font-hand text-lg text-card/60 group-data-[paper=1]:text-ink-faint">
        (click anywhere to skip)
      </p>
    </div>
  );
}
