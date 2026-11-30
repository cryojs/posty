import { Line } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { type RefObject, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { Line2 } from 'three-stdlib';
import { RobotDoodle } from '../doodles';
import { BRAND } from '../../brand';
import { LEAVE_TIME } from '../home/HomeScene';
import { COLORS } from '../map/coords';
import { latLonToVector } from '../globe/earth';
import { PaperEarth, SPACE_BACKGROUND } from '../globe/PaperEarth';
import { FLY_FOV, placeGlobeCamera } from './globeCamera';
import { clamp01, easeInOut, easeOutBack, now, prefersReducedMotion, smooth } from './motion';
import { type Station, STATIONS, closestStation } from './stations';
import {
  IN_HANDOFF,
  OUT_FROM,
  OUT_TIME,
  type TmuMap,
  drawTmu,
  globeAlpha,
  globeDistance,
  inVh,
  loadTmuMap,
  mapView,
  outVh,
  planImage,
} from './tmuZoom';
import { type ParisMap, drawParis, loadParisMap, parisView } from './parisZoom';

/**
 * The Order transition's first half, laid over the home page's paper Paris.
 *
 *   leave      the city camera pulls up and away and the paper map of Paris fades in over it
 *   out        one zoom out, level by level: the Eiffel Tower's streets → Paris → France → the earth
 *   search     "searching for location…": the globe turns, its network of routes pulsing
 *   toUser     found you: turn to you and drop a pin
 *   toStation  "searching for posty bot…": the route lights up to the closest station
 *   in         one continuous zoom in: globe → province → city → street → floor plan
 *
 * At the floor plan it calls `onLanded` with the zoom's start time, and the control room
 * carries the same zoom on into its 3D view (PlanLanding).
 *
 * Location never leaves the browser; if it's denied or slow we head to the station anyway.
 */

type Phase = 'idle' | 'leave' | 'out' | 'search' | 'toUser' | 'toStation' | 'found' | 'in' | 'landed';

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
  /** meters of ground on screen, while zooming */
  vh: number;
  user: { lat: number; lon: number; found: boolean } | null;
  station: Station;
  km: number;
  userAt: number | null;
  stationAt: number | null;
  arc: number;
  /** the paper map fading in over the city at the start */
  mapIn: number;
  /** the network of routes on the globe */
  net: number;
  mapReady: boolean;
  /** when the zoom in started, shared with the control room */
  inStart: number;
  skip: boolean;
}

const NEAR_KM = 1;
/** The home page's paper city is Paris; the flight starts there. */
const PARIS = { lat: 48.8584, lon: 2.2945 };
const parisDir = () => latLonToVector(PARIS.lat, PARIS.lon);
/** The flight comes close to the globe, so it gets a finer paper earth than the home page's (18). */
const GLOBE_DETAIL = 40;
/** pins and the route stand on the paper, which is folded up to ~4% above radius 1 */
const SURFACE = 1.04;
const USER_DISTANCE = 2.8;
/** where the zoom in starts (inVh's IN_FROM) */
const FLY_DISTANCE = 2.3;
const Y = new THREE.Vector3(0, 1, 0);

