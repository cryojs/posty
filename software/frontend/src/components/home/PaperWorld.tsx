import { Billboard } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { type ReactNode, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { COLORS } from '../map/coords';
import { GROUND } from './textures';
import {
  type Cutout,
  ROOFS,
  WALLS,
  cloud,
  hills,
  needleTower,
  parcels,
  pigeon,
  plane,
  postBox,
  sun,
  tower,
  tree,
} from './cutouts';

/* The home scene's set dressing: a paper downtown, all flat cutouts standing on
   the ground and turning to face the camera, like a pop-up book. */

/** a point on the ground at radius r, angle a (radians) */
function polar(r: number, a: number): [number, number, number] {
  return [Math.cos(a) * r, 0, Math.sin(a) * r];
}

function rand(i: number) {
  const x = Math.sin(i * 91.7 + 13.3) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Turns its children around Y to face the camera's *position*. drei's
 * <Billboard lockX lockZ> copies the camera rotation and zeroes X/Z, which
 * flips standees backwards when the camera looks the other way.
 */
function FaceCamera({ children }: { children: ReactNode }) {
  const g = useRef<THREE.Group>(null);
  const camera = useThree((s) => s.camera);
  const here = useMemo(() => new THREE.Vector3(), []);
  useFrame(() => {
    const o = g.current;
    if (!o) return;
    o.getWorldPosition(here);
    o.rotation.y = Math.atan2(camera.position.x - here.x, camera.position.z - here.z);
  });
  return <group ref={g}>{children}</group>;
}

function CutoutMesh({ c, width, flip = 1 }: { c: Cutout; width: number; flip?: number }) {
  const h = width * c.aspect;
  return (
    <mesh position={[0, h / 2 - c.padFrac * h, 0]} scale={[flip, 1, 1]}>
      <planeGeometry args={[width, h]} />
      <meshBasicMaterial map={c.tex} transparent alphaTest={0.04} toneMapped={false} side={THREE.DoubleSide} />
    </mesh>
  );
}

/** A cutout standing on the ground, turning around Y to face the camera, gently swaying. */
function Standee({
  c,
  width,
  position,
  sway = 0.025,
  seed = 0,
  shadow = true,
}: {
  c: Cutout;
  width: number;
  position: [number, number, number];
  sway?: number;
  seed?: number;
  shadow?: boolean;
}) {
  const g = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const o = g.current;
    if (!o) return;
    o.rotation.z = Math.sin(clock.elapsedTime * 0.9 + seed) * sway;
  });
  return (
    <group position={position}>
      {shadow && (
        <mesh rotation-x={-Math.PI / 2} position={[0, 0.006, 0]} scale={[width * 0.45, width * 0.16, 1]}>
          <circleGeometry args={[1, 24]} />
          <meshBasicMaterial color={COLORS.ink} transparent opacity={0.12} depthWrite={false} />
        </mesh>
      )}
      <FaceCamera>
        <group ref={g}>
          <CutoutMesh c={c} width={width} />
        </group>
      </FaceCamera>
    </group>
  );
}

/** Which way is "right" on screen for a world-space velocity? */
function useScreenFlip() {
  const camera = useThree((s) => s.camera);
  const right = useMemo(() => new THREE.Vector3(), []);
  return (vel: THREE.Vector3) => {
    right.setFromMatrixColumn(camera.matrixWorld, 0);
    return vel.dot(right) >= 0 ? 1 : -1;
  };
}

