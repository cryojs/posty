import { Edges } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { type CSSProperties, type MutableRefObject, createContext, useContext, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { RobotModel } from '../map/RobotModel';
import { useParallax, usePrefersReducedMotion } from '../globe/Space';
import { LEAVE_TIME } from '../home/HomeScene';
import { PAPER, PAPER_SHADE, WARM, busSideTexture, faceTextures, glowTexture, paperTexture, roadTexture } from './cityTextures';
import {
  BLOCK_EDGE,
  ROAD_END,
  ROAD_HALF,
  STOP_LINE,
  type Vehicle,
  type Crowd,
  type Walker,
  ZEBRA_OUT,
  crowdWalkers,
  greenFor,
  makeCrowd,
  makeRoute,
  makeWalker,
  signalAt,
  stepCrowd,
  stepVehicles,
  stepWalkers,
  vehiclePose,
} from './traffic';

/*
 * A white paper model city around a crossroads, after an origami-city photo:
 * folded-card towers with cut-out windows (some lit warm), zebra crossings,
 * traffic lights, street lamps, market stalls, paper cars and buses, and little
 * paper people. Cars stop at red and queue; people wait at the kerb and cross on
 * the walk signal; Posty Bot does its rounds on the pavement.
 *
 * World units are metres; one road runs along x and one along z (see traffic.ts).
 */

const BASE = 36;
const GREY = '#8a8b8f';

function rng(seed: number) {
  let s = Math.floor(Math.abs(seed) * 7919 + 3) % 2147483647 || 1;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

// ---------------------------------------------------------------- shared simulation state

type Sim = { t: number; vehicles: Vehicle[]; crowd: Crowd; postys: Walker[]; rand: () => number; still: boolean };
const SimContext = createContext<MutableRefObject<Sim> | null>(null);
const useSim = () => useContext(SimContext)!;

/** The Posty Bot fleet, in the brand colours. */
const FLEET = [
  { body: '#d64534', band: '#fbf7ee', base: '#1f2a44' },
  { body: '#2f5aa8', band: '#ffe36e', base: '#1f2a44' },
  { body: '#f2c14e', band: '#d64534', base: '#1f2a44' },
];

const everyone = (s: Sim) => [...crowdWalkers(s.crowd), ...s.postys];

function makeSim(): Sim {
  const rand = rng(42);
  // a couple of vehicles per lane, spaced well apart (nobody starts inside anybody)
  const vehicles: Vehicle[] = [];
  const add = (axis: 'x' | 'z', dir: 1 | -1, ps: number[], busAt = -1) =>
    ps.forEach((p, i) => {
      const bus = i === busAt;
      const cruise = bus ? 4.2 : 5 + rand() * 1.5;
      vehicles.push({ axis, dir, p, speed: cruise, cruise, length: bus ? 5.6 : 2.5 });
    });
  add('x', 1, [-26, -10], 0);
  add('x', -1, [-22, 12]);
  add('z', 1, [-28, -12]);
  add('z', -1, [-24, 10], 1);

  // Posty Bots do their rounds (all the same way round, so they never meet head-on on a zebra);
  // 5 to 7 passers-by walk in from the end of one road and out at the end of another.
  const postys = FLEET.map((_, i) => makeWalker(makeRoute(rng(7 + i), true, i), 0.95, { lane: 0.3, radius: 0.6 }));
  const crowd = makeCrowd(rand, 6, 5, 7, postys);
  const sim: Sim = { t: 0, vehicles, crowd, postys, rand, still: false };
  // let the town run a little before the curtain goes up
  for (; sim.t < 20; sim.t += 1 / 20) step(sim, 1 / 20);
  return sim;
}

function step(s: Sim, dt: number) {
  const all = everyone(s);
  stepVehicles(s.vehicles, s.t, dt, all);
  stepWalkers(all, s.t, dt, s.vehicles);
  stepCrowd(s.crowd, s.rand, dt, all);
}

function Simulation() {
  const sim = useSim();
  useFrame((_, dt) => {
    const s = sim.current;
    if (s.still) return;
    const d = Math.min(dt, 1 / 20);
    s.t += d;
    step(s, d);
  });
  return null;
}

// ---------------------------------------------------------------- ground

function Ground() {
  const road = useMemo(() => {
    const t = roadTexture();
    t.repeat.set((BASE * 2) / 4, 1);
    return t;
  }, []);
  const pave = useMemo(() => {
    const t = paperTexture(PAPER, 9);
    t.repeat.set(6, 6);
    return t;
  }, []);
  const blockLen = BASE - ROAD_HALF;
  const quads: Array<[number, number]> = [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ];
  return (
    <group>
      {/* the model's base board, with a little thickness */}
      <mesh position={[0, -0.35, 0]} receiveShadow>
        <boxGeometry args={[BASE * 2 + 1, 0.7, BASE * 2 + 1]} />
        <meshStandardMaterial color={PAPER_SHADE} roughness={1} />
      </mesh>
      {/* roads */}
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.01, 0]} receiveShadow>
        <planeGeometry args={[BASE * 2, ROAD_HALF * 2]} />
        <meshStandardMaterial map={road} roughness={1} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, Math.PI / 2]} position={[0, 0.012, 0]} receiveShadow>
        <planeGeometry args={[BASE * 2, ROAD_HALF * 2]} />
        <meshStandardMaterial map={road} roughness={1} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.014, 0]} receiveShadow>
        <planeGeometry args={[ROAD_HALF * 2, ROAD_HALF * 2]} />
        <meshStandardMaterial color={GREY} roughness={1} />
      </mesh>
      {/* four raised blocks: pavement in front, buildings behind */}
      {quads.map(([sx, sz]) => (
        <mesh key={`${sx}${sz}`} position={[sx * (ROAD_HALF + blockLen / 2), 0.09, sz * (ROAD_HALF + blockLen / 2)]} receiveShadow castShadow>
          <boxGeometry args={[blockLen, 0.18, blockLen]} />
          <meshStandardMaterial map={pave} roughness={1} />
        </mesh>
      ))}
      <Crossings />
    </group>
  );
}