function newTimeline(): Timeline {
  const station = STATIONS[0];
  const dir = parisDir();
  return {
    phase: 'idle',
    at: now(),
    dir,
    distance: globeDistance(OUT_FROM),
    lift: 0,
    fov: FLY_FOV,
    roll: 0,
    from: dir.clone(),
    fromDistance: globeDistance(OUT_FROM),
    vh: OUT_FROM,
    user: null,
    station,
    km: 0,
    userAt: null,
    stationAt: null,
    arc: 0,
    mapIn: 0,
    net: 0,
    mapReady: false,
    inStart: 0,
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
  };

  if (ordering && T.skip && T.phase !== 'landed') {
    T.mapIn = 1;
    T.inStart = t - IN_HANDOFF;
    T.vh = inVh(IN_HANDOFF);
    go('landed');
    return;
  }

  switch (T.phase) {
    case 'idle':
      if (ordering) go('leave');
      break;
    case 'leave':
      // the city camera is pulling up; the paper map of Paris fades in over it and takes over the zoom
      T.mapIn = smooth(LEAVE_TIME * 0.45, LEAVE_TIME, age);
      T.vh = OUT_FROM;
      T.dir.copy(parisDir());
      if (age >= LEAVE_TIME * 0.75) go('out');
      break;
    case 'out':
      T.mapIn = Math.max(T.mapIn, smooth(-LEAVE_TIME * 0.3, LEAVE_TIME * 0.25, age));
      T.vh = outVh(age);
      T.dir.copy(parisDir());
      T.distance = globeDistance(T.vh);
      T.net = smooth(OUT_TIME * 0.6, OUT_TIME, age);
      if (age >= OUT_TIME) go('search');
      break;
    case 'search':
      // a slow turn west to east while the network pulses
      T.dir.applyAxisAngle(Y, -0.25 * dt);
      T.net = 1;
      if (T.user && age >= 1.2) go('toUser');
      break;
    case 'toUser': {
      const p = clamp01(age / 1.6);
      const e = easeInOut(p);
      slerpDir(T.dir, T.from, userDir(T), e);
      T.distance = T.fromDistance + (USER_DISTANCE - T.fromDistance) * e;
      if (p >= 1) {
        T.userAt = t;
        go('toStation');
      }
      break;
    }
    case 'toStation': {
      // "searching for posty bot…": light the route over to the closest station
      const near = isNear(T);
      const beat = T.user!.found ? 0.7 : 0.1;
      const D = near ? 0.9 : 1.9;
      const p = clamp01((age - beat) / D);
      const e = easeInOut(p);
      const a = userDir(T);
      const b = stationDir(T);
      if (T.stationAt == null && (near ? age >= beat : p > 0.8)) T.stationAt = t;
      if (!near) {
        slerpDir(T.dir, a, b, e);
        T.arc = clamp01(p * 1.25);
      } else T.dir.copy(b);
      const bump = near ? 0 : Math.sin(Math.PI * p) * Math.min(1, a.angleTo(b) / 1.2) * 0.7;
      T.distance = T.fromDistance + (FLY_DISTANCE - T.fromDistance) * e + bump;
      if (p >= 1 && age > beat + D + 0.5 && T.mapReady) {
        go('found');
      }
      break;
    }
    case 'found':
      // Hold on the station long enough to read and enjoy the discovery.
      if (age >= 1.8) {
        T.inStart = t;
        go('in');
      }
      break;
    case 'in':
      // one zoom from here to the control room's camera; the home page draws it down to the floor plan
      T.vh = inVh(age);
      T.dir.copy(stationDir(T));
      T.distance = globeDistance(T.vh);
      T.net = 1 - smooth(0, 1.2, age);
      if (age >= IN_HANDOFF) go('landed');
      break;
  }
}

/* ───────────────────────── scene ───────────────────────── */

function GlobeRig({ T }: { T: Timeline }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  useFrame(() => placeGlobeCamera(camera, T));
  return null;
}

/** PaperEarthScene's lighting (soft fill, low sun from the upper left), riding with the camera as it flies. */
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
      <ambientLight intensity={0.7} />
      <hemisphereLight args={['#eef3ff', '#5a6688', 0.5]} />
      <directionalLight ref={light} intensity={1.8} />
    </>
  );
}

/** Cities the delivery network links up while searching. */
const CITIES: [number, number][] = [
  [43.65, -79.38], [40.71, -74.0], [41.88, -87.63], [49.28, -123.12], [34.05, -118.24], [19.43, -99.13],
  [45.5, -73.57], [-23.55, -46.63], [-34.6, -58.38], [4.71, -74.07], [51.51, -0.13], [48.86, 2.35],
  [52.52, 13.4], [40.42, -3.7], [6.52, 3.38], [30.04, 31.24], [-1.29, 36.82], [-26.2, 28.05],
  [25.2, 55.27], [19.08, 72.88], [55.76, 37.62], [39.9, 116.4], [35.68, 139.69], [1.35, 103.82],
  [-33.87, 151.21], [37.57, 126.98], [13.76, 100.5], [64.15, -21.94],
];
/** a few ocean crossings on top of each city's two nearest neighbours */
const LONG_HAULS: [number, number][] = [[0, 10], [1, 10], [4, 22], [10, 18], [18, 19], [23, 24], [7, 14], [3, 22], [11, 15], [21, 25]];

