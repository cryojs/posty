import { ContactShadows, OrbitControls } from '@react-three/drei';
import { Canvas, useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { RobotModel } from '../map/RobotModel';
import { PaperWorld } from './PaperWorld';
import { COLORS } from '../map/coords';
import { cancelLinesTexture, envelopeTexture, postmarkTexture } from './textures';

/* ------------------------------------------------------------------ *
 * Intro timeline (seconds since the scene's first frame)
 *   0.35 → 1.15  Pidge falls out of the sky, spinning
 *   1.15         lands: squash, postmark stamped onto the ground,
 *                shockwave rings, a burst of airmail envelopes
 *   ~1.7         intro done → page UI fades in
 * ------------------------------------------------------------------ */
const FALL_START = 0.35;
const FALL_END = 1.15;
const DROP_HEIGHT = 8;
const INTRO_DONE = 1.7;
const ENVELOPES = 16;

function reducedMotion() {
  return typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

type Clock = { t: number };

/* ---------------- robot ---------------- */

function FallingRobot({ clock }: { clock: Clock }) {
  const outer = useRef<THREE.Group>(null);
  const squash = useRef<THREE.Group>(null);
  const shadow = useRef<THREE.Mesh>(null);
  const [landed, setLanded] = useState(false);

  useFrame(() => {
    const t = clock.t;
    const o = outer.current;
    const s = squash.current;
    if (!o || !s) return;

    if (t < FALL_END) {
      const p = Math.max(0, (t - FALL_START) / (FALL_END - FALL_START));
      o.position.y = DROP_HEIGHT * (1 - p * p); // accelerate like gravity
      o.rotation.y = -0.5 + (1 - p) * Math.PI * 2.5; // spin, slowing to a stop
      o.rotation.z = Math.sin(p * 9) * 0.12 * (1 - p); // tumble a bit
      s.scale.set(0.92, 1.1, 0.92); // stretch while falling
      if (shadow.current) {
        shadow.current.scale.setScalar(0.3 + 0.7 * p);
        (shadow.current.material as THREE.MeshBasicMaterial).opacity = 0.25 * p;
      }
    } else {
      const τ = t - FALL_END;
      const d = Math.exp(-6 * τ) * Math.cos(16 * τ); // damped wobble
      s.scale.set(1 + 0.16 * d, 1 - 0.3 * d, 1 + 0.16 * d);
      o.position.y = Math.max(0, 0.3 * Math.exp(-5 * τ) * Math.sin(11 * τ)); // little hop
      o.rotation.y = -0.5 + Math.sin(t * 0.8) * 0.05;
      o.rotation.z = 0;
      if (!landed) setLanded(true);
      if (shadow.current) {
        shadow.current.scale.setScalar(1);
        (shadow.current.material as THREE.MeshBasicMaterial).opacity = 0.25;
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
        <group ref={squash} scale={1.5}>
          <RobotModel status={landed ? 'navigating' : 'idle'} />
        </group>
      </group>
    </>
  );
}

/* ---------------- postmark stamped on landing ---------------- */

function GroundPostmark({ clock }: { clock: Clock }) {
  const [tex, setTex] = useState<{ mark: THREE.Texture; lines: THREE.Texture } | null>(null);
  const group = useRef<THREE.Group>(null);
  const mats = useRef<THREE.MeshBasicMaterial[]>([]);

  useEffect(() => {
    let alive = true;
    // wait for the typewriter font so the canvas text uses it
    const fonts = document.fonts?.load('bold 64px "Courier Prime"') ?? Promise.resolve();
    fonts.catch(() => {}).finally(() => {
      if (alive) setTex({ mark: postmarkTexture(), lines: cancelLinesTexture() });
    });
    return () => {
      alive = false;
    };
  }, []);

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

  if (!tex) return null;
  return (
    <group ref={group} position={[0, 0.006, 0]} rotation-x={-Math.PI / 2}>
      <mesh rotation-z={0.25}>
        <planeGeometry args={[3.4, 3.4]} />
        <meshBasicMaterial ref={(m) => void (mats.current[0] = m!)} map={tex.mark} transparent opacity={0} depthWrite={false} />
      </mesh>
      <mesh position={[3.1, 0.25, 0]} rotation-z={0.1}>
        <planeGeometry args={[3.2, 1.6]} />
        <meshBasicMaterial ref={(m) => void (mats.current[1] = m!)} map={tex.lines} transparent opacity={0} depthWrite={false} />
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

/* ---------------- envelope burst ---------------- */

interface Env {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  spin: THREE.Vector3;
  restZ: number;
  settled: boolean;
  phase: number;
}

function seeded(i: number) {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function makeEnvelopes(settled: boolean): Env[] {
  return Array.from({ length: ENVELOPES }, (_, i) => {
    const a = (i / ENVELOPES) * Math.PI * 2 + seeded(i) * 0.6;
    const speed = 1.6 + seeded(i + 40) * 1.8;
    const restR = 1.9 + seeded(i + 80) * 2.4;
    return {
      pos: settled
        ? new THREE.Vector3(Math.cos(a) * restR, 0.015 + i * 0.002, Math.sin(a) * restR)
        : new THREE.Vector3(0, 1.0, 0),
      vel: new THREE.Vector3(Math.cos(a) * speed, 3.2 + seeded(i + 120) * 2.6, Math.sin(a) * speed),
      rot: new THREE.Euler(settled ? -Math.PI / 2 : seeded(i) * 6, 0, seeded(i + 7) * 6),
      spin: new THREE.Vector3(seeded(i + 3) * 8 - 4, seeded(i + 5) * 8 - 4, seeded(i + 9) * 8 - 4),
      restZ: seeded(i + 11) * Math.PI * 2,
      settled,
      phase: seeded(i + 13) * 10,
    };
  });
}

function EnvelopeBurst({ clock, skip }: { clock: Clock; skip: boolean }) {
  const tex = useMemo(() => envelopeTexture(), []);
  const envs = useMemo(() => makeEnvelopes(skip), [skip]);
  const meshes = useRef<THREE.Mesh[]>([]);

  useFrame((_, dt) => {
    const step = Math.min(dt, 1 / 30);
    const started = clock.t >= FALL_END;
    envs.forEach((e, i) => {
      const m = meshes.current[i];
      if (!m) return;
      m.visible = started || e.settled;
      if (!started || e.settled) {
        m.position.copy(e.pos);
        m.rotation.copy(e.rot);
        return;
      }
      e.vel.y -= 9 * step;
      if (e.vel.y < 0) {
        // paper flutters: terminal velocity + side-to-side sway
        e.vel.y = Math.max(e.vel.y, -1.1);
        e.vel.x *= 0.985;
        e.vel.z *= 0.985;
        e.pos.x += Math.sin(clock.t * 5 + e.phase) * 0.6 * step;
      }
      e.pos.addScaledVector(e.vel, step);
      e.rot.x += e.spin.x * step;
      e.rot.y += e.spin.y * step;
      e.rot.z += e.spin.z * step;
      const floor = 0.015 + i * 0.002;
      if (e.pos.y <= floor && e.vel.y < 0) {
        e.pos.y = floor;
        e.rot.set(-Math.PI / 2, 0, e.restZ);
        e.settled = true;
      }
      m.position.copy(e.pos);
      m.rotation.copy(e.rot);
    });
  });

  return (
    <>
      {envs.map((_, i) => (
        <mesh key={i} ref={(m) => void (meshes.current[i] = m!)} visible={skip} castShadow>
          <planeGeometry args={[0.42, 0.27]} />
          <meshStandardMaterial map={tex} side={THREE.DoubleSide} roughness={0.9} />
        </mesh>
      ))}
    </>
  );
}

/* ---------------- scene ---------------- */

function Timeline({ clock, onIntroDone }: { clock: Clock; onIntroDone: () => void }) {
  const fired = useRef(false);
  useFrame((_, dt) => {
    clock.t += Math.min(dt, 1 / 20); // don't skip the intro if the first frames are slow
    if (!fired.current && clock.t >= INTRO_DONE) {
      fired.current = true;
      onIntroDone();
    }
  });
  return null;
}

export function HomeScene({ onIntroDone }: { onIntroDone: () => void }) {
  const skip = useMemo(reducedMotion, []);
  const clock = useMemo<Clock>(() => ({ t: skip ? 10 : 0 }), [skip]);
  const [introDone, setIntroDone] = useState(skip);

  return (
    <Canvas flat shadows dpr={[1, 2]} camera={{ position: [0, 2.0, 5.6], fov: 44 }}>
      <color attach="background" args={[COLORS.background]} />
      <fog attach="fog" args={[COLORS.background, 16, 40]} />
      <ambientLight intensity={1.15} />
      <directionalLight position={[-3, 8, 5]} intensity={1.4} castShadow shadow-mapSize={[1024, 1024]} shadow-bias={-0.0005}>
        <orthographicCamera attach="shadow-camera" args={[-6, 6, 6, -6, 0.1, 30]} />
      </directionalLight>

      <Timeline
        clock={clock}
        onIntroDone={() => {
          setIntroDone(true);
          onIntroDone();
        }}
      />

      {/* paper ground */}
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <circleGeometry args={[40, 64]} />
        <meshStandardMaterial color="#f8f1e3" roughness={1} />
      </mesh>

      <GroundPostmark clock={clock} />
      <Shockwaves clock={clock} />
      <FallingRobot clock={clock} />
      <EnvelopeBurst clock={clock} skip={skip} />
      <PaperWorld />
      <ContactShadows position={[0, 0.003, 0]} opacity={0.25} blur={2.5} scale={12} far={2} color={COLORS.ink} />

      <OrbitControls
        target={[0, 0.7, 0]}
        enableZoom={false}
        enablePan={false}
        autoRotate={introDone}
        autoRotateSpeed={0.5}
        minPolarAngle={0.9}
        maxPolarAngle={1.38}
      />
    </Canvas>
  );
}
