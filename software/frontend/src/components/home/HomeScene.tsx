import { ContactShadows, Edges, OrbitControls } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { RobotModel } from '../map/RobotModel';
import { PaperWorld } from './PaperWorld';
import { COLORS } from '../map/coords';
import {
  GROUND,
  groundTexture,
  parcelTexture,
  plazaTexture,
  postmarkTexture,
  puffTexture,
  speedLineTexture,
} from './textures';

/* ------------------------------------------------------------------ *
 * Intro timeline (seconds since the scene's first frame)
 *   (before 0: fonts load, then every shader/texture is warmed up
 *    behind a loading card so the animation never stalls)
 *   0    → 0.6   Posty hangs in the sky; the camera looks down past it
 *                at the pile of parcels on the plaza far below; it gulps
 *   0.6  → 1.6   lets go (pop), falls: stretch grows with speed, one lazy
 *                turn, flag up in the wind; the camera swoops down around
 *                it, following
 *   1.6          lands: splat + springy wobble, impact lines, camera shake
 *                + zoom punch, postmark stamped, shockwave rings, dust
 *                puffs, the pile of parcels it landed on flung out
 *   2.0  → 2.9   camera glides back to the orbit view; UI fades in
 * ------------------------------------------------------------------ */
const FALL_START = 0.6;
const FALL_END = 1.6;
const DROP_HEIGHT = 9;
const RETURN_START = FALL_END + 0.4;
const RETURN_END = FALL_END + 1.3;
const INTRO_DONE = RETURN_END;

const HOME_POS = new THREE.Vector3(0, 2.0, 5.6);
const HOME_TARGET = new THREE.Vector3(0, 0.7, 0);