const ZEBRA_W = ZEBRA_OUT - ROAD_HALF - 0.4;
const ZEBRA_MID = ROAD_HALF + 0.4 + ZEBRA_W / 2;

/** Zebra crossings on all four arms, plus stop lines. */
function Crossings() {
  const stripes: Array<{ x: number; z: number; w: number; d: number }> = [];
  for (const side of [1, -1]) {
    for (let k = -3; k <= 3; k++) {
      // across the x-road (people walk along z), from the kerb out to ZEBRA_OUT
      stripes.push({ x: side * ZEBRA_MID, z: k * 0.95, w: ZEBRA_W, d: 0.48 });
      // across the z-road
      stripes.push({ x: k * 0.95, z: side * ZEBRA_MID, w: 0.48, d: ZEBRA_W });
    }
    // stop lines across the incoming lane (traffic keeps right)
    stripes.push({ x: -side * (STOP_LINE + 0.1), z: -side * 1.75, w: 0.25, d: 3.3 });
    stripes.push({ x: side * 1.75, z: -side * (STOP_LINE + 0.1), w: 3.3, d: 0.25 });
  }
  return (
    <group>
      {stripes.map((s, i) => (
        <mesh key={i} rotation-x={-Math.PI / 2} position={[s.x, 0.02, s.z]} receiveShadow>
          <planeGeometry args={[s.w, s.d]} />
          <meshStandardMaterial color="#f3f0e8" roughness={1} />
        </mesh>
      ))}
    </group>
  );
}

// ---------------------------------------------------------------- buildings

type Kind = 'tower' | 'deco' | 'gable' | 'block' | 'shop';
type Spec = { x: number; z: number; w: number; d: number; h: number; kind: Kind; seed: number };

const faceCache = new Map<string, ReturnType<typeof faceTextures>>();
function face(width: number, height: number, seed: number, shop: boolean, narrow: boolean, lit: number, cap: number) {
  const key = `${width.toFixed(1)}|${height.toFixed(1)}|${seed % 4}|${shop}|${narrow}|${lit}|${cap}`;
  let f = faceCache.get(key);
  if (!f) {
    f = faceTextures({ width, height, seed, shop, narrow, lit, cap });
    faceCache.set(key, f);
  }
  return f;
}

/** Each building is cut from a slightly different sheet of off-white card. */
const TONES = ['#f8f6f1', '#f6f1e7', '#f3eee4', '#faf8f3', '#f1ebdf', '#f7f3ea'];
const Tone = createContext(PAPER);

/** Fold lines: a soft pencil-grey crease along every edge, like scored card. */
function Crease() {
  return <Edges color="#a59c8c" threshold={15} lineWidth={1.3} />;
}

