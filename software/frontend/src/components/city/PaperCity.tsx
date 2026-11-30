import { Edges } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { type CSSProperties, type MutableRefObject, createContext, useContext, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { RobotModel } from '../map/RobotModel';
import { useParallax, usePrefersReducedMotion } from '../globe/Space';
import { LEAVE_TIME } from '../home/HomeScene';
import { PAPER, WARM, ginghamTexture, glowTexture, paperTexture, roadTexture } from './cityTextures';
import { buildingCutout, vehicleCutout, eiffelCutout, stallCutout, personCutout, birdCutout, benchCutout, fountainCutout, carouselCutout } from './cityCutouts';
import { type Cutout, pigeon as pigeonCutout, postBox as postBoxCutout, tree as treeCutout } from '../home/cutouts';
import {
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
 * An illustrated paper Paris: upright facade, car and tree cutouts surround
 * the same simulated crossroads, with illustrated people, market stalls, birds,
 * and a kraft-paper Eiffel Tower. World units are metres; traffic rules live in traffic.ts.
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
    const t = paperTexture('#f4e6cf', 9);
    t.repeat.set(40, 40);
    return t;
  }, []);
  const blockLen = FAR - ROAD_HALF;
  const quads: Array<[number, number]> = [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ];
  return (
    <group>
      {/* no base board: the model sits straight on Paris's paper ground (Surroundings) */}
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

type Kind = 'tower' | 'deco' | 'gable' | 'block' | 'shop' | 'paris';
type Spec = { x: number; z: number; w: number; d: number; h: number; kind: Kind; seed: number };

function PaperStandee({ c, width, position, shadow = true }: {
  c: Cutout; width: number; position: [number, number, number]; shadow?: boolean;
}) {
  const facing = useRef<THREE.Group>(null);
  const height = width * c.aspect;
  useFrame(({ camera }) => {
    if (facing.current) facing.current.rotation.y = Math.atan2(camera.position.x - position[0], camera.position.z - position[2]);
  });
  return (
    <group position={position}>
      {shadow && <mesh rotation-x={-Math.PI / 2} position={[0, .015, 0]} scale={[width * .45, width * .18, 1]}>
        <circleGeometry args={[1, 24]} />
        <meshBasicMaterial color="#514151" transparent opacity={.13} depthWrite={false} />
      </mesh>}
      <group ref={facing}>
        <mesh position={[0, height * (.5 - c.padFrac), 0]}>
          <planeGeometry args={[width, height]} />
          <meshBasicMaterial map={c.tex} transparent alphaTest={.08} side={THREE.DoubleSide} toneMapped={false} />
        </mesh>
      </group>
    </group>
  );
}

/** An illustrated Paris facade, cut from one sheet rather than a solid block. */
function Building({ s }: { s: Spec }) {
  const width = Math.max(s.w, s.d) * 1.12;
  const c = useMemo(() => buildingCutout(s.kind, s.seed, s.h / width), [s.kind, s.seed, s.h, width]);
  useEffect(() => () => c.tex.dispose(), [c]);
  return <PaperStandee c={c} width={width} position={[s.x, .18, s.z]} />;
}

/** Hand-placed buildings near the crossroads, plus a filler ring further out. */
function cityPlan(): Spec[] {
  const rand = rng(11);
  let seed = 1;
  const S = (x: number, z: number, w: number, d: number, h: number, kind: Kind): Spec => ({ x, z, w, d, h, kind, seed: seed++ * 13 });
  const plan: Spec[] = [
    // far quadrant (-x, -z): Haussmann blocks
    S(-10.2, -10.2, 7, 7, 14, 'paris'),
    S(-18.5, -9.2, 5, 5.5, 11, 'paris'),
    S(-9.5, -18.6, 6, 5.5, 12, 'paris'),
    S(-17.5, -17.5, 5.5, 5.5, 10, 'paris'),
    // left quadrant (-x, +z)
    S(-9.2, 9.0, 5.5, 5, 12, 'paris'),
    S(-9.0, 15.6, 5, 5.5, 10, 'gable'),
    S(-16.2, 8.6, 6, 4.4, 4.2, 'shop'),
    S(-16.5, 15.5, 5.5, 5.5, 9, 'paris'),
    // right quadrant (+x, -z)
    S(9.6, -9.6, 6.2, 6.2, 13, 'paris'),
    S(16.8, -8.8, 5, 4.6, 11, 'gable'),
    S(8.8, -16.4, 4.8, 5, 4.4, 'shop'),
    S(16.4, -16.4, 5.5, 5.5, 12, 'paris'),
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
        if (nearCam && (u + v < 34 || (u < 26 && v > 26))) continue;
        const h = nearCam ? 3.5 + rand() * 2 : 5 + rand() * (u + v < 40 ? 12 : 8);
        const kinds: Kind[] = nearCam ? ['shop'] : ['paris', 'gable', 'paris', 'block'];
        const kind = kinds[Math.floor(rand() * kinds.length)];
        plan.push(S(sx * u, sz * v, 5 + rand() * 0.8, 5 + rand() * 0.8, kind === 'shop' ? 4.2 : kind === 'paris' ? Math.min(h, 12) + 2 : h, kind));
      }
    }
  }
  // Leave a small plaza around the tower and an open view from the crossroads.
  return plan.filter(s => !(s.x < -7 && s.x > -37 && s.z < -6 && s.z > -34));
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