/** Stop-motion pigeon: swaps between two paper frames. */
function Pigeon({ frames, seed }: { frames: [Cutout, Cutout]; seed: number }) {
  const g = useRef<THREE.Group>(null);
  const mesh = useRef<THREE.Mesh>(null);
  const flipFor = useScreenFlip();
  const vel = useMemo(() => new THREE.Vector3(), []);
  const r = 4.5 + rand(seed) * 3;
  const y = 2.3 + rand(seed + 1) * 0.9;
  const speed = (0.22 + rand(seed + 2) * 0.12) * (seed % 2 ? 1 : -1);
  const a0 = rand(seed + 3) * Math.PI * 2;
  const W = 0.55;
  const h = W * frames[0].aspect;

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const a = a0 + t * speed;
    if (!g.current || !mesh.current) return;
    g.current.position.set(Math.cos(a) * r, y + Math.sin(t * 1.7 + seed) * 0.25, Math.sin(a) * r);
    vel.set(-Math.sin(a) * speed, 0, Math.cos(a) * speed);
    mesh.current.scale.x = flipFor(vel);
    const frame = Math.floor(t * 5 + seed) % 2;
    (mesh.current.material as THREE.MeshBasicMaterial).map = frames[frame].tex;
  });

  return (
    <group ref={g}>
      <Billboard>
        <mesh ref={mesh}>
          <planeGeometry args={[W, h]} />
          <meshBasicMaterial map={frames[0].tex} transparent alphaTest={0.04} toneMapped={false} side={THREE.DoubleSide} />
        </mesh>
      </Billboard>
    </group>
  );
}

/** Little mail plane looping slowly over the town. */
function MailPlane({ planeC }: { planeC: Cutout }) {
  const p = useRef<THREE.Group>(null);
  const pm = useRef<THREE.Mesh>(null);
  const flipFor = useScreenFlip();
  const vel = useMemo(() => new THREE.Vector3(), []);
  const R = 10;
  const PW = 1.5;

  useFrame(({ clock }) => {
    const t = clock.elapsedTime * 0.09 + 2;
    p.current?.position.set(Math.cos(t) * R, 3.6 + Math.sin(t * 4) * 0.2, Math.sin(t) * R);
    vel.set(-Math.sin(t), 0, Math.cos(t));
    if (pm.current) pm.current.scale.x = flipFor(vel);
  });

  return (
    <group ref={p}>
      <Billboard>
        <mesh ref={pm}>
          <planeGeometry args={[PW, PW * planeC.aspect]} />
          <meshBasicMaterial map={planeC.tex} transparent alphaTest={0.04} toneMapped={false} side={THREE.DoubleSide} />
        </mesh>
      </Billboard>
    </group>
  );
}

function DriftingCloud({ c, seed }: { c: Cutout; seed: number }) {
  const g = useRef<THREE.Group>(null);
  const r = 14 + rand(seed + 1) * 7;
  const y = 3.6 + rand(seed + 2) * 2.0;
  const a0 = rand(seed) * Math.PI * 2;
  const speed = 0.01 + rand(seed + 3) * 0.012;
  const w = 2.4 + rand(seed + 4) * 1.6;
  useFrame(({ clock }) => {
    const a = a0 + clock.elapsedTime * speed;
    g.current?.position.set(Math.cos(a) * r, y + Math.sin(clock.elapsedTime * 0.4 + seed) * 0.15, Math.sin(a) * r);
  });
  return (
    <group ref={g}>
      <Billboard>
        <CutoutMesh c={c} width={w} />
      </Billboard>
    </group>
  );
}

interface Pieces {
  towers: Cutout[];
  needle: Cutout;
  trees: Cutout[];
  clouds: Cutout[];
  hills: Cutout[];
  sun: Cutout;
  pigeon: [Cutout, Cutout];
  plane: Cutout;
  postBox: Cutout;
  parcels: Cutout;
}

function build(): Pieces {
  return {
    towers: Array.from({ length: 15 }, (_, i) => tower(i, WALLS[i % WALLS.length], ROOFS[(i * 3 + 1) % ROOFS.length], i + 1)),
    needle: needleTower(),
    trees: Array.from({ length: 6 }, (_, i) => tree(i, i + 1)),
    clouds: [cloud(0), cloud(1)],
    hills: [hills(1), hills(2), hills(3)],
    sun: sun(),
    pigeon: [pigeon(true), pigeon(false)],
    plane: plane(),
    postBox: postBox(),
    parcels: parcels(),
  };
}

