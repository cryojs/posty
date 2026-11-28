import { Billboard } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { COLORS } from '../map/coords';
import {
  type Cutout,
  ROOFS,
  WALLS,
  banner,
  cloud,
  hills,
  house,
  parcels,
  pigeon,
  plane,
  postBox,
  sun,
  tree,
} from './cutouts';

/* The home scene's set dressing, all flat paper cutouts standing on the
   ground and turning to face the camera, like a pop-up book. */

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
  foldWhenBlocking = false,
}: {
  c: Cutout;
  width: number;
  position: [number, number, number];
  sway?: number;
  seed?: number;
  shadow?: boolean;
  /** fold flat (like a pop-up page) when standing between the camera and the robot */
  foldWhenBlocking?: boolean;
}) {
  const g = useRef<THREE.Group>(null);
  const fold = useRef(0);
  const camera = useThree((st) => st.camera);
  useFrame(({ clock }, dt) => {
    const o = g.current;
    if (!o) return;
    o.rotation.z = Math.sin(clock.elapsedTime * 0.9 + seed) * sway;
    if (foldWhenBlocking) {
      // same side of the robot as the camera, and roughly in line with it?
      const pr = Math.hypot(position[0], position[2]);
      const cr = Math.hypot(camera.position.x, camera.position.z);
      const dot = (position[0] * camera.position.x + position[2] * camera.position.z) / (pr * cr || 1);
      const target = dot > 0.8 ? 1 : 0;
      fold.current += (target - fold.current) * Math.min(1, dt * 6);
      o.rotation.x = -fold.current * Math.PI * 0.47; // tip over, away from the camera
    }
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

/** Mail plane towing a banner on a string. */
function MailPlane({ planeC, bannerC }: { planeC: Cutout; bannerC: Cutout }) {
  const p = useRef<THREE.Group>(null);
  const b = useRef<THREE.Group>(null);
  const pm = useRef<THREE.Mesh>(null);
  const flipFor = useScreenFlip();
  const vel = useMemo(() => new THREE.Vector3(), []);
  const line = useMemo(() => {
    const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    return new THREE.Line(geo, new THREE.LineBasicMaterial({ color: COLORS.ink }));
  }, []);
  const R = 10;
  const PW = 1.5;
  const BW = 2.6;
  const gap = PW * 0.45 + BW * 0.5 + 0.5;

  useFrame(({ clock }) => {
    const t = clock.elapsedTime * 0.09 + 2;
    const y = 3.6 + Math.sin(t * 4) * 0.2;
    const pos = new THREE.Vector3(Math.cos(t) * R, y, Math.sin(t) * R);
    vel.set(-Math.sin(t), 0, Math.cos(t));
    const back = pos.clone().addScaledVector(vel, -gap);
    back.y -= 0.12;
    p.current?.position.copy(pos);
    b.current?.position.copy(back);
    if (pm.current) pm.current.scale.x = flipFor(vel);
    const tail = pos.clone().addScaledVector(vel, -PW * 0.42);
    const head = back.clone().addScaledVector(vel, BW * 0.48);
    const arr = line.geometry.attributes.position as THREE.BufferAttribute;
    arr.setXYZ(0, tail.x, tail.y, tail.z);
    arr.setXYZ(1, head.x, head.y, head.z);
    arr.needsUpdate = true;
  });

  return (
    <>
      <group ref={p}>
        <Billboard>
          <mesh ref={pm}>
            <planeGeometry args={[PW, PW * planeC.aspect]} />
            <meshBasicMaterial map={planeC.tex} transparent alphaTest={0.04} toneMapped={false} side={THREE.DoubleSide} />
          </mesh>
        </Billboard>
      </group>
      <group ref={b}>
        <Billboard>
          <CutoutMesh c={bannerC} width={BW} />
        </Billboard>
      </group>
      <primitive object={line} />
    </>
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
  houses: Cutout[];
  trees: Cutout[];
  clouds: Cutout[];
  hills: Cutout[];
  sun: Cutout;
  pigeon: [Cutout, Cutout];
  plane: Cutout;
  banner: Cutout;
  postBox: Cutout;
  parcels: Cutout;
}

function build(): Pieces {
  return {
    houses: Array.from({ length: 12 }, (_, i) => house(i, WALLS[i % WALLS.length], ROOFS[(i * 3 + 1) % ROOFS.length], i + 1)),
    trees: Array.from({ length: 6 }, (_, i) => tree(i, i + 1)),
    clouds: [cloud(0), cloud(1)],
    hills: [hills(1), hills(2), hills(3)],
    sun: sun(),
    pigeon: [pigeon(true), pigeon(false)],
    plane: plane(),
    banner: banner('PIDGE POST ✉'),
    postBox: postBox(),
    parcels: parcels(),
  };
}

export function PaperWorld() {
  const [pieces, setPieces] = useState<Pieces | null>(null);

  useEffect(() => {
    let alive = true;
    // wait for the display font so canvas text (signs, banner) uses it
    const ready = document.fonts?.ready ?? Promise.resolve();
    ready.then(() => alive && setPieces(build()));
    return () => {
      alive = false;
    };
  }, []);

  const layout = useMemo(() => {
    const houses = Array.from({ length: 18 }, (_, i) => {
      const a = (i / 18) * Math.PI * 2 + rand(i) * 0.12;
      const r = 15 + rand(i + 50) * 4;
      // variant 1 is the tall townhouse: keep it narrower so it doesn't tower
      const w = (2.2 + rand(i + 9) * 0.9) * ((i % 12) % 4 === 1 ? 0.65 : 1);
      return { i, x: Math.cos(a) * r, z: Math.sin(a) * r, w };
    });
    const trees = Array.from({ length: 22 }, (_, i) => {
      const a = rand(i + 200) * Math.PI * 2;
      const r = 8 + rand(i + 300) * 5.5;
      return { i, x: Math.cos(a) * r, z: Math.sin(a) * r, w: 0.9 + rand(i + 400) * 0.7 };
    });
    const hills = Array.from({ length: 10 }, (_, i) => {
      const a = (i / 10) * Math.PI * 2;
      return { i, x: Math.cos(a) * 25, z: Math.sin(a) * 25 };
    });
    return { houses, trees, hills };
  }, []);

  if (!pieces) return null;

  return (
    <>
      {/* far: rolling paper hills */}
      {layout.hills.map((h) => (
        <Standee key={`h${h.i}`} c={pieces.hills[h.i % 3]} width={14} position={[h.x, 0, h.z]} sway={0} shadow={false} />
      ))}
      {/* sun, way up and back */}
      <Standee c={pieces.sun} width={3} position={[-11, 5.2, -17]} sway={0.05} shadow={false} />

      {/* middle: the little town */}
      {layout.houses.map((h) => (
        <Standee key={`house${h.i}`} c={pieces.houses[h.i % pieces.houses.length]} width={h.w} position={[h.x, 0, h.z]} seed={h.i} sway={0.01} />
      ))}
      {layout.trees.map((t) => (
        <Standee key={`tree${t.i}`} c={pieces.trees[t.i % pieces.trees.length]} width={t.w} position={[t.x, 0, t.z]} seed={t.i + 3} />
      ))}

      {/* near: the post box and the parcel pile */}
      <Standee c={pieces.postBox} width={0.75} position={[-2.2, 0, -1.2]} seed={1} sway={0.015} foldWhenBlocking />
      <Standee c={pieces.parcels} width={1.2} position={[2.1, 0, -1.0]} seed={2} sway={0.015} foldWhenBlocking />

      {/* sky */}
      {Array.from({ length: 8 }, (_, i) => (
        <DriftingCloud key={`c${i}`} c={pieces.clouds[i % 2]} seed={i + 1} />
      ))}
      {Array.from({ length: 4 }, (_, i) => (
        <Pigeon key={`p${i}`} frames={pieces.pigeon} seed={i + 1} />
      ))}
      <MailPlane planeC={pieces.plane} bannerC={pieces.banner} />
    </>
  );
}