function reducedMotion() {
  return typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

type Clock = { t: number };

const smooth = (x: number) => {
  const u = Math.min(1, Math.max(0, x));
  return u * u * (3 - 2 * u);
};
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** Robot height during the intro. */
function robotHeight(t: number): number {
  if (t < FALL_START) return DROP_HEIGHT + Math.sin(t * 7) * 0.05;
  if (t < FALL_END) {
    const p = (t - FALL_START) / (FALL_END - FALL_START);
    return DROP_HEIGHT * (1 - p * p); // accelerate like gravity
  }
  return 0;
}

/* ---------------- camera ---------------- */

/** Where the camera sits while following the fall; p = 0 at the top, 1 at impact. */
function fallCamera(p: number, out: THREE.Vector3): THREE.Vector3 {
  const y = DROP_HEIGHT * (1 - p * p);
  const e = smooth(p);
  const ang = lerp(-1.15, 0.3, e); // swoop around the robot as it drops
  const rad = lerp(2.5, 3.3, e);
  // the camera falls a touch slower, so the robot pulls away below it
  return out.set(Math.sin(ang) * rad, y + lerp(1.4, 0.95, e), Math.cos(ang) * rad);
}

/**
 * Drives the camera through the intro: follow the fall, shake and punch in on
 * impact, then glide to the orbit view where OrbitControls takes over.
 */
function IntroCamera({ clock, skip }: { clock: Clock; skip: boolean }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const pos = useMemo(() => new THREE.Vector3(), []);
  const look = useMemo(() => new THREE.Vector3(), []);
  const impact = useMemo(() => fallCamera(1, new THREE.Vector3()), []);
  const impactLook = useMemo(() => new THREE.Vector3(0, 0.5, 0), []);
  // opening shot: up above and behind the robot, looking down past it at the
  // pile of parcels waiting on the plaza far below ("it's a long way down")
  const hangPos = useMemo(() => fallCamera(0, new THREE.Vector3()).setY(DROP_HEIGHT + 3.5), []);
  const hangLook = useMemo(() => new THREE.Vector3(0, 7.3, 0), []);
  const follow = useMemo(() => new THREE.Vector3(), []);
  const followLook = useMemo(() => new THREE.Vector3(), []);
  const done = useRef(skip);

  useFrame(() => {
    if (done.current) return;
    const t = clock.t;
    let fov = 44;
    if (t < FALL_START) {
      // hanging in the sky, looking down at the pile: a slow push in
      pos.copy(hangPos).multiplyScalar(1 + 0.06 * (1 - t / FALL_START));
      look.copy(hangLook);
    } else if (t < FALL_END) {
      const p = (t - FALL_START) / (FALL_END - FALL_START);
      // blend from the look-down shot into riding along with the robot
      const k = smooth(p / 0.35);
      fallCamera(p, follow);
      followLook.set(0, robotHeight(t) + 0.5, 0);
      pos.lerpVectors(hangPos, follow, k);
      look.lerpVectors(hangLook, followLook, k);
      fov = 44 + 8 * Math.sin(p * Math.PI); // a bit of whoosh mid-fall
    } else if (t < RETURN_END) {
      const τ = t - FALL_END;
      const u = smooth((t - RETURN_START) / (RETURN_END - RETURN_START));
      pos.lerpVectors(impact, HOME_POS, u);
      pos.y += Math.sin(u * Math.PI) * 0.5; // a little arc on the way back
      look.lerpVectors(impactLook, HOME_TARGET, u);
      // impact: a quick decaying shake + zoom punch
      const amp = 0.14 * Math.exp(-8 * τ) * (τ < 0.6 ? 1 : 0);
      pos.x += Math.sin(τ * 71) * amp;
      pos.y += Math.sin(τ * 93 + 1) * amp;
      pos.z += Math.sin(τ * 57 + 2) * amp * 0.5;
      fov = 44 - 7 * Math.sin(Math.min(τ / 0.4, 1) * Math.PI);
    } else {
      pos.copy(HOME_POS);
      look.copy(HOME_TARGET);
      done.current = true;
    }
    camera.position.copy(pos);
    camera.lookAt(look);
    if (camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  });
  return null;
}

/* ---------------- robot ---------------- */

/** Squash/stretch that keeps the volume: stretch up → thinner, squash down → wider. */
function stretch(g: THREE.Group, sy: number) {
  const sx = 1 / Math.sqrt(sy);
  g.scale.set(sx, sy, sx);
}

function FallingRobot({ clock }: { clock: Clock }) {
  const outer = useRef<THREE.Group>(null);
  const squash = useRef<THREE.Group>(null);
  const shadow = useRef<THREE.Mesh>(null);
  /** flag up from the moment it lets go (wind while falling, then "on duty") */
  const [flagUp, setFlagUp] = useState(false);

  useFrame(() => {
    const t = clock.t;
    const o = outer.current;
    const s = squash.current;
    if (!o || !s) return;
    const shadowMat = shadow.current?.material as THREE.MeshBasicMaterial | undefined;

    o.position.y = robotHeight(t);
    if (t < FALL_START) {
      // hangs there, bobbing… then a nervous gulp (squash down) just before letting go
      const gulp = smooth((t - (FALL_START - 0.3)) / 0.22);
      stretch(s, 1 - 0.13 * gulp);
      o.rotation.set(Math.sin(t * 4) * 0.03, -0.5 + Math.sin(t * 2.5) * 0.06, Math.sin(t * 6) * 0.03);
      if (shadowMat) shadowMat.opacity = 0;
    } else if (t < FALL_END) {
      if (!flagUp) setFlagUp(true);
      const p = (t - FALL_START) / (FALL_END - FALL_START); // speed grows linearly with p
      // release pop: snaps from the gulp into a stretch, then stretch grows with speed
      const pop = Math.exp(-14 * (t - FALL_START)) * 0.12;
      stretch(s, 1 + 0.2 * p + pop);
      // one lazy turn that eases in and out (it starts from rest, so it can't start spinning fast)
      o.rotation.y = -0.5 + Math.PI * 2 * (1 - smooth(p));
      // a little flail that picks up with speed
      o.rotation.x = Math.sin(t * 11) * 0.05 * p;
      o.rotation.z = Math.sin(t * 13 + 1) * 0.06 * p;
      if (shadow.current && shadowMat) {
        // the shadow sharpens and grows as the ground rushes up
        shadow.current.scale.setScalar(0.25 + 0.75 * p * p);
        shadowMat.opacity = 0.28 * p * p;
      }
    } else {
      const τ = t - FALL_END;
      // splat, then a springy wobble that settles
      const d = Math.exp(-6 * τ) * Math.cos(16 * τ);
      stretch(s, 1 - 0.32 * d);
      o.position.y = Math.max(0, 0.3 * Math.exp(-5 * τ) * Math.sin(11 * τ)); // little hop
      o.rotation.set(0, -0.5 + Math.sin(t * 0.8) * 0.05, 0);
      if (shadow.current && shadowMat) {
        shadow.current.scale.setScalar(1);
        shadowMat.opacity = 0.25;
      }
    }
  });

  return (
    <>
      <mesh ref={shadow} rotation-x={-Math.PI / 2} position={[0, 0.012, 0]}>
        <circleGeometry args={[0.55, 40]} />
        <meshBasicMaterial color={COLORS.ink} transparent opacity={0} depthWrite={false} />
      </mesh>
      <group ref={outer} position={[0, DROP_HEIGHT, 0]}>
        <group ref={squash}>
          <RobotModel status={flagUp ? 'navigating' : 'idle'} />
        </group>
      </group>
    </>
  );
}

/** A quick burst of radiating impact lines around the robot the instant it lands. */
function ImpactLines({ clock }: { clock: Clock }) {
  const tex = useMemo(() => speedLineTexture(), []);
  const group = useRef<THREE.Group>(null);
  const refs = useRef<(THREE.Mesh | null)[]>([]);
  const camera = useThree((s) => s.camera);
  // fan over the top half and the sides (lines pointing down would dig into the ground)
  const angles = useMemo(() => Array.from({ length: 9 }, (_, i) => THREE.MathUtils.degToRad(-15 + (i / 8) * 210)), []);
  useFrame(() => {
    const τ = clock.t - FALL_END;
    const g = group.current;
    if (!g) return;
    const on = τ >= 0 && τ < 0.32;
    g.visible = on;
    if (!on) return;
    g.lookAt(camera.position); // the burst sits in a plane facing the camera
    const k = τ / 0.32;
    const e = 1 - (1 - k) ** 3;
    angles.forEach((a, i) => {
      const m = refs.current[i];
      if (!m) return;
      const r = 0.62 + 0.55 * e + (i % 2) * 0.08;
      const L = 0.42 * (1 - k) + 0.06;
      m.position.set(Math.cos(a) * r, Math.sin(a) * r, 0);
      m.rotation.set(0, 0, a - Math.PI / 2); // wide end toward the robot, tip pointing out
      m.scale.set(0.09, L, 1);
      (m.material as THREE.MeshBasicMaterial).opacity = 1 - k * k;
    });
  });
  return (
    <group ref={group} position={[0, 0.5, 0]} visible={false}>
      {angles.map((_, i) => (
        <mesh key={i} ref={(m) => void (refs.current[i] = m)} renderOrder={2}>
          <planeGeometry args={[1, 1]} />
          <meshBasicMaterial map={tex} transparent depthWrite={false} toneMapped={false} side={THREE.DoubleSide} />
        </mesh>
      ))}
    </group>
  );
}

/** Puffs of paper dust kicked out sideways on impact. */
function DustPuffs({ clock }: { clock: Clock }) {
  const tex = useMemo(() => puffTexture(), []);
  const refs = useRef<(THREE.Mesh | null)[]>([]);
  const camera = useThree((s) => s.camera);
  const N = 10;
  useFrame(() => {
    const τ = clock.t - FALL_END;
    for (let i = 0; i < N; i++) {
      const m = refs.current[i];
      if (!m) continue;
      const on = τ >= 0 && τ < 0.9;
      m.visible = on;
      if (!on) continue;
      const p = τ / 0.9;
      const a = (i / N) * Math.PI * 2 + seeded(i + 30) * 0.4;
      const r = 0.45 + 1.3 * (1 - (1 - p) ** 2);
      m.position.set(Math.cos(a) * r, 0.12 + 0.15 * p, Math.sin(a) * r);
      m.lookAt(camera.position);
      const sc = (0.3 + seeded(i + 31) * 0.2) * Math.sin(Math.min(1, p * 1.15) * Math.PI);
      m.scale.set(sc, sc, sc);
    }
  });
  return (
    <>
      {Array.from({ length: N }, (_, i) => (
        <mesh key={i} ref={(m) => void (refs.current[i] = m)} visible={false}>
          <planeGeometry args={[1, 0.75]} />
          <meshBasicMaterial map={tex} transparent alphaTest={0.05} toneMapped={false} />
        </mesh>
      ))}
    </>
  );
}

/* ---------------- postmark stamped on landing ---------------- */

function GroundPostmark({ clock }: { clock: Clock }) {
  // fonts are already loaded by the time the scene mounts (see loadFonts)
  const tex = useMemo(() => postmarkTexture(), []);
  const group = useRef<THREE.Group>(null);
  const mats = useRef<THREE.MeshBasicMaterial[]>([]);

  useFrame(() => {
    const τ = clock.t - FALL_END;
    const g = group.current;
    if (!g) return;
    const on = τ >= 0;
    // slams down: big & faint → normal & solid
    const k = on ? Math.min(1, τ / 0.18) : 0;
    g.scale.setScalar(1.5 - 0.5 * k);
    for (const m of mats.current) if (m) m.opacity = on ? 0.85 * k : 0;
  });

  return (
    <group ref={group} position={[0, 0.006, 0]} rotation-x={-Math.PI / 2}>
      <mesh rotation-z={0.25}>
        <planeGeometry args={[3.4, 3.4]} />
        <meshBasicMaterial ref={(m) => void (mats.current[0] = m!)} map={tex} transparent opacity={0} depthWrite={false} />
      </mesh>
    </group>
  );
}

function Shockwaves({ clock }: { clock: Clock }) {
  const rings = useRef<THREE.Mesh[]>([]);
  useFrame(() => {
    rings.current.forEach((r, i) => {
      if (!r) return;
      const τ = clock.t - FALL_END - i * 0.12;
      const m = r.material as THREE.MeshBasicMaterial;
      if (τ < 0 || τ > 0.9) {
        m.opacity = 0;
        return;
      }
      const p = τ / 0.9;
      r.scale.setScalar(0.6 + 5 * (1 - (1 - p) ** 3));
      m.opacity = 0.7 * (1 - p);
    });
  });
  return (
    <>
      {[COLORS.red, COLORS.blue].map((c, i) => (
        <mesh key={c} ref={(m) => void (rings.current[i] = m!)} rotation-x={-Math.PI / 2} position={[0, 0.02, 0]}>
          <ringGeometry args={[0.46, 0.5, 64]} />
          <meshBasicMaterial color={c} transparent opacity={0} depthWrite={false} />
        </mesh>
      ))}
    </>
  );
}

/* ---------------- parcel burst ---------------- */

interface Parcel {
  size: THREE.Vector3;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  quat: THREE.Quaternion;
  spin: THREE.Vector3;
  /** rest orientation: upright with a random turn */
  rest: THREE.Quaternion;
  /** still sitting in the pile, waiting for the robot to land */
  inPile: boolean;
  settled: boolean;
  /** 0..1 progress easing into the rest pose */
  settle: number;
  from: THREE.Quaternion;
  label: boolean;
}

function seeded(i: number) {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/** Layers of the pile on the plaza: [boxes, ring radius]. Bottom first; 7 + 4 + 2 + 1 = 14 parcels. */
const PILE: Array<[number, number]> = [
  [7, 0.36],
  [4, 0.2],
  [2, 0.1],
  [1, 0],
];

/**
 * The parcels start as a messy pile in the middle of the plaza, where the robot
 * is about to land; the impact sends them flying. With `settled` (reduced motion)
 * they start already scattered round the plaza instead.
 */
function makeParcels(settled: boolean): Parcel[] {
  const out: Parcel[] = [];
  let i = 0;
  let base = 0;
  PILE.forEach(([count, ringR], layer) => {
    let tallest = 0;
    for (let k = 0; k < count; k++, i++) {
      const size = new THREE.Vector3(0.2 + seeded(i + 1) * 0.16, 0.14 + seeded(i + 2) * 0.12, 0.2 + seeded(i + 3) * 0.14);
      tallest = Math.max(tallest, size.y);
      // bottom layer: a ring plus one in the middle; upper layers: smaller rings, slightly rotated
      const inMiddle = layer === 0 && k === count - 1;
      const a = (k / (inMiddle ? 1 : layer === 0 ? count - 1 : count)) * Math.PI * 2 + layer * 0.7 + seeded(i) * 0.4;
      const r = inMiddle ? 0 : ringR * (0.85 + seeded(i + 30) * 0.3);
      const yaw = seeded(i + 11) * Math.PI * 2;
      const rest = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0));
      // pile pose: a touch askew, like they were tossed there
      const pileQuat = new THREE.Quaternion().setFromEuler(
        new THREE.Euler((seeded(i + 12) - 0.5) * 0.22 * layer, yaw, (seeded(i + 13) - 0.5) * 0.22 * layer),
      );
      // flung out from wherever it sat in the pile; the higher up, the higher it flies
      const out_ = inMiddle ? seeded(i + 14) * Math.PI * 2 : a;
      const speed = 0.9 + seeded(i + 40) * 1.0; // gentle: they land round the plaza, not by the camera
      const restR = 1.7 + seeded(i + 80) * 2.3;
      out.push({
        size,
        pos: settled
          ? new THREE.Vector3(Math.cos(out_) * restR, size.y / 2, Math.sin(out_) * restR)
          : new THREE.Vector3(Math.cos(a) * r, base + size.y / 2, Math.sin(a) * r),
        vel: new THREE.Vector3(Math.cos(out_) * speed, 2.4 + layer * 0.5 + seeded(i + 120) * 1.8, Math.sin(out_) * speed),
        quat: settled ? rest.clone() : pileQuat,
        spin: new THREE.Vector3(seeded(i + 3) * 14 - 7, seeded(i + 5) * 10 - 5, seeded(i + 9) * 14 - 7),
        rest,
        inPile: !settled,
        settled,
        settle: settled ? 1 : 0,
        from: new THREE.Quaternion(),
        label: i % 3 === 0,
      });
    }
    base += tallest * 0.9; // boxes sag into each other a little
  });
  return out;
}

const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpE = new THREE.Euler();

/** How far below its center a rotated box reaches. */
function lowestOffset(p: Parcel): number {
  tmpM.makeRotationFromQuaternion(p.quat);
  const e = tmpM.elements; // column-major: y components at 1, 5, 9
  return (Math.abs(e[1]) * p.size.x + Math.abs(e[5]) * p.size.y + Math.abs(e[9]) * p.size.z) / 2;
}

/** Cardboard parcels: a pile on the plaza that the robot lands on, flung out to tumble, bounce, skid and settle flat. */
function ParcelBurst({ clock, skip }: { clock: Clock; skip: boolean }) {
  const tex = useMemo(() => ({ plain: parcelTexture(false), label: parcelTexture(true) }), []);
  const parcels = useMemo(() => makeParcels(skip), [skip]);
  const meshes = useRef<(THREE.Mesh | null)[]>([]);

  useFrame((_, dt) => {
    const step = Math.min(dt, 1 / 30);
    const started = clock.t >= FALL_END;
    parcels.forEach((p, i) => {
      const m = meshes.current[i];
      if (!m) return;
      if (p.inPile) {
        // sitting in the pile until the robot lands on it
        if (started) p.inPile = false;
        m.position.copy(p.pos);
        m.quaternion.copy(p.quat);
        if (p.inPile) return;
      }
      if (p.settled) {
        if (p.settle < 1) {
          p.settle = Math.min(1, p.settle + step / 0.18);
          p.quat.slerpQuaternions(p.from, p.rest, smooth(p.settle));
          p.pos.y = Math.max(p.size.y / 2, lowestOffset(p));
        }
      } else {
        p.vel.y -= 9.8 * step;
        p.pos.addScaledVector(p.vel, step);
        tmpQ.setFromEuler(tmpE.set(p.spin.x * step, p.spin.y * step, p.spin.z * step));
        p.quat.multiply(tmpQ);
        const low = lowestOffset(p);
        if (p.pos.y - low <= 0 && p.vel.y < 0) {
          p.pos.y = low;
          if (Math.abs(p.vel.y) < 1.1) {
            // slow enough: skid to a stop and tip onto a face
            p.settled = true;
            p.from.copy(p.quat);
            p.settle = 0;
          } else {
            p.vel.y = -p.vel.y * 0.38; // bounce
            p.vel.x *= 0.62;
            p.vel.z *= 0.62;
            p.spin.multiplyScalar(0.55);
          }
        }
      }
      m.position.copy(p.pos);
      m.quaternion.copy(p.quat);
    });
  });

  return (
    <>
      {parcels.map((p, i) => (
        <mesh key={i} ref={(m) => void (meshes.current[i] = m)} castShadow>
          <boxGeometry args={[p.size.x, p.size.y, p.size.z]} />
          <meshStandardMaterial map={p.label ? tex.label : tex.plain} roughness={0.95} />
          <Edges color={COLORS.ink} lineWidth={1.4} threshold={20} />
        </mesh>
      ))}
    </>
  );
}

/* ---------------- ground ---------------- */

/**
 * Paper town map underfoot (unlit, so the paper colors stay true), the stamp
 * plaza the robot lands on, and a shadow-catcher so the robot still casts a shadow.
 */
function Ground() {
  const tex = useMemo(() => ({ ground: groundTexture(), plaza: plazaTexture() }), []);
  useEffect(
    () => () => {
      tex.ground.dispose();
      tex.plaza.dispose();
    },
    [tex],
  );
  return (
    <group rotation-x={-Math.PI / 2}>
      <mesh>
        <planeGeometry args={[GROUND.size, GROUND.size]} />
        <meshBasicMaterial map={tex.ground} toneMapped={false} />
      </mesh>
      {/* everything beyond the map, so the horizon never shows an edge */}
      <mesh position={[0, 0, -0.01]}>
        <circleGeometry args={[120, 48]} />
        <meshBasicMaterial color={COLORS.background} toneMapped={false} />
      </mesh>
      <mesh position={[0, 0, 0.002]}>
        <circleGeometry args={[GROUND.plazaR, 96]} />
        <meshBasicMaterial map={tex.plaza} transparent toneMapped={false} />
      </mesh>
      <mesh position={[0, 0, 0.004]} receiveShadow>
        <circleGeometry args={[GROUND.plazaR, 64]} />
        <shadowMaterial opacity={0.16} color={COLORS.ink} />
      </mesh>
    </group>
  );
}

/* ---------------- scene ---------------- */

/** Fonts the canvas-drawn textures use (shop signs, postmark). */
function loadFonts(): Promise<unknown> {
  const f = document.fonts;
  if (!f) return Promise.resolve();
  return Promise.all([
    f.load('bold 64px "Courier Prime"'),
    f.load('700 40px "Bricolage Grotesque Variable"'),
    f.load('700 40px "Caveat"'),
  ])
    .catch(() => {})
    .then(() => f.ready);
}

/**
 * Before the intro plays: compile every shader and upload every texture,
 * including things that are hidden until the landing (parcels, puffs, speed
 * lines), so nothing stalls a frame mid-animation. three's compile() skips
 * invisible objects, so unhide everything for the call.
 */
function Warmup({ onWarm }: { onWarm: () => void }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const done = useRef(false);
  useFrame(() => {
    if (done.current) return;
    done.current = true;
    const hidden: THREE.Object3D[] = [];
    scene.traverse((o) => {
      if (!o.visible) {
        hidden.push(o);
        o.visible = true;
      }
    });
    gl.compile(scene, camera);
    const seen = new Set<THREE.Texture>();
    scene.traverse((o) => {
      const mats = (o as THREE.Mesh).material;
      for (const m of Array.isArray(mats) ? mats : mats ? [mats] : []) {
        const map = (m as THREE.MeshBasicMaterial).map;
        if (map && !seen.has(map)) {
          seen.add(map);
          gl.initTexture(map);
        }
      }
    });
    for (const o of hidden) o.visible = false;
    // one more frame so the first real render isn't the heavy one
    requestAnimationFrame(onWarm);
  });
  return null;
}

/** How long the camera takes to pull up and away when you press Order. */
export const LEAVE_TIME = 1.1;

/**
 * Order: the camera lets go of the orbit and pulls up and away, faster and faster,
 * tipping down until it looks straight down at downtown, ready for the map to take over.
 */
function LeaveCamera({ leaving }: { leaving: boolean }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const from = useRef<{ pos: THREE.Vector3; t0: number } | null>(null);
  const pos = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ clock }) => {
    if (!leaving) return;
    from.current ??= { pos: camera.position.clone(), t0: clock.elapsedTime };
    const p = Math.min(1, (clock.elapsedTime - from.current.t0) / LEAVE_TIME);
    const e = p * p; // accelerating, so it hands straight on to the map's zoom-out at the same speed
    const f = from.current.pos;
    const height = f.y * (70 / f.y) ** e;
    // swing in over the plaza as it rises, so the view tips to straight down
    const k = 1 - smooth(p * 1.1);
    pos.set(f.x * k * (height / f.y) ** 0.3, height, f.z * k * (height / f.y) ** 0.3 + 0.001);
    camera.position.copy(pos);
    camera.lookAt(0, 0, 0);
  });
  return null;
}