/** Great-circle arc between two unit vectors, lifted off the paper in the middle. */
function arcPoints(a: THREE.Vector3, b: THREE.Vector3, n = 40): THREE.Vector3[] {
  const angle = a.angleTo(b);
  const out: THREE.Vector3[] = [];
  for (let i = 0; i <= n; i++) {
    const f = i / n;
    out.push(slerpDir(new THREE.Vector3(), a, b, f).setLength(SURFACE + 0.01 + Math.sin(Math.PI * f) * Math.min(0.22, angle * 0.12)));
  }
  return out;
}

/** Airmail routes between cities: cream dashes running along them while the network searches, red stops. */
function Network({ T }: { T: Timeline }) {
  const group = useRef<THREE.Group>(null);
  const lines = useRef<(Line2 | null)[]>([]);
  const dots = useMemo(() => new THREE.MeshBasicMaterial({ color: COLORS.red, transparent: true, opacity: 0 }), []);
  const { arcs, nodes } = useMemo(() => {
    const v = CITIES.map(([la, lo]) => latLonToVector(la, lo));
    const pairs = new Set<string>();
    v.forEach((a, i) => {
      const nearest = v
        .map((b, j) => [a.angleTo(b), j] as const)
        .filter(([, j]) => j !== i)
        .sort((x, y) => x[0] - y[0])
        .slice(0, 2);
      for (const [, j] of nearest) pairs.add(i < j ? `${i}-${j}` : `${j}-${i}`);
    });
    for (const [i, j] of LONG_HAULS) pairs.add(`${i}-${j}`);
    const arcs = [...pairs].map((k) => {
      const [i, j] = k.split('-').map(Number);
      return arcPoints(v[i], v[j]);
    });
    return { arcs, nodes: v.map((p) => p.clone().setLength(SURFACE + 0.01)) };
  }, []);

  useFrame((_, dt) => {
    if (group.current) group.current.visible = T.net > 0.01;
    lines.current.forEach((l, i) => {
      if (!l) return;
      l.material.dashOffset -= dt * (0.35 + (i % 3) * 0.1);
      l.material.opacity = T.net;
    });
    dots.opacity = T.net;
  });

  return (
    <group ref={group} visible={false}>
      {arcs.map((pts, i) => (
        <Line
          key={i}
          ref={(l) => {
            lines.current[i] = l as Line2 | null;
          }}
          points={pts}
          color="#fffdf7"
          lineWidth={2.4}
          dashed
          dashSize={0.06}
          gapSize={0.04}
          transparent
          opacity={0}
          depthWrite={false}
        />
      ))}
      {nodes.map((p, i) => (
        <mesh key={i} position={p} material={dots}>
          <sphereGeometry args={[0.018, 10, 8]} />
        </mesh>
      ))}
    </group>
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
  hideWhenStationAppears = false,
}: {
  T: Timeline;
  lat: number;
  lon: number;
  born: (T: Timeline) => number | null;
  color: string;
  /** label in the DOM, moved to sit above the pin */
  tag: RefObject<HTMLDivElement | null>;
  ping?: boolean;
  hideWhenStationAppears?: boolean;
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
    // Retire the yellow location marker in the same frame the red station pin starts.
    // The station appears before the React "found" caption, so that phase is too late.
    const retired = hideWhenStationAppears && T.stationAt !== null;
    g.visible = pop > 0 && !retired;
    if (ring.current) {
      const k = ((t - (b ?? t)) % 1.4) / 1.4;
      ring.current.scale.setScalar(0.6 + k * 2.4);
      (ring.current.material as THREE.MeshBasicMaterial).opacity = (1 - k) * 0.8;
    }
    if (tag.current && head.current) {
      camDir.copy(camera.position).normalize();
      const facing = camDir.dot(normal) > 0.25;
      tag.current.style.opacity = !retired && pop > 0.5 && facing && T.phase !== 'in' && T.phase !== 'landed' ? '1' : '0';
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
  const pts = useMemo(() => arcPoints(userDir(T), stationDir(T), N), [T]);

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

/**
 * A white die-cut edge round the globe, like every other paper cutout on the site. It's a
 * disc facing the camera, sized each frame so it always peeks out just past the globe's
 * edge however close the camera is.
 */
function PaperRim() {
  const rim = useRef<THREE.Mesh>(null);
  useFrame(({ camera }) => {
    const m = rim.current;
    if (!m) return;
    const d = camera.position.length();
    // the globe's outline seen from distance d is a circle of this radius in the plane through its centre
    const edge = d > 1.05 ? 1 / Math.sqrt(1 - 1 / (d * d)) : 4;
    m.quaternion.copy(camera.quaternion);
    m.scale.setScalar(Math.min(6, edge * 1.04));
  });
  return (
    <mesh ref={rim} renderOrder={-1}>
      <circleGeometry args={[1, 96]} />
      <meshBasicMaterial color="#fffdf7" depthWrite={false} />
    </mesh>
  );
}

function caption(phase: Phase): string {
  const name = BRAND.name.toLowerCase();
  switch (phase) {
    case 'search':
    case 'toUser':
      return 'searching for location…';
    case 'toStation':
      return `searching for ${name}…`;
    case 'found':
    case 'in':
      return `found ${name}!`;
    default:
      return '';
  }
}

const TAG = 'cr-tag pointer-events-none absolute left-0 top-0 whitespace-nowrap px-2.5 py-0.5 text-base leading-tight transition-opacity duration-300';

export function LandingGlobe({
  ordering,
  onCovered,
  onLanded,
}: {
  ordering: boolean;
  /** the map now covers the home page, so the town can stop drawing */
  onCovered: () => void;
  /** reached the floor plan; `inStart` is when the zoom in started (performance.now() seconds) */
  onLanded: (inStart: number) => void;
}) {
  const T = useRef<Timeline>(null as unknown as Timeline);
  T.current ??= newTimeline();
  const [phase, setPhase] = useState<Phase>('idle');
  const [located, setLocated] = useState(false);
  const space = useRef<HTMLDivElement>(null);
  const globe = useRef<HTMLDivElement>(null);
  const mapCanvas = useRef<HTMLCanvasElement>(null);
  const level = useRef<HTMLDivElement>(null);
  const credit = useRef<HTMLParagraphElement>(null);
  const mapData = useRef<TmuMap | null>(null);
  const parisData = useRef<ParisMap | null>(null);
  const youTag = useRef<HTMLDivElement>(null);
  const stationTag = useRef<HTMLDivElement>(null);
  const orderingRef = useRef(ordering);
  orderingRef.current = ordering;
  const cb = useRef({ onCovered, onLanded });
  cb.current = { onCovered, onLanded };

  // the zoom's map data and floor plan drawing, fetched once the home page has settled
  useEffect(() => {
    const t = setTimeout(() => {
      planImage();
      void loadParisMap().then((d) => (parisData.current = d));
      void loadTmuMap().then((d) => {
        mapData.current = d;
        T.current.mapReady = true;
      });
    }, 1500);
    return () => clearTimeout(t);
  }, []);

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
    const timer = setTimeout(fallback, 12000);
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition((p) => settle(p.coords.latitude, p.coords.longitude, true), fallback, {
        enableHighAccuracy: false,
        timeout: 10000,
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
    let covered = false;
    let landed = false;
    const loop = () => {
      const t = now();
      step(tl, t, Math.min(0.05, t - last), orderingRef.current);
      last = t;
      // on the way out the map is Paris; on the way in it's the station
      const paris = tl.phase === 'leave' || tl.phase === 'out';
      const zooming = paris || tl.phase === 'in' || tl.phase === 'landed';
      const g = tl.phase === 'idle' ? 0 : zooming ? globeAlpha(tl.vh) : 1;
      if (space.current) space.current.style.opacity = String(g);
      if (globe.current) globe.current.style.opacity = String(g);
      const mapAlpha = zooming ? tl.mapIn * (1 - g) : 0;
      const c = mapCanvas.current;
      if (c) {
        c.style.opacity = String(mapAlpha);
        if (mapAlpha > 0.001) {
          const dpr = Math.min(2, window.devicePixelRatio || 1);
          const w = c.clientWidth;
          const h = c.clientHeight;
          if (c.width !== Math.round(w * dpr)) c.width = Math.round(w * dpr);
          if (c.height !== Math.round(h * dpr)) c.height = Math.round(h * dpr);
          const ctx = c.getContext('2d')!;
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          if (paris) {
            const view = parisView(tl.vh);
            drawParis(ctx, parisData.current, view, w, h);
            if (level.current) {
              level.current.textContent = view.label;
              level.current.style.opacity = String(mapAlpha);
            }
          } else {
            const view = mapView(tl.vh);
            drawTmu(ctx, mapData.current, view, w, h);
            if (level.current) {
              level.current.textContent = view.label;
              level.current.style.opacity = String(view.plan < 0.5 ? mapAlpha : 0);
            }
          }
        } else if (level.current) level.current.style.opacity = '0';
      }
      if (credit.current) credit.current.style.opacity = String(mapAlpha);
      if (!covered && tl.mapIn >= 1) {
        covered = true;
        cb.current.onCovered();
      }
      setPhase(tl.phase);
      if (tl.phase === 'landed' && !landed) {
        landed = true;
        cb.current.onLanded(tl.inStart);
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
  const text = caption(phase);
  const found = phase === 'found' || phase === 'in';

  return (
    <div
      className={`absolute inset-0 overflow-hidden ${ordering ? 'z-20' : 'pointer-events-none'}`}
      aria-hidden={!ordering}
    >
      <div ref={space} className="absolute inset-0" style={{ background: SPACE_BACKGROUND, opacity: 0 }}>
        <Stars />
      </div>
      <div ref={globe} className="absolute inset-0" style={{ opacity: 0 }}>
        <Canvas flat dpr={[1, 2]} frameloop={ordering ? 'always' : 'never'} gl={{ alpha: true, antialias: true }} camera={{ fov: FLY_FOV }}>
          <GlobeRig T={tl} />
          <GlobeLights />
          {/* the camera does the turning and tilting, so the globe sits square */}
          <PaperRim />
          <PaperEarth speed={0} startLongitude={0} lean={0} tilt={0} detail={GLOBE_DETAIL} crumple={0.45} />
          <Network T={tl} />
          {located && tl.user && (
            <>
              {tl.user.found && <Pin T={tl} lat={tl.user.lat} lon={tl.user.lon} born={(t) => t.userAt} color="#ffe36e" tag={youTag} ping hideWhenStationAppears />}
              {tl.user.found && !isNear(tl) && <RouteArc T={tl} />}
              <Pin T={tl} lat={tl.station.lat} lon={tl.station.lon} born={(t) => t.stationAt} color={COLORS.red} tag={stationTag} ping />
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
      <canvas ref={mapCanvas} className="absolute inset-0 h-full w-full" style={{ opacity: 0 }} />

      {ordering && (
        <>
          <div
            ref={level}
            className="sticker absolute left-1/2 top-[9%] -translate-x-1/2 rotate-[-2deg] whitespace-nowrap px-4 py-1 font-paper text-2xl font-bold text-ink"
            style={{ opacity: 0 }}
          />
          {text && (
            <div className="locate-status-position">
              <div key={found ? 'found' : text} role="status" aria-live="polite" aria-atomic="true" className={`locate-status ${found ? 'locate-found' : ''}`}>
                {found ? (
                  <>
                    <div className="locate-seal" aria-hidden>
                      <RobotDoodle className="h-16 w-20 -scale-x-100" />
                      <span className="locate-check">✓</span>
                    </div>
                    <div>
                      <p className="locate-kicker">special delivery</p>
                      <p className="locate-title">{text}</p>
                      <p className="locate-detail">{tl.station.name}</p>
                    </div>
                    <span className="locate-spark locate-spark-one" aria-hidden>✦</span>
                    <span className="locate-spark locate-spark-two" aria-hidden>✦</span>
                  </>
                ) : (
                  <><span className="locate-spinner" aria-hidden /><p>{text}</p></>
                )}
              </div>
            </div>
          )}
          <p ref={credit} className="absolute bottom-1 right-2 text-[11px] text-ink-soft" style={{ opacity: 0 }}>
            map data © OpenStreetMap contributors · Natural Earth
          </p>
          <button
            type="button"
            onClick={() => (T.current.skip = true)}
            className="sticker sticker-sm sticker-flat absolute bottom-7 left-1/2 inline-flex min-h-11 -translate-x-1/2 items-center gap-2 whitespace-nowrap px-4 text-sm"
          >
            skip the journey <kbd className="cr-kbd" aria-hidden>esc</kbd>
          </button>
        </>
      )}
    </div>
  );
}