/** A box of folded card with printed windows on its four sides. `y0` is its base. */
function CardBox({
  cx,
  cz,
  w,
  d,
  h,
  y0,
  seed,
  shopFaces = [false, false, false, false],
  narrow = false,
  lit = 0.15,
  cap = 0.5,
}: {
  cx: number;
  cz: number;
  w: number;
  d: number;
  h: number;
  y0: number;
  seed: number;
  /** +x, -x, +z, -z */
  shopFaces?: boolean[];
  narrow?: boolean;
  lit?: number;
  cap?: number;
}) {
  const faces = useMemo(
    () => [
      face(d, h, seed, shopFaces[0], narrow, lit, cap),
      face(d, h, seed + 1, shopFaces[1], narrow, lit, cap),
      face(w, h, seed + 2, shopFaces[2], narrow, lit, cap),
      face(w, h, seed + 3, shopFaces[3], narrow, lit, cap),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [w, d, h, seed, narrow, lit, cap, shopFaces.join()],
  );
  const tone = useContext(Tone);
  const side = (i: number, slot: number) => (
    <meshStandardMaterial
      color={tone}
      key={slot}
      attach={`material-${slot}`}
      map={faces[i].map}
      emissiveMap={faces[i].emissive}
      emissive={WARM}
      emissiveIntensity={1.35}
      roughness={0.95}
    />
  );
  return (
    <mesh position={[cx, y0 + h / 2, cz]} castShadow receiveShadow>
      <boxGeometry args={[w, h, d]} />
      {side(0, 0)}
      {side(1, 1)}
      <meshStandardMaterial attach="material-2" color={tone} roughness={1} />
      <meshStandardMaterial attach="material-3" color={tone} roughness={1} />
      {side(2, 4)}
      {side(3, 5)}
      <Crease />
    </mesh>
  );
}

function Slab({ cx, cz, w, d, y, t = 0.25 }: { cx: number; cz: number; w: number; d: number; y: number; t?: number }) {
  const tone = useContext(Tone);
  return (
    <mesh position={[cx, y + t / 2, cz]} castShadow receiveShadow>
      <boxGeometry args={[w, t, d]} />
      <meshStandardMaterial color={tone} roughness={1} />
      <Crease />
    </mesh>
  );
}

/** Which faces of a footprint look onto a road (+x, -x, +z, -z). */
function roadFaces(s: Spec): boolean[] {
  const near = (c: number, normal: number) => Math.abs(c) < BLOCK_EDGE + 1.2 && Math.sign(c) === -normal;
  return [near(s.x + s.w / 2, 1), near(s.x - s.w / 2, -1), near(s.z + s.d / 2, 1), near(s.z - s.d / 2, -1)];
}

/** A building, cut from its own sheet of card and set down by hand (a hair off square). */
function Building({ s }: { s: Spec }) {
  const shops = roadFaces(s);
  const rand = rng(s.seed + 99);
  const yaw = (rand() - 0.5) * 0.035;
  const tone = TONES[Math.floor(rand() * TONES.length)];
  return (
    <Tone.Provider value={tone}>
      <group position={[s.x, 0, s.z]} rotation-y={yaw}>
        <BuildingBody s={{ ...s, x: 0, z: 0 }} shops={shops} />
      </group>
    </Tone.Provider>
  );
}

/** The building itself, in its own frame (centred on the origin). */
function BuildingBody({ s, shops }: { s: Spec; shops: boolean[] }) {
  const tone = useContext(Tone);
  const { x, z, w, d, h, seed } = s;
  const rooftop = rng(seed)();
  switch (s.kind) {
    case 'shop':
      return (
        <group>
          <CardBox cx={x} cz={z} w={w} d={d} h={h} y0={0.18} seed={seed} shopFaces={shops} lit={0.4} cap={0.4} />
          <Slab cx={x} cz={z} w={w + 0.3} d={d + 0.3} y={h + 0.18} t={0.2} />
          <Awnings s={s} faces={shops} />
        </group>
      );
    case 'gable': {
      // a 3-sided prism (cylinder with 3 sides) laid along the ridge, apex up
      const alongX = w >= d;
      const span = alongX ? d : w;
      const r = span / Math.sqrt(3) + 0.12;
      return (
        <group>
          <CardBox cx={x} cz={z} w={w} d={d} h={h} y0={0.18} seed={seed} shopFaces={shops} lit={0.2} />
          <group position={[x, h + 0.18 + r / 2, z]} rotation={alongX ? [0, 0, Math.PI / 2] : [Math.PI / 2, 0, 0]}>
            <mesh rotation-y={alongX ? Math.PI / 2 : Math.PI} castShadow receiveShadow>
              <cylinderGeometry args={[r, r, (alongX ? w : d) + 0.3, 3, 1]} />
              <meshStandardMaterial color={tone} roughness={1} flatShading />
              <Crease />
            </mesh>
          </group>
        </group>
      );
    }
    case 'deco': {
      const h1 = h * 0.62;
      const h2 = h * 0.24;
      const h3 = h * 0.14;
      return (
        <group>
          <CardBox cx={x} cz={z} w={w} d={d} h={h1} y0={0.18} seed={seed} shopFaces={shops} narrow lit={0.18} cap={0.3} />
          <Slab cx={x} cz={z} w={w + 0.25} d={d + 0.25} y={h1 + 0.18} />
          <CardBox cx={x} cz={z} w={w * 0.74} d={d * 0.74} h={h2} y0={h1 + 0.43} seed={seed + 5} narrow lit={0.25} cap={0.3} />
          <Slab cx={x} cz={z} w={w * 0.74 + 0.2} d={d * 0.74 + 0.2} y={h1 + h2 + 0.43} />
          <CardBox cx={x} cz={z} w={w * 0.48} d={d * 0.48} h={h3} y0={h1 + h2 + 0.68} seed={seed + 9} narrow lit={0.35} cap={0.2} />
          <mesh position={[x, h1 + h2 + h3 + 0.68 + 0.9, z]} castShadow>
            <cylinderGeometry args={[0.02, 0.06, 1.8, 6]} />
            <meshStandardMaterial color={tone} roughness={1} />
          </mesh>
        </group>
      );
    }
    case 'tower': {
      const body = h * 0.82;
      const spire = Math.min(w, d) * 1.1;
      return (
        <group>
          <CardBox cx={x} cz={z} w={w} d={d} h={body} y0={0.18} seed={seed} shopFaces={shops} narrow lit={0.16} />
          <Slab cx={x} cz={z} w={w + 0.3} d={d + 0.3} y={body + 0.18} />
          <CardBox cx={x} cz={z} w={w * 0.72} d={d * 0.72} h={h * 0.1} y0={body + 0.43} seed={seed + 3} narrow lit={0.4} cap={0.15} />
          <mesh position={[x, body + h * 0.1 + 0.43 + spire / 2, z]} rotation-y={Math.PI / 4} castShadow>
            <coneGeometry args={[(Math.min(w, d) * 0.72) / Math.SQRT2, spire, 4]} />
            <meshStandardMaterial color={tone} roughness={1} flatShading />
              <Crease />
          </mesh>
        </group>
      );
    }
    default:
      return (
        <group>
          <CardBox cx={x} cz={z} w={w} d={d} h={h} y0={0.18} seed={seed} shopFaces={shops} lit={0.15} />
          <Slab cx={x} cz={z} w={w + 0.3} d={d + 0.3} y={h + 0.18} />
          {rooftop < 0.5 ? (
            // water tank on legs
            <mesh position={[x + w * 0.2, h + 0.43 + 0.6, z - d * 0.15]} castShadow>
              <cylinderGeometry args={[0.5, 0.5, 1.0, 10]} />
              <meshStandardMaterial color={tone} roughness={1} />
            </mesh>
          ) : (
            <Slab cx={x - w * 0.15} cz={z + d * 0.1} w={w * 0.4} d={d * 0.35} y={h + 0.43} t={0.7} />
          )}
        </group>
      );
  }
}

function Awnings({ s, faces }: { s: Spec; faces: boolean[] }) {
  const items: Array<{ p: [number, number, number]; r: number; len: number }> = [];
  const y = 2.05;
  if (faces[0]) items.push({ p: [s.x + s.w / 2 + 0.45, y, s.z], r: -Math.PI / 2, len: s.d * 0.8 });
  if (faces[1]) items.push({ p: [s.x - s.w / 2 - 0.45, y, s.z], r: Math.PI / 2, len: s.d * 0.8 });
  if (faces[2]) items.push({ p: [s.x, y, s.z + s.d / 2 + 0.45], r: 0, len: s.w * 0.8 });
  if (faces[3]) items.push({ p: [s.x, y, s.z - s.d / 2 - 0.45], r: Math.PI, len: s.w * 0.8 });
  return (
    <>
      {items.map((a, i) => (
        <group key={i} position={a.p} rotation-y={a.r}>
          <mesh rotation-x={0.45} castShadow>
            <boxGeometry args={[a.len, 0.05, 1.0]} />
            <meshStandardMaterial color="#ece7dc" roughness={1} />
          </mesh>
        </group>
      ))}
    </>
  );
}

/** Hand-placed buildings near the crossroads, plus a filler ring further out. */
function cityPlan(): Spec[] {
  const rand = rng(11);
  let seed = 1;
  const S = (x: number, z: number, w: number, d: number, h: number, kind: Kind): Spec => ({ x, z, w, d, h, kind, seed: seed++ * 13 });
  const plan: Spec[] = [
    // far quadrant (-x, -z): the tall downtown
    S(-10.2, -10.2, 7, 7, 30, 'deco'),
    S(-18.5, -9.2, 5, 5.5, 20, 'tower'),
    S(-9.5, -18.6, 6, 5.5, 15, 'gable'),
    S(-17.5, -17.5, 5.5, 5.5, 12, 'block'),
    // left quadrant (-x, +z)
    S(-9.2, 9.0, 5.5, 5, 19, 'tower'),
    S(-9.0, 15.6, 5, 5.5, 10, 'gable'),
    S(-16.2, 8.6, 6, 4.4, 4.2, 'shop'),
    S(-16.5, 15.5, 5.5, 5.5, 8, 'block'),
    // right quadrant (+x, -z)
    S(9.6, -9.6, 6.2, 6.2, 16, 'deco'),
    S(16.8, -8.8, 5, 4.6, 11, 'gable'),
    S(8.8, -16.4, 4.8, 5, 4.4, 'shop'),
    S(16.4, -16.4, 5.5, 5.5, 13, 'block'),
    // near quadrant (+x, +z): kept low, with a market square on the corner
    S(16.0, 8.6, 6.5, 4.4, 4.2, 'shop'),
    S(8.6, 17.0, 4.4, 6.5, 4.2, 'shop'),
  ];
  // filler further out, lower towards the camera
  for (const sx of [1, -1]) {
    for (const sz of [1, -1]) {
      const nearCam = sx > 0 && sz > 0;
      for (const [u, v] of [
        [23.5, 8.8],
        [30.5, 8.8],
        [23.5, 16.2],
        [30.5, 16.2],
        [8.8, 23.5],
        [8.8, 30.5],
        [16.2, 23.5],
        [16.2, 30.5],
        [23.5, 23.5],
        [30.5, 30.5],
        [23.5, 30.5],
        [30.5, 23.5],
      ]) {
        // the corner nearest the camera stays low so it never hides the crossroads
        if (nearCam && u + v < 34) continue;
        const h = nearCam ? 3.5 + rand() * 2 : 5 + rand() * (u + v < 40 ? 12 : 8);
        const kinds: Kind[] = nearCam ? ['shop', 'block'] : ['block', 'gable', 'block', 'tower'];
        const kind = kinds[Math.floor(rand() * kinds.length)];
        plan.push(S(sx * u, sz * v, 5 + rand() * 0.8, 5 + rand() * 0.8, kind === 'shop' ? 4.2 : h, kind));
      }
    }
  }
  return plan;
}

// ---------------------------------------------------------------- street furniture

function Lamps({ glow }: { glow: THREE.Texture }) {
  const spots = useMemo(() => {
    const out: Array<{ x: number; z: number; r: number }> = [];
    for (const s of [9.5, 17.5, 25.5, 33]) {
      for (const sign of [1, -1]) {
        for (const side of [1, -1]) {
          // right at the kerb, clear of where people walk
          out.push({ x: sign * s, z: side * (ROAD_HALF + 0.22), r: side > 0 ? Math.PI / 2 : -Math.PI / 2 });
          out.push({ x: side * (ROAD_HALF + 0.22), z: sign * s, r: side > 0 ? Math.PI : 0 });
        }
      }
    }
    return out;
  }, []);
  return (
    <>
      {spots.map((l, i) => (
        <group key={i} position={[l.x, 0.18, l.z]} rotation-y={l.r}>
          <mesh position={[0, 1.6, 0]} castShadow>
            <cylinderGeometry args={[0.05, 0.07, 3.2, 6]} />
            <meshStandardMaterial color={PAPER} roughness={1} />
          </mesh>
          <mesh position={[0.35, 3.15, 0]}>
            <boxGeometry args={[0.7, 0.06, 0.06]} />
            <meshStandardMaterial color={PAPER} roughness={1} />
          </mesh>
          <mesh position={[0.68, 3.02, 0]}>
            <boxGeometry args={[0.22, 0.16, 0.18]} />
            <meshStandardMaterial color="#fff3d6" emissive={WARM} emissiveIntensity={2.2} />
          </mesh>
          <mesh rotation-x={-Math.PI / 2} position={[0.6, 0.02, 0]}>
            <planeGeometry args={[4.2, 4.2]} />
            <meshBasicMaterial map={glow} transparent opacity={0.55} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
          </mesh>
        </group>
      ))}
    </>
  );
}

const LIGHT_ON = { red: '#ff4a3d', amber: '#ffb02e', green: '#45d36a' };

/** Traffic lights on each corner, one head per road, following the cycle. */
function TrafficLights() {
  const sim = useSim();
  const mats = useRef<Array<{ axis: 'x' | 'z'; color: keyof typeof LIGHT_ON; m: THREE.MeshStandardMaterial | null }>>([]);
  const corners: Array<[number, number]> = [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ];
  useFrame(() => {
    const { phase } = signalAt(sim.current.t);
    for (const l of mats.current) {
      if (!l.m) continue;
      const green = greenFor(l.axis, phase);
      const amber = phase === (l.axis === 'x' ? 'ew-amber' : 'ns-amber');
      const on = l.color === 'green' ? green : l.color === 'amber' ? amber : !green && !amber;
      l.m.emissiveIntensity = on ? 2.4 : 0;
      l.m.color.set(on ? LIGHT_ON[l.color] : '#4b4a48');
    }
  });
  let n = 0;
  const head = (axis: 'x' | 'z', rotY: number, key: string) => (
    <group key={key} rotation-y={rotY} position={[0, 3.0, 0]}>
      <mesh position={[0.25, 0, 0]} castShadow>
        <boxGeometry args={[0.22, 0.75, 0.24]} />
        <meshStandardMaterial color={PAPER} roughness={1} />
      </mesh>
      {(['red', 'amber', 'green'] as const).map((c, k) => {
        const idx = n++;
        return (
          <mesh key={c} position={[0.37, 0.22 - k * 0.22, 0]}>
            <sphereGeometry args={[0.07, 10, 8]} />
            <meshStandardMaterial
              ref={(m) => {
                mats.current[idx] = { axis, color: c, m };
              }}
              color="#4b4a48"
              emissive={LIGHT_ON[c]}
              emissiveIntensity={0}
            />
          </mesh>
        );
      })}
    </group>
  );
  return (
    <>
      {corners.map(([sx, sz]) => (
        <group key={`${sx}${sz}`} position={[sx * (ROAD_HALF + 0.2), 0.18, sz * (ROAD_HALF + 0.2)]}>
          <mesh position={[0, 1.6, 0]} castShadow>
            <cylinderGeometry args={[0.06, 0.07, 3.2, 6]} />
            <meshStandardMaterial color={PAPER} roughness={1} />
          </mesh>
          {/* one head faces traffic on the x-road, one the z-road */}
          {head('x', sx > 0 ? 0 : Math.PI, 'x')}
          {head('z', sz > 0 ? -Math.PI / 2 : Math.PI / 2, 'z')}
        </group>
      ))}
    </>
  );
}

function Tree({ x, z, s = 1 }: { x: number; z: number; s?: number }) {
  return (
    <group position={[x, 0.18, z]} scale={s}>
      <mesh position={[0, 0.6, 0]} castShadow>
        <cylinderGeometry args={[0.07, 0.1, 1.2, 6]} />
        <meshStandardMaterial color={PAPER_SHADE} roughness={1} />
      </mesh>
      <mesh position={[0, 1.75, 0]} scale={[1, 1.25, 1]} castShadow receiveShadow>
        <icosahedronGeometry args={[0.8, 0]} />
        <meshStandardMaterial color="#eef0e4" roughness={1} flatShading />
      </mesh>
    </group>
  );
}

const PRODUCE = ['#d9533f', '#e9a03b', '#7fae55', '#f0d25a', '#c8473f'];

function Stall({ x, z, rot = 0, seed }: { x: number; z: number; rot?: number; seed: number }) {
  const rand = rng(seed);
  const fruit = Array.from({ length: 14 }, (_, i) => ({
    x: -0.65 + (i % 7) * 0.22 + (rand() - 0.5) * 0.05,
    z: -0.15 + Math.floor(i / 7) * 0.28,
    c: PRODUCE[Math.floor(rand() * PRODUCE.length)],
  }));
  return (
    <group position={[x, 0.18, z]} rotation-y={rot}>
      <mesh position={[0, 0.45, 0]} castShadow receiveShadow>
        <boxGeometry args={[1.8, 0.9, 0.9]} />
        <meshStandardMaterial color={PAPER} roughness={1} />
      </mesh>
      {fruit.map((f, i) => (
        <mesh key={i} position={[f.x, 0.98, f.z]} castShadow>
          <icosahedronGeometry args={[0.09, 0]} />
          <meshStandardMaterial color={f.c} roughness={1} flatShading />
        </mesh>
      ))}
      {[-0.85, 0.85].map((px) =>
        [-0.4, 0.4].map((pz) => (
          <mesh key={`${px}${pz}`} position={[px, 1.15, pz]}>
            <boxGeometry args={[0.05, 2.3, 0.05]} />
            <meshStandardMaterial color={PAPER} roughness={1} />
          </mesh>
        )),
      )}
      <mesh position={[0, 2.35, 0.1]} rotation-x={0.3} castShadow>
        <boxGeometry args={[2.1, 0.05, 1.4]} />
        <meshStandardMaterial color="#ece7dc" roughness={1} />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------- vehicles

function Car({ v, tone }: { v: Vehicle; tone: string }) {
  const g = useRef<THREE.Group>(null);
  useFrame(() => {
    const o = g.current;
    if (!o) return;
    const p = vehiclePose(v);
    o.position.set(p.x, 0, p.z);
    o.rotation.y = p.heading;
    // hide while wrapping round the end of the board
    o.visible = Math.abs(v.p) < ROAD_END - 1.5;
  });
  const bus = v.length > 4;
  const side = useMemo(() => (bus ? busSideTexture() : null), [bus]);
  const wheels: Array<[number, number]> = bus
    ? [
        [-1.8, 0.7],
        [-1.8, -0.7],
        [1.8, 0.7],
        [1.8, -0.7],
      ]
    : [
        [-0.8, 0.55],
        [-0.8, -0.55],
        [0.8, 0.55],
        [0.8, -0.55],
      ];
  return (
    <group ref={g}>
      {bus ? (
        <mesh position={[0, 1.15, 0]} castShadow receiveShadow>
          <boxGeometry args={[5.6, 1.9, 1.7]} />
          <meshStandardMaterial attach="material-0" color={tone} roughness={1} />
          <meshStandardMaterial attach="material-1" color={tone} roughness={1} />
          <meshStandardMaterial attach="material-2" color={tone} roughness={1} />
          <meshStandardMaterial attach="material-3" color={tone} roughness={1} />
          <meshStandardMaterial attach="material-4" map={side} roughness={1} />
          <meshStandardMaterial attach="material-5" map={side} roughness={1} />
        </mesh>
      ) : (
        <>
          <mesh position={[0, 0.5, 0]} castShadow receiveShadow>
            <boxGeometry args={[2.5, 0.55, 1.25]} />
            <meshStandardMaterial color={tone} roughness={1} />
          </mesh>
          <mesh position={[-0.15, 0.98, 0]} castShadow>
            <boxGeometry args={[1.35, 0.45, 1.1]} />
            <meshStandardMaterial color="#d6d2c8" roughness={1} />
          </mesh>
        </>
      )}
      {wheels.map(([wx, wz], i) => (
        <mesh key={i} position={[wx, 0.28, wz]} rotation-x={Math.PI / 2}>
          <cylinderGeometry args={[0.28, 0.28, 0.2, 10]} />
          <meshStandardMaterial color="#5c5b58" roughness={1} />
        </mesh>
      ))}
      {/* headlights and tail lights */}
      {[-0.4, 0.4].map((wz) => (
        <group key={wz}>
          <mesh position={[v.length / 2, bus ? 0.55 : 0.52, wz]}>
            <boxGeometry args={[0.04, 0.12, 0.2]} />
            <meshStandardMaterial color="#fff6dc" emissive={WARM} emissiveIntensity={2} />
          </mesh>
          <mesh position={[-v.length / 2, bus ? 0.55 : 0.52, wz]}>
            <boxGeometry args={[0.04, 0.1, 0.18]} />
            <meshStandardMaterial color="#ff6b5a" emissive="#ff3b2b" emissiveIntensity={1.5} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

// ---------------------------------------------------------------- people

const BODY = new THREE.CylinderGeometry(0.15, 0.21, 0.58, 6);
const HEAD = new THREE.IcosahedronGeometry(0.14, 0);
const LIMB = new THREE.BoxGeometry(0.1, 0.62, 0.11);
const ARM = new THREE.BoxGeometry(0.08, 0.5, 0.08);

/** A paper person. `get` returns who they are this frame (null: nobody in this slot right now). */
function Person({ get, tone }: { get: () => Walker | null; tone: string }) {
  const g = useRef<THREE.Group>(null);
  const legs = [useRef<THREE.Group>(null), useRef<THREE.Group>(null)];
  const arms = [useRef<THREE.Group>(null), useRef<THREE.Group>(null)];
  useFrame(() => {
    const o = g.current;
    if (!o) return;
    const w = get();
    o.visible = !!w && !w.done;
    if (!w) return;
    o.position.set(w.x, 0.18, w.z);
    o.rotation.y = w.heading;
    const swing = w.waiting ? 0 : Math.sin(w.stride * 4.2) * 0.5;
    o.position.y = 0.18 + (w.waiting ? 0 : Math.abs(Math.cos(w.stride * 4.2)) * 0.04);
    legs[0].current?.rotation.set(0, 0, swing);
    legs[1].current?.rotation.set(0, 0, -swing);
    arms[0].current?.rotation.set(0, 0, -swing * 0.8);
    arms[1].current?.rotation.set(0, 0, swing * 0.8);
  });
  const mat = <meshStandardMaterial color={tone} roughness={1} flatShading />;
  return (
    <group ref={g} scale={1.25}>
      {[-0.08, 0.08].map((z, i) => (
        <group key={z} ref={legs[i]} position={[0, 0.66, z]}>
          <mesh geometry={LIMB} position={[0, -0.31, 0]} castShadow>
            {mat}
          </mesh>
        </group>
      ))}
      <mesh geometry={BODY} position={[0, 0.95, 0]} castShadow>
        {mat}
      </mesh>
      {[-0.22, 0.22].map((z, i) => (
        <group key={z} ref={arms[i]} position={[0, 1.2, z]}>
          <mesh geometry={ARM} position={[0, -0.24, 0]} castShadow>
            {mat}
          </mesh>
        </group>
      ))}
      <mesh geometry={HEAD} position={[0, 1.42, 0]} castShadow>
        {mat}
      </mesh>
    </group>
  );
}

function Bystander({ x, z, rot, seed }: { x: number; z: number; rot: number; seed: number }) {
  // a still walker: standing, chatting or shopping
  const w = useMemo<Walker>(() => ({ ...makeWalker([{ to: [x, z], cross: false }], 0), heading: rot, waiting: true }), [x, z, rot]);
  return <Person get={() => w} tone={seed % 3 ? PAPER : '#ebe5d8'} />;
}

function Postys() {
  const sim = useSim();
  const refs = useRef<Array<THREE.Group | null>>([]);
  useFrame((state) => {
    sim.current.postys.forEach((w, i) => {
      const o = refs.current[i];
      if (!o) return;
      o.position.set(w.x, 0.18 + (w.waiting ? 0 : Math.abs(Math.sin(state.clock.elapsedTime * 9 + i)) * 0.02), w.z);
      o.rotation.y = w.heading;
    });
  });
  return (
    <>
      {FLEET.map((c, i) => (
        <group key={i} ref={(o) => (refs.current[i] = o)} scale={2}>
          <RobotModel status="navigating" colors={c} />
        </group>
      ))}
    </>
  );
}

/**
 * Origami birds flying down the street canyons, above the roads. Nothing is built
 * over a road, so they can't fly into a building, and they stay well above the
 * lamps, traffic lights and buses.
 */
function Birds() {
  const birds = useMemo(() => {
    const rand = rng(17);
    return Array.from({ length: 7 }, (_, i) => ({
      axis: (i % 2 === 0 ? 'x' : 'z') as 'x' | 'z',
      dir: rand() < 0.5 ? 1 : -1,
      lateral: (rand() - 0.5) * 3.5, // stays within the road's width
      y: 9 + rand() * 6,
      speed: 3 + rand() * 2,
      start: rand() * BASE * 2,
      phase: rand() * 10,
    }));
  }, []);
  const refs = useRef<Array<THREE.Group | null>>([]);
  const wings = useRef<Array<THREE.Group | null>>([]);
  useFrame((state) => {
    const t = state.clock.elapsedTime;
    birds.forEach((b, i) => {
      const o = refs.current[i];
      if (!o) return;
      const along = (((b.start + t * b.speed) % (BASE * 2)) - BASE) * b.dir;
      const weave = Math.sin(t * 0.8 + b.phase) * 0.8;
      const across = b.lateral + weave;
      if (b.axis === 'x') o.position.set(along, b.y + Math.sin(t * 1.3 + b.phase) * 0.5, across);
      else o.position.set(across, b.y + Math.sin(t * 1.3 + b.phase) * 0.5, along);
      // nose (+z in the wing geometry) along the direction of flight
      o.rotation.y = b.axis === 'x' ? (b.dir > 0 ? Math.PI / 2 : -Math.PI / 2) : b.dir > 0 ? 0 : Math.PI;
      // fade out over the edge of the board instead of popping
      o.visible = Math.abs(along) < BASE - 1;
      const flap = Math.sin(t * 7 + i * 2) * 0.6;
      wings.current[i * 2]?.rotation.set(0, 0, flap);
      wings.current[i * 2 + 1]?.rotation.set(0, 0, -flap);
    });
  });
  // one wing: a paper triangle from the body out to the tip
  const wing = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.35, 0, 0, -0.25, 0.8, 0.05, -0.05], 3));
    g.computeVertexNormals();
    return g;
  }, []);
  return (
    <>
      {birds.map((_, i) => (
        <group key={i} ref={(o) => (refs.current[i] = o)} scale={1.2}>
          <group ref={(o) => (wings.current[i * 2] = o)}>
            <mesh geometry={wing} castShadow>
              <meshStandardMaterial color={PAPER} side={THREE.DoubleSide} flatShading roughness={1} />
            </mesh>
          </group>
          <group ref={(o) => (wings.current[i * 2 + 1] = o)} scale={[-1, 1, 1]}>
            <mesh geometry={wing} castShadow>
              <meshStandardMaterial color={PAPER} side={THREE.DoubleSide} flatShading roughness={1} />
            </mesh>
          </group>
          <mesh position={[0, -0.02, 0.05]} rotation-x={Math.PI / 2}>
            <coneGeometry args={[0.07, 0.6, 4]} />
            <meshStandardMaterial color={PAPER_SHADE} flatShading roughness={1} />
          </mesh>
        </group>
      ))}
    </>
  );
}

// ---------------------------------------------------------------- camera + scene

const TARGET = new THREE.Vector3(0, 3, 0);

/**
 * The camera drifts slowly round the model and leans with the pointer. On Order
 * (`leaving`) it lets go and pulls up and away, faster and faster, tipping to look
 * straight down at the crossroads: the same move as the old town's, so the Order
 * transition's paper map (LandingGlobe) takes over at the same speed.
 */
function CameraRig({ still, leaving }: { still: boolean; leaving: boolean }) {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const parallax = useParallax(still);
  const from = useRef<{ pos: THREE.Vector3; t0: number } | null>(null);
  useFrame((state) => {
    if (leaving) {
      from.current ??= { pos: camera.position.clone(), t0: state.clock.elapsedTime };
      const p = Math.min(1, (state.clock.elapsedTime - from.current.t0) / LEAVE_TIME);
      const e = p * p;
      const f = from.current.pos;
      const height = f.y * (220 / f.y) ** e;
      // swing in over the crossroads as it rises, so the view tips to straight down
      const k = 1 - Math.min(1, p * 1.1) ** 2 * (3 - 2 * Math.min(1, p * 1.1));
      camera.position.set(f.x * k * (height / f.y) ** 0.3, height, f.z * k * (height / f.y) ** 0.3 + 0.001);
      camera.lookAt(0, 0, 0);
      return;
    }
    from.current = null;
    const t = still ? 0 : state.clock.elapsedTime;
    // a slow drift round the model, nudged by the pointer
    const az = 0.55 + Math.sin(t * 0.04) * 0.12 + parallax.current.x * 0.12;
    const el = 0.66 + parallax.current.y * 0.06;
    // step back on narrow screens so the crossroads still fits
    const r = 62 * Math.max(1, 1.25 / Math.max(0.5, size.width / size.height));
    camera.position.set(TARGET.x + r * Math.cos(el) * Math.sin(az), TARGET.y + r * Math.sin(el), TARGET.z + r * Math.cos(el) * Math.cos(az));
    camera.lookAt(TARGET);
  });
  return null;
}

/** A warm grey backdrop, like the photo's studio paper. */
export const CITY_BACKGROUND = 'radial-gradient(ellipse 110% 85% at 50% 35%, #77736e 0%, #5b5854 55%, #43413e 100%)';

function City({ still, leaving }: { still: boolean; leaving: boolean }) {
  const initial = useMemo(makeSim, []);
  const sim = useRef<Sim>(initial);
  sim.current.still = still;
  const plan = useMemo(cityPlan, []);
  const glow = useMemo(glowTexture, []);
  const tones = useMemo(() => {
    const rand = rng(3);
    return {
      cars: sim.current.vehicles.map((v) => (v.length > 4 ? PAPER : ['#f4f1ea', '#ebe5d8', '#f4f1ea', '#e2dccf'][Math.floor(rand() * 4)])),
      people: sim.current.crowd.slots.map(() => (rand() < 0.7 ? PAPER : '#ebe5d8')),
    };
  }, []);
  useEffect(() => () => faceCache.forEach((f) => (f.map.dispose(), f.emissive.dispose())), []);

  return (
    <SimContext.Provider value={sim}>
      <Simulation />
      <CameraRig still={still} leaving={leaving} />
      <Ground />
      {plan.map((s) => (
        <Building key={s.seed} s={s} />
      ))}
      <Lamps glow={glow} />
      <TrafficLights />
      {/* market square on the near corner */}
      <Stall x={8.6} z={8.4} seed={1} />
      <Stall x={11.4} z={8.4} seed={2} />
      <Stall x={8.6} z={11.2} rot={Math.PI / 2} seed={3} />
      <Bystander x={8.6} z={9.3} rot={-Math.PI / 2} seed={1} />
      <Bystander x={11.6} z={9.4} rot={-Math.PI / 2 + 0.4} seed={2} />
      <Bystander x={12.5} z={11.6} rot={Math.PI * 0.75} seed={3} />
      <Bystander x={12.0} z={12.4} rot={-Math.PI / 4} seed={4} />
      {[
        [13.5, 6.0],
        [21, 6.0],
        [6.0, 13.5],
        [6.0, 21],
        [-13.5, 6.0],
        [-21, 6.0],
        [-6.0, 13.5],
        [-6.0, 21],
        [13.5, -6.0],
        [21, -6.0],
        [-13.5, -6.0],
        [6.0, -13.5],
        [-6.0, -21],
        [13, 13],
        [16, 14.5],
        [14.5, 17.5],
        [18.5, 18],
      ].map(([x, z], i) => (
        <Tree key={i} x={x} z={z} s={0.9 + (i % 3) * 0.12} />
      ))}
      {sim.current.vehicles.map((v, i) => (
        <Car key={i} v={v} tone={tones.cars[i]} />
      ))}
      {sim.current.crowd.slots.map((_, i) => (
        <Person key={i} get={() => sim.current.crowd.slots[i]} tone={tones.people[i]} />
      ))}
      <Postys />
      <Birds />
    </SimContext.Provider>
  );
}

export type PaperCitySceneProps = {
  className?: string;
  style?: CSSProperties;
  /** Order pressed: the camera pulls up and away (see CameraRig). */
  leaving?: boolean;
};

/**
 * The living paper city, ready to drop into a sized, positioned container
 * (e.g. `absolute inset-0`) with UI laid on top.
 */
export function PaperCityScene({ className, style, leaving = false }: PaperCitySceneProps) {
  const reduced = usePrefersReducedMotion();
  return (
    <div className={className} style={{ background: CITY_BACKGROUND, ...style }}>
      <Canvas shadows dpr={[1, 2]} camera={{ fov: 30, near: 1, far: 700, position: [30, 35, 40] }}>
        <fog attach="fog" args={['#5b5854', leaving ? 300 : 70, leaving ? 700 : 130]} />
        <hemisphereLight args={['#fffaf2', '#a39d94', 2.4]} />
        <directionalLight
          position={[-22, 34, -8]}
          intensity={3.4}
          color="#fff3e2"
          castShadow
          shadow-mapSize={[2048, 2048]}
          shadow-bias={-0.0004}
          shadow-normalBias={0.03}
          shadow-camera-left={-45}
          shadow-camera-right={45}
          shadow-camera-top={45}
          shadow-camera-bottom={-45}
          shadow-camera-near={1}
          shadow-camera-far={120}
        />
        <City still={reduced} leaving={leaving} />
      </Canvas>
    </div>
  );
}