/** The same little ink-and-paper trees as the original Posty landscape. */
function Tree({ x, z, s = 1 }: { x: number; z: number; s?: number }) {
  const seed = Math.abs(Math.round(x * 3 + z * 7));
  const c = useMemo(() => treeCutout(seed % 2, seed % 6 + 1), [seed]);
  useEffect(() => () => c.tex.dispose(), [c]);
  return <PaperStandee c={c} width={2.3 * s} position={[x, .18, z]} />;
}

function Stall({ x, z, seed, y = .18 }: { x: number; z: number; seed: number; y?: number }) {
  const c = useMemo(() => stallCutout(seed), [seed]);
  useEffect(() => () => c.tex.dispose(), [c]);
  return <PaperStandee c={c} width={2.5} position={[x, y, z]} />;
}

// ---------------------------------------------------------------- vehicles

function Car({ v, tone }: { v: Vehicle; tone: string }) {
  const group = useRef<THREE.Group>(null);
  const card = useRef<THREE.Mesh>(null);
  const bus = v.length > 4;
  const c = useMemo(() => vehicleCutout(bus, tone), [bus, tone]);
  const width = v.length + .15;
  const height = width * c.aspect;
  useEffect(() => () => c.tex.dispose(), [c]);
  useFrame(({ camera }) => {
    if (!group.current || !card.current) return;
    const p = vehiclePose(v);
    group.current.position.set(p.x, .05, p.z);
    group.current.rotation.y = Math.atan2(camera.position.x - p.x, camera.position.z - p.z);
    group.current.visible = Math.abs(v.p) < ROAD_END - 1.5;
    // The illustrated nose points along travel on screen, whichever road it is on.
    const right = camera.matrixWorld.elements;
    card.current.scale.x = (v.axis === 'x' ? right[0] : right[2]) * v.dir >= 0 ? 1 : -1;
  });
  return (
    <group ref={group}>
      <mesh rotation-x={-Math.PI / 2} scale={[width * .45, .45, 1]}>
        <circleGeometry args={[1, 24]} />
        <meshBasicMaterial color="#35415a" transparent opacity={.18} depthWrite={false} />
      </mesh>
      <mesh ref={card} position={[0, height * (.5 - c.padFrac), 0]}>
        <planeGeometry args={[width, height]} />
        <meshBasicMaterial map={c.tex} transparent alphaTest={.08} side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------- people

/** Illustrated pedestrians keep the same walking and crossing simulation. */
function Person({ get, tone, y = .18 }: { get: () => Walker | null; tone: string; y?: number }) {
  const g = useRef<THREE.Group>(null);
  const card = useRef<THREE.Mesh>(null);
  const c = useMemo(() => personCutout(tone), [tone]);
  const width = .94, height = width * c.aspect;
  useEffect(() => () => c.tex.dispose(), [c]);
  useFrame(({ camera }) => {
    const o = g.current, w = get();
    if (!o) return;
    o.visible = !!w && !w.done;
    if (!w) return;
    o.position.set(w.x, y + (w.waiting ? 0 : Math.abs(Math.sin(w.stride * 4.2)) * .06), w.z);
    o.rotation.y = Math.atan2(camera.position.x-w.x, camera.position.z-w.z);
    if (card.current) {
      card.current.rotation.z = w.waiting ? 0 : Math.sin(w.stride * 4.2) * .035;
      const right = camera.matrixWorld.elements;
      card.current.scale.x = Math.cos(w.heading)*right[0]-Math.sin(w.heading)*right[2] >= 0 ? 1 : -1;
    }
  });
  return <group ref={g}>
    <mesh ref={card} position={[0, height*(.5-c.padFrac), 0]}>
      <planeGeometry args={[width, height]} />
      <meshBasicMaterial map={c.tex} transparent alphaTest={.08} side={THREE.DoubleSide} toneMapped={false} />
    </mesh>
  </group>;
}

function Bystander({ x, z, rot, seed, y }: { x: number; z: number; rot: number; seed: number; y?: number }) {
  // a still walker: standing, chatting or shopping
  const w = useMemo<Walker>(() => ({ ...makeWalker([{ to: [x, z], cross: false }], 0), heading: rot, waiting: true }), [x, z, rot]);
  return <Person get={() => w} tone={['#6e8eae', '#c79561', '#72917b'][seed % 3]} y={y} />;
}

function Postys() {
  const sim = useSim();
  const refs = useRef<Array<THREE.Group | null>>([]);
  useFrame(() => {
    sim.current.postys.forEach((w, i) => {
      const o = refs.current[i];
      if (!o) return;
      o.position.set(w.x, 0.18 + (w.waiting ? 0 : Math.abs(Math.sin(sim.current.t * 9 + i)) * 0.02), w.z);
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
 * Illustrated paper birds flying down the street canyons, above the roads. Nothing is built
 * over a road, so they can't fly into a building, and they stay well above the
 * lamps, traffic lights and buses.
 */
function Birds() {
  const sim = useSim();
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
  const c = useMemo(() => birdCutout(), []);
  useEffect(() => () => c.tex.dispose(), [c]);
  useFrame(({ camera }) => {
    const t = sim.current.t;
    birds.forEach((b, i) => {
      const o = refs.current[i];
      if (!o) return;
      const along = (((b.start + t * b.speed) % (BASE * 2)) - BASE) * b.dir;
      const weave = Math.sin(t * 0.8 + b.phase) * 0.8;
      const across = b.lateral + weave;
      if (b.axis === 'x') o.position.set(along, b.y + Math.sin(t * 1.3 + b.phase) * 0.5, across);
      else o.position.set(across, b.y + Math.sin(t * 1.3 + b.phase) * 0.5, along);
      o.rotation.y = Math.atan2(camera.position.x-o.position.x, camera.position.z-o.position.z);
      o.rotation.z = Math.sin(t*3+b.phase)*.08;
      const right = camera.matrixWorld.elements;
      o.scale.x = (b.axis === 'x' ? right[0] : right[2])*b.dir >= 0 ? 1 : -1;
      o.visible = Math.abs(along) < BASE - 1;
    });
  });
  return (
    <>
      {birds.map((_, i) => (
        <group key={i} ref={(o) => (refs.current[i] = o)} scale={1.2}>
          <mesh>
            <planeGeometry args={[1.9, 1.9*c.aspect]} />
            <meshBasicMaterial map={c.tex} transparent alphaTest={.08} side={THREE.DoubleSide} toneMapped={false} />
          </mesh>
        </group>
      ))}
    </>
  );
}

// ---------------------------------------------------------------- the Eiffel Tower

/** A center-left landmark, visible within the portrait camera's skyline. */
const EIFFEL_AT: [number, number] = [-25, -20.5];
const EIFFEL_WIDE: [number, number] = [-31, -17.3];
/** where the tower stands on this screen: further left on wide screens so it clears the title */
function useTowerAt(): [number, number] {
  const wide = useThree(({ size }) => size.width / size.height > 1.1);
  return wide ? EIFFEL_WIDE : EIFFEL_AT;
}
function EiffelTower() {
  const [x, z] = useTowerAt();
  const c = useMemo(() => eiffelCutout(), []);
  useEffect(() => () => c.tex.dispose(), [c]);
  return <PaperStandee c={c} width={10} position={[x, .18, z]} />;
}

// ---------------------------------------------------------------- the park round the tower

/** The open square the city plan leaves round the tower (cityPlan, Surroundings). */
const PARK = { x0: -40, x1: -8.5, z0: -40, z1: -7.5 };
const LAWN = '#a9cf8e';
const LAWN_EDGE = '#82ab6c';
const STONE = '#e6dfd2';
const STONE_EDGE = '#c7bdaa';
/** the lawn's top, where the stone platforms sit */
const LAWN_TOP = 0.18 + 0.07;
const PLATFORM_TOP = LAWN_TOP + 0.07;

/** A flat piece of card lying on the ground: a rounded rectangle, or a circle when `round`. */
function groundShape(w: number, d: number, r: number, round: boolean) {
  const s = new THREE.Shape();
  if (round) {
    s.absarc(0, 0, w / 2, 0, Math.PI * 2, false);
    return s;
  }
  const x = -w / 2;
  const y = -d / 2;
  r = Math.min(r, w / 2, d / 2);
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + d - r);
  s.quadraticCurveTo(x + w, y + d, x + w - r, y + d);
  s.lineTo(x + r, y + d);
  s.quadraticCurveTo(x, y + d, x, y + d - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

/** A lawn or a stone platform: card with a darker cut edge, a few centimetres thick. */
function Patch({ x, z, y = 0.18, w, d = w, r = 0, round = false, fill, edge, map }: {
  x: number; z: number; y?: number; w: number; d?: number; r?: number; round?: boolean; fill: string; edge: string; map?: THREE.Texture;
}) {
  const geos = useMemo(
    () => [
      new THREE.ExtrudeGeometry(groundShape(w + 0.36, d + 0.36, r + 0.18, round), { depth: 0.04, bevelEnabled: false, curveSegments: 32 }),
      new THREE.ExtrudeGeometry(groundShape(w, d, r, round), { depth: 0.07, bevelEnabled: false, curveSegments: 32 }),
    ],
    [w, d, r, round],
  );
  useEffect(() => () => geos.forEach((g) => g.dispose()), [geos]);
  return (
    <group position={[x, y, z]} rotation-x={-Math.PI / 2}>
      <mesh geometry={geos[0]} receiveShadow>
        <meshStandardMaterial color={edge} roughness={1} />
      </mesh>
      <mesh geometry={geos[1]} receiveShadow>
        <meshStandardMaterial color={fill} map={map} roughness={1} />
      </mesh>
    </group>
  );
}

const FOUNTAIN_AT: [number, number] = [-14, -13];
const CAROUSEL_AT: [number, number] = [-14.5, -30];
/** a quiet round of benches at the back corner */
const BENCHES_AT: [number, number] = [-34, -34];
const PICNICS: Array<{ at: [number, number]; rot: number }> = [
  { at: [-21, -12], rot: 0.4 },
  { at: [-34, -9.5], rot: 1.2 },
  { at: [-23, -35], rot: 2.1 },
  { at: [-38, -26], rot: 0.8 },
  { at: [-11, -21.5], rot: 2.6 },
];
const PARK_TREES: Array<[number, number]> = [
  // an avenue of trees along the far edges, behind the tower
  ...Array.from({ length: 9 }, (_, i): [number, number] => [-41.6, -38 + i * 3.9]),
  ...Array.from({ length: 8 }, (_, i): [number, number] => [-36 + i * 3.9, -41.6]),
];

/**
 * The square round the tower: one big lawn, with round stone platforms on it for the tower,
 * a fountain, the carousel and a ring of benches, plus picnics and pigeons. All low, so
 * nothing hides the tower.
 */
function Park() {
  const tower = useTowerAt();
  const lawn = useMemo(() => {
    const t = paperTexture(LAWN, 31);
    t.repeat.set(0.14, 0.14);
    return t;
  }, []);
  const gingham = useMemo(() => {
    const t = ginghamTexture();
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(2, 2);
    return t;
  }, []);
  const art = useMemo(() => ({ bench: benchCutout(), fountain: fountainCutout(), carousel: carouselCutout(), pigeon: pigeonCutout(false), post: postBoxCutout() }), []);
  useEffect(
    () => () => {
      lawn.dispose();
      gingham.dispose();
      Object.values(art).forEach((c) => c.tex.dispose());
    },
    [lawn, gingham, art],
  );
  // picnics keep off the tower's platform (it moves with the screen shape)
  const picnics = PICNICS.filter((p) => Math.hypot(p.at[0] - tower[0], p.at[1] - tower[1]) > 8);
  const platform = (at: [number, number], size: number) => (
    <Patch x={at[0]} z={at[1]} y={LAWN_TOP} w={size} round fill={STONE} edge={STONE_EDGE} />
  );

  return (
    <group>
      <Patch x={(PARK.x0 + PARK.x1) / 2} z={(PARK.z0 + PARK.z1) / 2} w={PARK.x1 - PARK.x0} d={PARK.z1 - PARK.z0} r={2.4} fill={LAWN} edge={LAWN_EDGE} map={lawn} />

      {platform(tower, 12)}
      {/* tourists and pigeons at the tower's feet */}
      <Bystander x={tower[0] + 3.6} z={tower[1] + 3.6} rot={Math.PI} seed={2} y={PLATFORM_TOP} />
      <Bystander x={tower[0] + 4.3} z={tower[1] + 3.2} rot={Math.PI * 0.8} seed={0} y={PLATFORM_TOP} />
      {[
        [2.2, 3.4],
        [2.8, 3.9],
        [1.4, 3.8],
        [-2.6, 3.5],
      ].map(([dx, dz], i) => (
        <PaperStandee key={i} c={art.pigeon} width={0.55} position={[tower[0] + dx, PLATFORM_TOP, tower[1] + dz]} shadow={false} />
      ))}

      {platform(FOUNTAIN_AT, 6.4)}
      <PaperStandee c={art.fountain} width={3.4} position={[FOUNTAIN_AT[0], PLATFORM_TOP, FOUNTAIN_AT[1]]} />
      <PaperStandee c={art.bench} width={1.7} position={[FOUNTAIN_AT[0] - 2.3, PLATFORM_TOP, FOUNTAIN_AT[1] + 1.6]} />
      <PaperStandee c={art.bench} width={1.7} position={[FOUNTAIN_AT[0] + 2.4, PLATFORM_TOP, FOUNTAIN_AT[1] - 1.4]} />

      {platform(CAROUSEL_AT, 7)}
      <PaperStandee c={art.carousel} width={4.6} position={[CAROUSEL_AT[0], PLATFORM_TOP, CAROUSEL_AT[1]]} />
      <Stall x={CAROUSEL_AT[0] + 2.6} z={CAROUSEL_AT[1] + 2.2} seed={5} y={PLATFORM_TOP} />
      <Bystander x={CAROUSEL_AT[0] - 2.8} z={CAROUSEL_AT[1] + 1.6} rot={0.5} seed={1} y={PLATFORM_TOP} />

      {platform(BENCHES_AT, 5)}
      {[0, 1, 2].map((k) => {
        const a = 0.6 + k * 2.1;
        return <PaperStandee key={k} c={art.bench} width={1.6} position={[BENCHES_AT[0] + Math.cos(a) * 1.7, PLATFORM_TOP, BENCHES_AT[1] + Math.sin(a) * 1.7]} />;
      })}

      {picnics.map((p, i) => (
        <group key={i}>
          <mesh rotation={[-Math.PI / 2, 0, p.rot]} position={[p.at[0], LAWN_TOP + 0.01, p.at[1]]} receiveShadow>
            <planeGeometry args={[1.7, 1.3]} />
            <meshStandardMaterial map={gingham} roughness={1} />
          </mesh>
          <Bystander x={p.at[0] + 1} z={p.at[1] + 0.3} rot={Math.PI / 2 + i} seed={i} y={LAWN_TOP} />
          {i % 2 === 0 && <Bystander x={p.at[0] - 1.1} z={p.at[1] - 0.2} rot={-Math.PI / 2 + i} seed={i + 1} y={LAWN_TOP} />}
        </group>
      ))}
      <PaperStandee c={art.post} width={0.7} position={[PARK.x1 + 0.3, 0.18, PARK.z1 - 9]} />
      {PARK_TREES.map(([x, z], i) => (
        <Tree key={i} x={x} z={z} s={1 + (i % 3) * 0.1} />
      ))}
    </group>
  );
}

// ---------------------------------------------------------------- beyond the model

const FAR = 240;

/**
 * Paris carries on past the model: paper ground and roads to the horizon, with
 * layers of illustrated facades fading into the daylight haze.
 * So no edge of the model ever shows, even as the camera rises on Order.
 */
/** How far out the camera orbits on this screen (CameraRig steps back on narrow screens). */
function orbitRadius(width: number, height: number) {
  return CAM_R * Math.max(1, Math.min(1.65, 1.25 / Math.max(0.5, width / height))) * Math.cos(CAM_EL);
}

function Surroundings() {
  const size = useThree((st) => st.size);
  const camR = orbitRadius(size.width, size.height);
  const ground = useMemo(() => {
    const t = paperTexture('#efd9bd', 21);
    t.repeat.set(60, 60);
    return t;
  }, []);
  const road = useMemo(() => {
    const t = roadTexture();
    t.repeat.set(FAR / 2, 1);
    return t;
  }, []);
  const cards = useMemo(() => Array.from({ length: 6 }, (_, i) => buildingCutout(i % 3 === 0 ? 'gable' : 'paris', i * 13 + 2, 1.55, true)), []);
  useEffect(() => () => cards.forEach(c => c.tex.dispose()), [cards]);
  const rows = useMemo(() => {
    const rand = rng(77);
    const groups: Array<Array<{ x: number; z: number; width: number; height: number }>> = cards.map(() => []);
    let index = 0;
    for (let x = -FAR; x <= FAR; x += 13) {
      for (let z = -FAR; z <= FAR; z += 13) {
        const r = Math.hypot(x, z);
        const a = Math.atan2(x, z);
        const cameraSide = a > -.1 && a < 1.2;
        // Leave the foreground open; the distant facades form layered scenery behind the city.
        if ((Math.abs(x) < BASE + 5 && Math.abs(z) < BASE + 5) || Math.abs(x) < 8 || Math.abs(z) < 8 || r > FAR || (cameraSide && r < camR + 30)) continue;
        if (Math.hypot(x - EIFFEL_AT[0], z - EIFFEL_AT[1]) < 20) continue;
        groups[index++ % cards.length].push({ x: x + rand() * 2, z: z + rand() * 2, width: 11 + rand() * 3, height: 12 + rand() * 9 });
      }
    }
    return groups;
  }, [camR, cards]);
  const refs = useRef<Array<THREE.InstancedMesh | null>>([]);
  const transform = useMemo(() => new THREE.Object3D(), []);
  useFrame(({ camera }) => {
    rows.forEach((row, variant) => {
      const mesh = refs.current[variant];
      if (!mesh) return;
      row.forEach((b, i) => {
        transform.position.set(b.x, b.height * (.5 - cards[variant].padFrac), b.z);
        transform.rotation.set(0, Math.atan2(camera.position.x - b.x, camera.position.z - b.z), 0);
        transform.scale.set(b.width, b.height, 1);
        transform.updateMatrix();
        mesh.setMatrixAt(i, transform.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    });
  });
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position={[0, -0.02, 0]} receiveShadow>
        <circleGeometry args={[FAR * 2.6, 64]} />
        <meshStandardMaterial map={ground} roughness={1} />
      </mesh>
      {[0, Math.PI / 2].map((r) => (
        <mesh key={r} rotation={[-Math.PI / 2, 0, r]} position={[0, -0.005, 0]} receiveShadow>
          <planeGeometry args={[FAR * 2, ROAD_HALF * 2]} />
          <meshStandardMaterial map={road} roughness={1} />
        </mesh>
      ))}
      {cards.map((c, i) => (
        <instancedMesh key={i} ref={m => { refs.current[i] = m; }} args={[undefined, undefined, rows[i].length]} frustumCulled={false}>
          <planeGeometry />
          <meshBasicMaterial map={c.tex} transparent alphaTest={.15} side={THREE.DoubleSide} toneMapped={false} />
        </instancedMesh>
      ))}
    </group>
  );
}

/** A cloud cut from card: a flat lumpy outline, a little thickness, white edge. */
function cloudGeometry(seed: number) {
  const rand = rng(seed);
  const w = 19 + rand() * 7;
  const h = 7 + rand() * 2;
  const sh = new THREE.Shape();
  sh.moveTo(-0.38, 0);
  sh.bezierCurveTo(-0.54, 0, -0.55, 0.42, -0.39, 0.46);
  sh.bezierCurveTo(-0.41, 0.76, -0.19, 0.92, -0.09, 0.70);
  sh.bezierCurveTo(-0.03, 1.12, 0.28, 1.08, 0.31, 0.63);
  sh.bezierCurveTo(0.48, 0.72, 0.61, 0.20, 0.43, 0.08);
  sh.bezierCurveTo(0.36, -0.02, -0.24, 0, -0.38, 0);
  sh.closePath();
  const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.035, bevelEnabled: false, curveSegments: 24 });
  geo.scale(w, h, w);
  return geo;
}

/** Paper clouds and a paper sun hung in the blue sky, drifting slowly. */
function PaperSky() {
  const sim = useSim();
  const clouds = useMemo(
    () =>
      [
        { at: [-150, 36, -200], s: 1.2, seed: 1 },
        { at: [70, 44, -270], s: 1.0, seed: 2 },
        { at: [190, 34, -150], s: 1.1, seed: 3 },
        { at: [-250, 40, -40], s: 1.0, seed: 4 },
        { at: [-20, 32, -320], s: 1.4, seed: 5 },
        { at: [130, 52, -300], s: 0.8, seed: 6 },
      ].map((c) => ({ ...c, geo: cloudGeometry(c.seed) })),
    [],
  );
  const group = useRef<THREE.Group>(null);
  const camera = useThree((st) => st.camera);
  useFrame(() => {
    const g = group.current;
    if (!g) return;
    g.children.forEach((c, i) => {
      if (i >= clouds.length) return;
      c.position.x = clouds[i].at[0] + Math.sin(sim.current.t * 0.03 + i) * 12;
      c.lookAt(camera.position.x, c.position.y, camera.position.z);
    });
  });
  return (
    <group ref={group}>
      {clouds.map((c, i) => (
        <mesh key={i} geometry={c.geo} position={c.at as [number, number, number]} scale={c.s * 2.6}>
          <meshBasicMaterial color="#fffdf7" fog={false} />
          <Edges color="#a9c8d8" threshold={35} lineWidth={0.8} />
        </mesh>
      ))}
      {/* the sun, a disc of card low over the rooftops */}
      <mesh position={[-230, 30, -70]} onUpdate={(m) => m.lookAt(0, 30, 0)}>
        <circleGeometry args={[16, 48]} />
        <meshBasicMaterial color="#ffd49a" fog={false} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

const SKY: [number, string][] = [
  [-1, '#d6eaf2'],
  [0.02, '#d6eaf2'],
  [0.14, '#c7e6f4'],
  [0.38, '#b9dff2'],
  [0.7, '#add7ef'],
  [1, '#9bcde9'],
];

/** The blue sky, as one big paper bowl that meets the haze at the horizon. */
function SkyDome() {
  const geo = useMemo(() => {
    const g = new THREE.SphereGeometry(520, 48, 24);
    const pos = g.getAttribute('position');
    const colors: number[] = [];
    const c = new THREE.Color();
    const a = new THREE.Color();
    const b = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / 520;
      let k = 0;
      while (k < SKY.length - 2 && y > SKY[k + 1][0]) k++;
      const [y0, c0] = SKY[k];
      const [y1, c1] = SKY[k + 1];
      const t = Math.min(1, Math.max(0, (y - y0) / (y1 - y0)));
      c.copy(a.set(c0)).lerp(b.set(c1), t);
      colors.push(c.r, c.g, c.b);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    return g;
  }, []);
  const camera = useThree((st) => st.camera);
  const ref = useRef<THREE.Mesh>(null);
  useFrame(() => ref.current?.position.copy(camera.position));
  return (
    <mesh ref={ref} geometry={geo} renderOrder={-1}>
      <meshBasicMaterial vertexColors side={THREE.BackSide} fog={false} depthWrite={false} />
    </mesh>
  );
}

// ---------------------------------------------------------------- camera + scene

const TARGET = new THREE.Vector3(0, 5, 0);
/** A postcard view: low enough to see the rooftops, the blue sky and the Eiffel Tower. */
const CAM_FOV = 44;
const CAM_R = 46;
const CAM_EL = 0.24;

/**
 * The camera drifts slowly round the model and leans with the pointer. On Order
 * (`leaving`) it lets go and pulls up and away, faster and faster, tipping to look
 * straight down at the crossroads: the same move as the old town's, so the Order
 * transition's paper map (LandingGlobe) takes over at the same speed.
 */
function CameraRig({ still, leaving }: { still: boolean; leaving: boolean }) {
  const sim = useSim();
  const settledSize = useRef('');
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
    const viewport = `${size.width}:${size.height}`;
    if (still && settledSize.current === viewport) return;
    settledSize.current = viewport;
    const t = still ? 0 : sim.current.t;
    // a slow drift round the model, nudged by the pointer
    const az = 0.55 + Math.sin(t * 0.04) * 0.12 + parallax.current.x * 0.12;
    const el = CAM_EL + parallax.current.y * 0.04;
    // step back (and look down a little more) on narrow screens so the crossroads still fits
    const narrow = Math.max(1, Math.min(1.65, 1.25 / Math.max(0.5, size.width / size.height)));
    const r = CAM_R * narrow;
    camera.position.set(TARGET.x + r * Math.cos(el) * Math.sin(az), TARGET.y + r * Math.sin(el), TARGET.z + r * Math.cos(el) * Math.cos(az));
    camera.lookAt(TARGET);
  });
  return null;
}

/** A clear Paris day in pale blue paper. */
export const CITY_BACKGROUND = 'linear-gradient(180deg, #add7ef 0%, #c7e6f4 55%, #d6eaf2 100%)';
/** fog fades the far city into the sky right at the horizon (SkyDome) */
const FOG = '#d6eaf2';

/** Calls `onReady` once the scene has drawn a few frames (textures built, shaders compiled). */
function ReadySignal({ onReady }: { onReady?: () => void }) {
  const frames = useRef(0);
  const done = useRef(false);
  useFrame(() => {
    if (done.current || ++frames.current < 4) return;
    done.current = true;
    onReady?.();
  });
  return null;
}

function City({ still, leaving }: { still: boolean; leaving: boolean }) {
  const initial = useMemo(makeSim, []);
  const sim = useRef<Sim>(initial);
  sim.current.still = still;
  const plan = useMemo(cityPlan, []);
  const glow = useMemo(glowTexture, []);
  const tones = useMemo(() => {
    const rand = rng(3);
    return {
      cars: sim.current.vehicles.map((v) => (v.length > 4 ? '#9cc58a' : ['#e8705a', '#6f93cf', '#f2c14e', '#f6eddc', '#c98bb0'][Math.floor(rand() * 5)])),
      people: sim.current.crowd.slots.map(() => ['#e8705a', '#6f93cf', '#f2c14e', '#9cc58a', '#c98bb0', '#f6eddc'][Math.floor(rand() * 6)]),
    };
  }, []);

  return (
    <SimContext.Provider value={sim}>
      <Simulation />
      <CameraRig still={still} leaving={leaving} />
      <Ground />
      {plan.map((s) => (
        <Building key={s.seed} s={s} />
      ))}
      <EiffelTower />
      <Park />
      <Surroundings />
      <SkyDome />
      <PaperSky />
      <Lamps glow={glow} />
      <TrafficLights />
      {/* market square on the near corner */}
      <Stall x={8.6} z={8.4} seed={1} />
      <Stall x={11.4} z={8.4} seed={2} />
      <Stall x={8.6} z={11.2} seed={3} />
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
  /** the city has drawn its first frames: time to lift the loading screen */
  onReady?: () => void;
};

/**
 * The living paper city, ready to drop into a sized, positioned container
 * (e.g. `absolute inset-0`) with UI laid on top.
 */
export function PaperCityScene({ className, style, leaving = false, onReady }: PaperCitySceneProps) {
  const reduced = usePrefersReducedMotion();
  return (
    <div className={className} style={{ background: CITY_BACKGROUND, ...style }}>
      <Canvas flat shadows dpr={[1, 2]} camera={{ fov: CAM_FOV, near: 0.5, far: 1200, position: [23, 16, 38] }}>
        <fog attach="fog" args={[FOG, leaving ? 260 : 110, leaving ? 640 : 330]} />
        <hemisphereLight args={['#fff6ee', '#c9b3a8', 1.85]} />
        <directionalLight
          position={[-22, 34, -8]}
          intensity={2.5}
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
        <ReadySignal onReady={onReady} />
      </Canvas>
    </div>
  );
}