export function PaperWorld() {
  // HomeScene mounts this only after the fonts are loaded, so canvas text (shop signs) uses them
  const pieces = useMemo(build, []);

  const layout = useMemo(() => {
    // two rings of towers: mid-rises round the plaza, taller ones behind them
    const towers = [
      ...Array.from({ length: 18 }, (_, i) => {
        const a = (i / 18) * Math.PI * 2 + rand(i) * 0.12;
        const r = 14.5 + rand(i + 50) * 3;
        return { i, x: Math.cos(a) * r, z: Math.sin(a) * r, w: 2.3 + rand(i + 9) * 0.9 };
      }),
      ...Array.from({ length: 16 }, (_, k) => {
        const i = k + 18;
        const a = ((k + 0.5) / 16) * Math.PI * 2 + rand(i) * 0.1;
        const r = 21 + rand(i + 50) * 4;
        return { i, x: Math.cos(a) * r, z: Math.sin(a) * r, w: 3.2 + rand(i + 9) * 1.4 };
      }),
    ];
    // trees in two belts, either side of the ring road, and never on a footpath
    const onPath = (ang: number) =>
      GROUND.spokes.some((sp) => Math.abs(Math.atan2(Math.sin(ang - sp), Math.cos(ang - sp))) < 0.16);
    const trees: { i: number; x: number; z: number; w: number }[] = [];
    for (let i = 0, n = 0; trees.length < 26 && n < 400; n++) {
      const a = rand(n + 200) * Math.PI * 2;
      const inner = n % 2 === 0;
      const r = inner ? 7.4 + rand(n + 300) * 1.9 : GROUND.roadR + GROUND.roadW / 2 + 0.9 + rand(n + 300) * 2.6;
      if (inner && onPath(a)) continue;
      trees.push({ i: i++, x: Math.cos(a) * r, z: Math.sin(a) * r, w: 0.9 + rand(n + 400) * 0.7 });
    }
    const hills = Array.from({ length: 10 }, (_, i) => {
      const a = (i / 10) * Math.PI * 2;
      return { i, x: Math.cos(a) * 32, z: Math.sin(a) * 32 };
    });
    return { towers, trees, hills };
  }, []);

  return (
    <>
      {/* far: rolling paper hills */}
      {layout.hills.map((h) => (
        <Standee key={`h${h.i}`} c={pieces.hills[h.i % 3]} width={14} position={[h.x, 0, h.z]} sway={0} shadow={false} />
      ))}
      {/* sun, way up and back */}
      <Standee c={pieces.sun} width={3} position={[-11, 5.2, -17]} sway={0.05} shadow={false} />

      {/* the needle on the skyline, behind the towers */}
      <Standee c={pieces.needle} width={3.4} position={[8, 0, -29]} sway={0.004} shadow={false} />

      {/* middle: downtown */}
      {layout.towers.map((h) => (
        <Standee key={`tower${h.i}`} c={pieces.towers[h.i % pieces.towers.length]} width={h.w} position={[h.x, 0, h.z]} seed={h.i} sway={0.006} />
      ))}
      {layout.trees.map((t) => (
        <Standee key={`tree${t.i}`} c={pieces.trees[t.i % pieces.trees.length]} width={t.w} position={[t.x, 0, t.z]} seed={t.i + 3} />
      ))}

      {/* the post box and the parcel pile, out past the camera's orbit (~5.7 m)
          so they can never stand between the camera and the robot */}
      <Standee c={pieces.postBox} width={0.8} position={polar(7.2, -2.0)} seed={1} sway={0.015} />
      <Standee c={pieces.parcels} width={1.25} position={polar(7.0, -1.1)} seed={2} sway={0.015} />

      {/* sky */}
      {Array.from({ length: 8 }, (_, i) => (
        <DriftingCloud key={`c${i}`} c={pieces.clouds[i % 2]} seed={i + 1} />
      ))}
      {Array.from({ length: 4 }, (_, i) => (
        <Pigeon key={`p${i}`} frames={pieces.pigeon} seed={i + 1} />
      ))}
      <MailPlane planeC={pieces.plane} />
    </>
  );
}