function Timeline({ clock, started, onIntroDone }: { clock: Clock; started: boolean; onIntroDone: () => void }) {
  const fired = useRef(false);
  useFrame((_, dt) => {
    if (!started) return;
    clock.t += Math.min(dt, 1 / 30); // a slow frame slows the intro down instead of skipping ahead
    if (!fired.current && clock.t >= INTRO_DONE) {
      fired.current = true;
      onIntroDone();
    }
  });
  return null;
}

export function HomeScene({ onIntroDone, leaving = false }: { onIntroDone: () => void; leaving?: boolean }) {
  const skip = useMemo(reducedMotion, []);
  const clock = useMemo<Clock>(() => ({ t: skip ? 10 : 0 }), [skip]);
  const [introDone, setIntroDone] = useState(skip);
  const [fontsReady, setFontsReady] = useState(false);
  const [started, setStarted] = useState(false);

  useEffect(() => {
    let alive = true;
    void loadFonts().then(() => alive && setFontsReady(true));
    return () => {
      alive = false;
    };
  }, []);

  return (
    <>
      <Canvas flat shadows dpr={[1, 2]} camera={{ position: skip ? [0, 2.0, 5.6] : [-2.3, DROP_HEIGHT + 3.5, 1], fov: 44 }}>
        <color attach="background" args={[COLORS.background]} />
        <fog attach="fog" args={[COLORS.background, 16, leaving ? 400 : 40]} />
        <ambientLight intensity={1.15} />
        <directionalLight position={[-3, 8, 5]} intensity={1.4} castShadow shadow-mapSize={[1024, 1024]} shadow-bias={-0.0005}>
          <orthographicCamera attach="shadow-camera" args={[-6, 6, 6, -6, 0.1, 30]} />
        </directionalLight>

        <Timeline
          clock={clock}
          started={started}
          onIntroDone={() => {
            setIntroDone(true);
            onIntroDone();
          }}
        />

        {/* the scene builds its canvas textures from the web fonts, so wait for them */}
        {fontsReady && (
          <>
            <Warmup onWarm={() => setStarted(true)} />
            <Ground />
            <GroundPostmark clock={clock} />
            <Shockwaves clock={clock} />
            <FallingRobot clock={clock} />
            <ParcelBurst clock={clock} skip={skip} />
            <ImpactLines clock={clock} />
            <DustPuffs clock={clock} />
            <IntroCamera clock={clock} skip={skip} />
            <LeaveCamera leaving={leaving} />
            <PaperWorld />
            <ContactShadows position={[0, 0.003, 0]} opacity={0.25} blur={2.5} scale={12} far={2} color={COLORS.ink} />
          </>
        )}

        <OrbitControls
          enabled={introDone && !leaving}
          target={[0, 0.7, 0]}
          enableZoom={false}
          enablePan={false}
          autoRotate={introDone && !leaving}
          autoRotateSpeed={0.5}
          minPolarAngle={0.9}
          maxPolarAngle={1.38}
        />
      </Canvas>
      <LoadingCard visible={!started} />
    </>
  );
}

/** Shown while fonts load and the scene warms up (usually well under a second). */
function LoadingCard({ visible }: { visible: boolean }) {
  const [gone, setGone] = useState(false);
  useEffect(() => {
    if (visible) return;
    const t = setTimeout(() => setGone(true), 500);
    return () => clearTimeout(t);
  }, [visible]);
  if (gone) return null;
  return (
    <div
      aria-live="polite"
      className={`absolute inset-0 z-20 grid place-items-center bg-paper transition-opacity duration-500 ${visible ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
    >
      <div className="flex flex-col items-center gap-3">
        <div className="relative h-16 w-16">
          {/* a parcel getting taped up, over and over */}
          <div className="absolute inset-0 animate-[parcel-bob_1.1s_ease-in-out_infinite] rounded-[3px] border-[2.5px] border-ink bg-kraft shadow-[3px_3px_0_var(--color-ink)]">
            <div className="absolute inset-y-0 left-1/2 w-3 -translate-x-1/2 border-x-[2px] border-ink/70 bg-[#e8cf9c]" />
          </div>
        </div>
        <p className="font-hand text-2xl text-ink-soft">packing the parcels…</p>
      </div>
    </div>
  );
}
