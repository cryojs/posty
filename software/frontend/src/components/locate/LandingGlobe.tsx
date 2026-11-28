import { Line } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { type RefObject, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { Line2 } from 'three-stdlib';
import { BRAND } from '../../brand';
import { COLORS } from '../map/coords';
import { clamp01, easeInOut, easeOutBack, now, prefersReducedMotion, smooth } from './motion';
import { latLonToVector } from '../globe/earth';
import { PaperEarth, SPACE_BACKGROUND } from '../globe/PaperEarth';
import { FLY_FOV, PEEK, peekFraming, placeGlobeCamera } from './globeCamera';
import { type Station, STATIONS, closestStation } from './stations';

/**
 * The home page's globe (Harry's PaperEarth). It idles, peeking up from the bottom like
 * PaperEarthScene's `peek` layout, until `ordering` turns on.
 * Then it turns to face the user while zooming in, swings to the closest station and
 * dives at it until the screen is plain paper, and calls `onLanded`. The control room
 * picks up from that paper frame (see PlanLanding).
 *
 * Location never leaves the browser; if it's denied or slow we fly to the station anyway.
 */

type Phase = 'idle' | 'rise' | 'toUser' | 'toStation' | 'dive' | 'landed';

interface Timeline {
  phase: Phase;
  /** when the current phase started (s) */
  at: number;
  dir: THREE.Vector3;
  distance: number;
  lift: number;
  fov: number;
  roll: number;
  from: THREE.Vector3;
  fromDistance: number;
  fromLift: number;
  fromFov: number;
  fromRoll: number;
  /** canvas size, for the landing page framing */
  width: number;
  height: number;
  user: { lat: number; lon: number; found: boolean } | null;
  station: Station;
  km: number;
  userAt: number | null;
  stationAt: number | null;
  arc: number;
  /** 0 = space, 1 = paper */
  paper: number;
  globe: number;
  skip: boolean;
}

const NEAR_KM = 1;
/** where the camera ends up while flying: close enough to fill the screen */
const FLY_DISTANCE = 2.3;
/** pins and the route stand on the paper, which is folded up to ~4% above radius 1 */
const SURFACE = 1.04;
/** stop the dive just above the paper folds and clouds */
const DIVE_ALT = 0.1;
const Y = new THREE.Vector3(0, 1, 0);

function newTimeline(): Timeline {
  const dir = latLonToVector(PEEK.lat, PEEK.lon);
  const f = peekFraming(1280, 800);
  return {
    phase: 'idle',
    at: now(),
    dir,
    distance: PEEK.distance,
    lift: f.lift,
    fov: f.fov,
    roll: PEEK.roll,
    from: dir.clone(),
    fromDistance: PEEK.distance,
    fromLift: f.lift,
    fromFov: f.fov,
    fromRoll: PEEK.roll,
    width: 1280,
    height: 800,
    user: null,
    station: STATIONS[0],
    km: 0,
    userAt: null,
    stationAt: null,
    arc: 0,
    paper: 0,
    globe: 1,
    skip: false,
  };
}

const userDir = (T: Timeline) => latLonToVector(T.user!.lat, T.user!.lon);
const stationDir = (T: Timeline) => latLonToVector(T.station.lat, T.station.lon);
const isNear = (T: Timeline) => !T.user?.found || T.km < NEAR_KM;

/** Turn a unit vector part of the way toward another along the globe's surface. */
function slerpDir(out: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, f: number) {
  const q = new THREE.Quaternion().setFromUnitVectors(a, b);
  return out.copy(a).applyQuaternion(new THREE.Quaternion().slerp(q, f));
}

/** Advance the sequence by one frame. */
function step(T: Timeline, t: number, dt: number, ordering: boolean) {
  const age = t - T.at;
  const go = (p: Phase) => {
    T.phase = p;
    T.at = t;
    T.from.copy(T.dir);
    T.fromDistance = T.distance;
    T.fromLift = T.lift;
    T.fromFov = T.fov;
    T.fromRoll = T.roll;
  };
  /** ease from where the phase started toward the flying view */
  const toFly = (e: number) => {
    T.lift = T.fromLift * (1 - e);
    T.roll = T.fromRoll * (1 - e);
    T.fov = T.fromFov + (FLY_FOV - T.fromFov) * e;
    T.distance = T.fromDistance + (FLY_DISTANCE - T.fromDistance) * e;
  };

  if (ordering && T.skip && T.phase !== 'landed') {
    T.paper = 1;
    T.globe = 0;
    go('landed');
    return;
  }

  switch (T.phase) {
    case 'idle': {
      // the landing page: turning slowly west to east, framed like PaperEarthScene's peek
      T.dir.applyAxisAngle(Y, -PEEK.spin * dt);
      const f = peekFraming(T.width, T.height);
      T.lift = f.lift;
      T.fov = f.fov;
      if (ordering) go(T.user ? 'toUser' : 'rise');
      break;
    }
    case 'rise': {
      // start coming up and in while the browser looks for the user
      T.dir.applyAxisAngle(Y, -PEEK.spin * dt);
      toFly(0.4 * easeInOut(clamp01(age / 1.2)));
      if (T.user) go('toUser');
      break;
    }
    case 'toUser': {
      // one turn, straight at the user, while the globe comes into the screen
      const p = clamp01(age / 2);
      const e = easeInOut(p);
      slerpDir(T.dir, T.from, userDir(T), e);
      toFly(e);
      if (p >= 1) {
        T.userAt = t;
        go('toStation');
      }
      break;
    }
    case 'toStation': {
      // a beat on "found you", then follow the route over to the station
      const near = isNear(T);
      const beat = T.user!.found ? 0.6 : 0.1;
      const D = near ? 0.6 : 1.9;
      const p = clamp01((age - beat) / D);
      const a = userDir(T);
      const b = stationDir(T);
      if (T.stationAt == null && (near ? age >= beat : p > 0.8)) T.stationAt = t;
      if (!near) {
        slerpDir(T.dir, a, b, easeInOut(p));
        T.distance = T.fromDistance + Math.sin(Math.PI * p) * Math.min(1, a.angleTo(b) / 1.2) * 0.9;
        T.arc = clamp01(p * 1.25);
      } else T.dir.copy(b);
      if (p >= 1 && age > beat + D + 0.5) go('dive');
      break;
    }
    case 'dive': {
      // straight down onto the station; the sky turns to paper on the way
      const p = clamp01(age / 1.7);
      T.dir.copy(stationDir(T));
      T.distance = 1 + (T.fromDistance - 1) * (DIVE_ALT / (T.fromDistance - 1)) ** smooth(0, 1, p);
      T.paper = smooth(0.35, 0.85, p);
      T.globe = 1 - smooth(0.75, 1, p);
      if (p >= 1) go('landed');
      break;
    }
  }
}

/* ───────────────────────── scene ───────────────────────── */

function GlobeRig({ T }: { T: Timeline }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const size = useThree((s) => s.size);
  useFrame(() => {
    T.width = size.width;
    T.height = size.height;
    placeGlobeCamera(camera, T);
  });
  return null;
}

/** PaperEarthScene's lighting (soft fill, low sun from the upper left), but riding with the camera as it flies. */
function GlobeLights() {
  const light = useRef<THREE.DirectionalLight>(null);
  const right = useMemo(() => new THREE.Vector3(), []);
  const up = useMemo(() => new THREE.Vector3(), []);
  const back = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera }) => {
    if (!light.current) return;
    right.setFromMatrixColumn(camera.matrixWorld, 0);
    up.setFromMatrixColumn(camera.matrixWorld, 1);
    back.setFromMatrixColumn(camera.matrixWorld, 2);
    light.current.position.set(0, 0, 0).addScaledVector(right, -3).addScaledVector(up, 2.5).addScaledVector(back, 4);
  });
  return (
    <>
      <ambientLight intensity={0.55} />
      <hemisphereLight args={['#dfe9ff', '#1a2140', 0.5]} />
      <directionalLight ref={light} intensity={2.1} />
    </>
  );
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
  const normal = useMemo(() => latLonToVector(lat, lon), [lat, lon]);
  const base = useMemo(() => normal.clone().multiplyScalar(SURFACE), [normal]);
  const quat = useMemo(() => new THREE.Quaternion().setFromUnitVectors(PIN_UP, normal), [normal]);
  const camDir = useMemo(() => new THREE.Vector3(), []);
  const screen = useMemo(() => new THREE.Vector3(), []);

  useFrame(({ camera }) => {
    const g = group.current;
    if (!g) return;
    const b = born(T);
    const t = now();
    const pop = b == null ? 0 : easeOutBack(clamp01((t - b) / 0.45));
    const alt = T.distance - SURFACE;
    g.scale.setScalar(Math.max(0.07 * Math.min(1, Math.max(0.012, alt / 1.5)) * pop, 1e-6));
    g.visible = pop > 0;
    if (ring.current) {
      const k = ((t - (b ?? t)) % 1.4) / 1.4;
      ring.current.scale.setScalar(0.6 + k * 2.4);
      (ring.current.material as THREE.MeshBasicMaterial).opacity = (1 - k) * 0.8;
    }
    if (tag.current && head.current) {
      camDir.copy(camera.position).normalize();
      const facing = camDir.dot(normal) > 0.25;
      tag.current.style.opacity = pop > 0.5 && facing && T.phase !== 'dive' && T.phase !== 'landed' ? '1' : '0';
      head.current.getWorldPosition(screen).project(camera);
      const x = ((screen.x + 1) / 2) * size.width;
      const y = ((1 - screen.y) / 2) * size.height;
      tag.current.style.transform = `translate(${x}px, ${y}px) translate(-50%, -140%)`;
    }
  });

  return (
    <group ref={group} position={base} quaternion={quat} visible={false}>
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
    const angle = a.angleTo(b);
    const out: THREE.Vector3[] = [];
    for (let i = 0; i <= N; i++) {
      const f = i / N;
      out.push(slerpDir(new THREE.Vector3(), a, b, f).setLength(SURFACE + 0.012 + Math.sin(Math.PI * f) * Math.min(0.25, angle * 0.15)));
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

/** Paper stars, scattered once. */
function Stars() {
  const stars = useMemo(
    () =>
      Array.from({ length: 70 }, (_, i) => ({
        x: (Math.sin(i * 91.7) * 0.5 + 0.5) * 100,
        y: (Math.sin(i * 47.3 + 1) * 0.5 + 0.5) * 100,
        s: 0.25 + (Math.sin(i * 13.1) * 0.5 + 0.5) ** 2 * 0.6,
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

function caption(phase: Phase, T: Timeline): string {
  const name = BRAND.short;
  switch (phase) {
    case 'rise':
    case 'toUser':
      return T.user && !T.user.found ? "couldn't find you, so let's head to the station" : 'finding you…';
    case 'toStation':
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

const TAG =
  'pointer-events-none absolute left-0 top-0 whitespace-nowrap rounded-[4px_6px_5px_7px] border-2 border-ink bg-card px-2 font-hand text-xl leading-tight text-ink shadow-[2px_2px_0_var(--color-ink)] transition-opacity duration-300';

export function LandingGlobe({ ordering, onLanded }: { ordering: boolean; onLanded: (station: Station) => void }) {
  const T = useRef<Timeline>(null as unknown as Timeline);
  T.current ??= newTimeline();
  const [phase, setPhase] = useState<Phase>('idle');
  const [located, setLocated] = useState(false);
  const stars = useRef<HTMLDivElement>(null);
  const globe = useRef<HTMLDivElement>(null);
  const paper = useRef<HTMLDivElement>(null);
  const youTag = useRef<HTMLDivElement>(null);
  const stationTag = useRef<HTMLDivElement>(null);
  const orderingRef = useRef(ordering);
  orderingRef.current = ordering;
  const onLandedRef = useRef(onLanded);
  onLandedRef.current = onLanded;

  // on Order: find the user (stays in the browser), then the closest station
  useEffect(() => {
    if (!ordering) return;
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
      return;
    }
    const timer = setTimeout(fallback, 9000);
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition((p) => settle(p.coords.latitude, p.coords.longitude, true), fallback, {
        enableHighAccuracy: false,
        timeout: 8000,
        maximumAge: 10 * 60 * 1000,
      });
    } else fallback();
    return () => clearTimeout(timer);
  }, [ordering]);

  // one clock; fades are written straight to the DOM so React only re-renders on phase changes
  useEffect(() => {
    const tl = T.current;
    let last = now();
    let raf = 0;
    let landed = false;
    const loop = () => {
      const t = now();
      step(tl, t, Math.min(0.05, t - last), orderingRef.current);
      last = t;
      if (stars.current) stars.current.style.opacity = String(1 - tl.paper);
      if (globe.current) globe.current.style.opacity = String(tl.globe);
      if (paper.current) paper.current.style.opacity = String(tl.paper);
      setPhase(tl.phase);
      if (tl.phase === 'landed' && !landed) {
        landed = true;
        onLandedRef.current(tl.station);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    if (!ordering) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') T.current.skip = true;
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ordering]);

  const tl = T.current;
  const text = caption(phase, tl);

  return (
    <div
      className={`absolute inset-0 overflow-hidden ${ordering ? 'z-20 cursor-pointer' : ''}`}
      style={{ background: SPACE_BACKGROUND }}
      onClick={ordering ? () => (T.current.skip = true) : undefined}
      role={ordering ? 'status' : undefined}
    >
      <div ref={stars} className="absolute inset-0">
        <Stars />
      </div>
      <div ref={globe} className="absolute inset-0">
        <Canvas flat dpr={[1, 2]} gl={{ alpha: true, antialias: true }} camera={{ fov: tl.fov }}>
          <GlobeRig T={tl} />
          <GlobeLights />
          {/* the camera does the turning and tilting, so the globe sits square */}
          <PaperEarth speed={0} startLongitude={0} lean={0} tilt={0} />
          {located && tl.user && (
            <>
              {tl.user.found && <Pin T={tl} lat={tl.user.lat} lon={tl.user.lon} born={(t) => t.userAt} color="#ffe36e" tag={youTag} ping />}
              {tl.user.found && !isNear(tl) && <RouteArc T={tl} />}
              <Pin T={tl} lat={tl.station.lat} lon={tl.station.lon} born={(t) => t.stationAt} color={COLORS.red} tag={stationTag} />
            </>
          )}
        </Canvas>
        <div ref={youTag} className={TAG} style={{ opacity: 0 }}>
          you
        </div>
        <div ref={stationTag} className={TAG} style={{ opacity: 0 }}>
          {tl.station.name}
        </div>
      </div>
      <div ref={paper} className="absolute inset-0" style={{ backgroundColor: COLORS.background, opacity: 0 }} />

      {ordering && (
        <>
          <p
            key={text}
            aria-live="polite"
            className="fade-up absolute inset-x-4 bottom-[12%] text-center font-hand text-3xl text-card [text-shadow:0_2px_8px_rgba(18,26,44,.9)] sm:text-4xl"
          >
            {text}
          </p>
          <p className="absolute inset-x-0 bottom-5 text-center font-hand text-lg text-card/60">(click anywhere to skip)</p>
        </>
      )}
    </div>
  );
}
