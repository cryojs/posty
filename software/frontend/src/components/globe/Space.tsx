import { useFrame, useThree } from '@react-three/fiber';
import { type MutableRefObject, useEffect, useMemo, useRef, useState } from 'react';
import {
  AdditiveBlending,
  BufferGeometry,
  CanvasTexture,
  Float32BufferAttribute,
  type Group,
  type Mesh,
  type MeshBasicMaterial,
  PlaneGeometry,
  type ShaderMaterial,
  SRGBColorSpace,
  Vector2,
} from 'three';
import { RobotModel } from '../map/RobotModel';

/*
 * The ambient space around the paper earth: a drifting nebula, three layers of
 * twinkling stars with parallax, shooting stars, and Posty Bot floating by.
 *
 * Everything here assumes the orthographic, 1-unit-per-pixel camera that
 * PaperEarthScene sets up (origin at the screen centre, y up). Depth order:
 * nebula (z -3500) < stars (-3000) < shooting stars (-2000) < globe (around 0).
 */

/** Smoothed pointer position, -1..1 on each axis, for parallax. */
export type Parallax = MutableRefObject<{ x: number; y: number }>;

/** `still` (reduced motion): no sway and no pointer parallax. */
export function useParallax(still = false): Parallax {
  const target = useRef({ x: 0, y: 0 });
  const smooth = useRef({ x: 0, y: 0 });
  useEffect(() => {
    const move = (e: PointerEvent) => {
      target.current.x = (e.clientX / window.innerWidth) * 2 - 1;
      target.current.y = -((e.clientY / window.innerHeight) * 2 - 1);
    };
    window.addEventListener('pointermove', move, { passive: true });
    return () => window.removeEventListener('pointermove', move);
  }, []);
  useFrame((state, dt) => {
    if (still) {
      smooth.current.x = smooth.current.y = 0;
      return;
    }
    // A slow sway keeps some depth on touch screens, where nothing moves the pointer.
    const t = state.clock.elapsedTime;
    const tx = target.current.x + Math.sin(t * 0.07) * 0.25;
    const ty = target.current.y + Math.cos(t * 0.05) * 0.15;
    const k = 1 - Math.exp(-dt * 1.8);
    smooth.current.x += (tx - smooth.current.x) * k;
    smooth.current.y += (ty - smooth.current.y) * k;
  });
  return smooth;
}

export function usePrefersReducedMotion(): boolean {
  const query = '(prefers-reduced-motion: reduce)';
  const [reduced, setReduced] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(query).matches);
  useEffect(() => {
    if (typeof matchMedia === 'undefined') return;
    const m = matchMedia(query);
    const on = () => setReduced(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return reduced;
}

function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

// ---------------------------------------------------------------- nebula

const nebulaVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const nebulaFragment = /* glsl */ `
  uniform float uTime;
  uniform vec2 uScreen;
  uniform vec2 uOffset;
  varying vec2 vUv;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + 17.0; a *= 0.5; }
    return v;
  }

  void main() {
    vec2 p = (vUv - 0.5) * vec2(uScreen.x / uScreen.y, 1.0) * 2.4 + uOffset / uScreen.y;
    float t = uTime * 0.015;
    float n1 = fbm(p * 1.2 + vec2(t, -t * 0.6));
    float n2 = fbm(p * 2.2 - vec2(t * 0.7, t) + n1 * 1.6);
    // a soft diagonal "milky way" band, plus patchy clouds everywhere
    float band = exp(-pow((p.y - 0.4 * p.x - 0.35) * 1.5, 2.0));
    float cloud = smoothstep(0.36, 0.9, n2) * (0.35 + 0.65 * band);
    vec3 violet = vec3(0.40, 0.25, 0.65);
    vec3 teal = vec3(0.10, 0.40, 0.58);
    vec3 rose = vec3(0.70, 0.28, 0.42);
    vec3 col = mix(violet, teal, smoothstep(0.35, 0.7, n1));
    col = mix(col, rose, smoothstep(0.62, 0.9, n2) * 0.4);
    float a = cloud * 0.85 + band * 0.1;
    gl_FragColor = vec4(col * a, a);
  }
`;

/** Slowly churning coloured haze far behind everything. */
export function Nebula({ parallax, still = false }: { parallax: Parallax; still?: boolean }) {
  const size = useThree((s) => s.size);
  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uScreen: { value: new Vector2(1, 1) }, uOffset: { value: new Vector2() } }), []);
  const mat = useRef<ShaderMaterial>(null);
  useFrame((state) => {
    // Write through the material: it holds its own copies of the uniform entries.
    const u = mat.current?.uniforms;
    if (!u) return;
    if (!still) u.uTime.value = state.clock.elapsedTime + 40;
    u.uScreen.value.set(size.width, size.height);
    u.uOffset.value.set(parallax.current.x * 6, parallax.current.y * 6);
  });
  return (
    <mesh position={[0, 0, -3500]} scale={[size.width, size.height, 1]}>
      <planeGeometry args={[1, 1]} />
      <shaderMaterial
        ref={mat}
        vertexShader={nebulaVertex}
        fragmentShader={nebulaFragment}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        blending={AdditiveBlending}
      />
    </mesh>
  );
}

// ---------------------------------------------------------------- twinkling stars

const starVertex = /* glsl */ `
  uniform float uTime;
  uniform vec2 uScreen;
  uniform vec2 uOffset;
  uniform float uDpr;
  attribute float aSize;
  attribute float aPhase;
  attribute float aSpeed;
  attribute vec3 aColor;
  varying float vAlpha;
  varying vec3 vColor;
  varying float vSize;
  void main() {
    // position.xy is 0..1 across the screen; wrap so drifting stars come back on the other side
    vec2 p = fract(position.xy + uOffset / uScreen) - 0.5;
    vec3 world = vec3(p * (uScreen + 40.0), position.z);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(world, 1.0);
    float tw = 0.5 + 0.5 * sin(uTime * aSpeed + aPhase);
    tw = tw * tw;
    vAlpha = mix(0.3, 1.0, tw);
    vColor = aColor;
    vSize = aSize;
    gl_PointSize = aSize * 3.0 * uDpr * mix(0.8, 1.2, tw);
  }
`;

const starFragment = /* glsl */ `
  varying float vAlpha;
  varying vec3 vColor;
  varying float vSize;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c);
    // the sprite is 3x the star: a bright core in the middle third, soft glow around it
    float core = smoothstep(0.17, 0.05, d);
    float glow = exp(-d * d * 22.0) * 0.6;
    float spikes = 0.0;
    if (vSize > 4.0) {
      spikes = (max(0.0, 1.0 - abs(c.x) * 22.0) + max(0.0, 1.0 - abs(c.y) * 22.0)) * max(0.0, 1.0 - d * 2.0) * 0.9;
    }
    float a = (core + glow + spikes) * vAlpha;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vColor * a, a);
  }
`;

type StarLayerProps = {
  count: number;
  size: [number, number];
  /** Pixels per second the layer drifts (x, y). Nearer layers drift faster. */
  drift: [number, number];
  /** Pixels the layer shifts at full pointer deflection. */
  depth: number;
  seed: number;
  parallax: Parallax;
  still: boolean;
};

function StarLayer({ count, size: [smin, smax], drift, depth, seed, parallax, still }: StarLayerProps) {
  const screen = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);
  const geo = useMemo(() => {
    const rand = seeded(seed);
    const pos: number[] = [];
    const size: number[] = [];
    const phase: number[] = [];
    const speed: number[] = [];
    const color: number[] = [];
    const tints = [
      [1, 1, 1],
      [0.82, 0.9, 1],
      [1, 0.93, 0.82],
      [0.9, 0.85, 1],
    ];
    for (let i = 0; i < count; i++) {
      pos.push(rand(), rand(), -3000);
      size.push(smin + (smax - smin) * Math.pow(rand(), 2.2));
      phase.push(rand() * Math.PI * 2);
      speed.push(0.6 + rand() * 2.4);
      const t = tints[Math.floor(rand() * tints.length)];
      const b = 0.55 + rand() * 0.45;
      color.push(t[0] * b, t[1] * b, t[2] * b);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('aSize', new Float32BufferAttribute(size, 1));
    g.setAttribute('aPhase', new Float32BufferAttribute(phase, 1));
    g.setAttribute('aSpeed', new Float32BufferAttribute(speed, 1));
    g.setAttribute('aColor', new Float32BufferAttribute(color, 3));
    return g;
  }, [count, smin, smax, seed]);
  useEffect(() => () => geo.dispose(), [geo]);

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uScreen: { value: new Vector2(1, 1) },
      uOffset: { value: new Vector2() },
      uDpr: { value: 1 },
    }),
    [],
  );
  const travelled = useRef([0, 0]);
  const mat = useRef<ShaderMaterial>(null);

  useFrame((state, dt) => {
    const u = mat.current?.uniforms;
    if (!u) return;
    if (!still) {
      u.uTime.value = state.clock.elapsedTime;
      travelled.current[0] += drift[0] * Math.min(dt, 0.1);
      travelled.current[1] += drift[1] * Math.min(dt, 0.1);
    }
    u.uScreen.value.set(screen.width, screen.height);
    u.uDpr.value = dpr;
    u.uOffset.value.set(travelled.current[0] + parallax.current.x * depth, travelled.current[1] + parallax.current.y * depth);
  });

  return (
    <points geometry={geo} frustumCulled={false}>
      <shaderMaterial
        ref={mat}
        vertexShader={starVertex}
        fragmentShader={starFragment}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        blending={AdditiveBlending}
      />
    </points>
  );
}

/** Three layers of twinkling stars: far and faint, middle, and a few big near ones. */
export function TwinklingStars({ parallax, still = false }: { parallax: Parallax; still?: boolean }) {
  return (
    <>
      <StarLayer count={600} size={[1.2, 2.4]} drift={[-1.5, 0.3]} depth={5} seed={3} parallax={parallax} still={still} />
      <StarLayer count={200} size={[2, 3.6]} drift={[-4, 0.8]} depth={14} seed={5} parallax={parallax} still={still} />
      <StarLayer count={40} size={[3.5, 8]} drift={[-8, 1.6]} depth={30} seed={9} parallax={parallax} still={still} />
    </>
  );
}

// ---------------------------------------------------------------- shooting stars

/** A soft streak, drawn once on a canvas: tail on the left fades in to a bright head on the right. */
function makeStreakTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 32;
  const g = c.getContext('2d')!;
  const along = g.createLinearGradient(0, 0, 256, 0);
  along.addColorStop(0, 'rgba(120,170,255,0)');
  along.addColorStop(0.7, 'rgba(190,215,255,0.45)');
  along.addColorStop(1, 'rgba(255,255,255,1)');
  g.fillStyle = along;
  g.fillRect(0, 0, 256, 32);
  // fade out towards the top and bottom edges
  g.globalCompositeOperation = 'destination-in';
  const across = g.createLinearGradient(0, 0, 0, 32);
  across.addColorStop(0, 'rgba(0,0,0,0)');
  across.addColorStop(0.5, 'rgba(0,0,0,1)');
  across.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = across;
  g.fillRect(0, 0, 256, 32);
  // glowing head
  g.globalCompositeOperation = 'lighter';
  const head = g.createRadialGradient(248, 16, 0, 248, 16, 14);
  head.addColorStop(0, 'rgba(255,255,255,1)');
  head.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = head;
  g.fillRect(220, 0, 36, 32);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

type Streak = { active: boolean; t: number; dur: number; x: number; y: number; vx: number; vy: number; len: number };

function ShootingStar({ streak }: { streak: MutableRefObject<Streak> }) {
  const mesh = useRef<Mesh>(null);
  // Head at the origin, tail along -x, so scaling x stretches the tail behind it.
  const geo = useMemo(() => new PlaneGeometry(1, 1).translate(-0.5, 0, 0), []);
  const tex = useMemo(makeStreakTexture, []);
  useEffect(
    () => () => {
      geo.dispose();
      tex.dispose();
    },
    [geo, tex],
  );
  const mat = useRef<MeshBasicMaterial>(null);

  useFrame((_, dt) => {
    const s = streak.current;
    const m = mesh.current;
    if (!m) return;
    if (!s.active) {
      m.visible = false;
      return;
    }
    s.t += Math.min(dt, 0.05);
    const p = s.t / s.dur;
    if (p >= 1) {
      s.active = false;
      m.visible = false;
      return;
    }
    m.visible = true;
    m.position.set(s.x + s.vx * s.t, s.y + s.vy * s.t, -2000);
    m.rotation.z = Math.atan2(s.vy, s.vx);
    m.scale.set(s.len * Math.min(1, p / 0.25), 7, 1);
    if (mat.current) mat.current.opacity = Math.sin(Math.PI * p);
  });

  return (
    <mesh ref={mesh} geometry={geo} visible={false} frustumCulled={false}>
      <meshBasicMaterial ref={mat} map={tex} transparent opacity={0} depthWrite={false} blending={AdditiveBlending} toneMapped={false} />
    </mesh>
  );
}

/** Every few seconds a streak crosses the upper sky at a random angle. */
export function ShootingStars({ minGap = 2.5, maxGap = 7 }: { minGap?: number; maxGap?: number }) {
  const size = useThree((s) => s.size);
  const slots = [useRef<Streak>(idle()), useRef<Streak>(idle())];
  const next = useRef(1.5);

  useFrame((_, dt) => {
    next.current -= Math.min(dt, 0.1);
    if (next.current > 0) return;
    next.current = minGap + Math.random() * (maxGap - minGap);
    const slot = slots.find((s) => !s.current.active);
    if (!slot) return;
    const goingRight = Math.random() < 0.5;
    const angle = (goingRight ? 0 : Math.PI) + (goingRight ? -1 : 1) * (0.3 + Math.random() * 0.45); // 17-43 degrees downwards
    const speed = 520 + Math.random() * 320;
    // Start on the side it flies away from, so the whole streak crosses open sky.
    const startX = (Math.random() * 0.5 + 0.05) * size.width * 0.5;
    slot.current = {
      active: true,
      t: 0,
      dur: 0.9 + Math.random() * 0.5,
      x: goingRight ? -startX : startX,
      y: size.height * (0.12 + Math.random() * 0.33),
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      len: 160 + Math.random() * 200,
    };
  });

  return (
    <>
      {slots.map((s, i) => (
        <ShootingStar key={i} streak={s} />
      ))}
    </>
  );
}

function idle(): Streak {
  return { active: false, t: 0, dur: 1, x: 0, y: 0, vx: 0, vy: 0, len: 0 };
}

// ---------------------------------------------------------------- floating robot

type Trip = {
  t: number;
  dur: number;
  from: [number, number];
  ctrl: [number, number];
  to: [number, number];
  z: number;
  scale: number;
  spin: number;
  phase: number;
};

function planTrip(width: number, height: number): Trip {
  const leftToRight = Math.random() < 0.5;
  // Sometimes close and big (in front of the globe), sometimes small and far (behind it).
  const near = Math.random() < 0.6;
  const scale = near ? 110 + Math.random() * 50 : 55 + Math.random() * 25;
  const margin = scale + 40;
  const x0 = (leftToRight ? -1 : 1) * (width / 2 + margin);
  const y0 = height * (-0.05 + Math.random() * 0.45);
  const y1 = height * (-0.05 + Math.random() * 0.45);
  const lift = height * (Math.random() - 0.5) * 0.4;
  return {
    t: 0,
    dur: (near ? 16 : 24) + Math.random() * 10,
    from: [x0, y0],
    ctrl: [(Math.random() - 0.5) * width * 0.4, (y0 + y1) / 2 + lift],
    to: [-x0, y1],
    z: near ? 2600 : -1800,
    scale,
    spin: (Math.random() < 0.5 ? -1 : 1) * (0.25 + Math.random() * 0.35),
    phase: Math.random() * 10,
  };
}

/** Posty Bot drifting across the sky on a random curve, tumbling slowly, with a little jet. */
export function FloatingRobot({ firstDelay = 1.5, minGap = 2, maxGap = 7 }: { firstDelay?: number; minGap?: number; maxGap?: number }) {
  const size = useThree((s) => s.size);
  const group = useRef<Group>(null);
  const flame = useRef<Group>(null);
  const trip = useRef<Trip | null>(null);
  const wait = useRef(firstDelay);

  useFrame((state, dt) => {
    const g = group.current;
    if (!g) return;
    const step = Math.min(dt, 0.1);
    if (!trip.current) {
      g.visible = false;
      wait.current -= step;
      if (wait.current <= 0) trip.current = planTrip(size.width, size.height);
      return;
    }
    const tr = trip.current;
    tr.t += step;
    const p = tr.t / tr.dur;
    if (p >= 1) {
      trip.current = null;
      wait.current = minGap + Math.random() * (maxGap - minGap);
      g.visible = false;
      return;
    }
    // quadratic bezier from -> ctrl -> to, with a gentle bob
    const u = 1 - p;
    const x = u * u * tr.from[0] + 2 * u * p * tr.ctrl[0] + p * p * tr.to[0];
    const y = u * u * tr.from[1] + 2 * u * p * tr.ctrl[1] + p * p * tr.to[1];
    const time = state.clock.elapsedTime + tr.phase;
    g.visible = true;
    g.position.set(x, y + Math.sin(time * 1.3) * tr.scale * 0.08, tr.z);
    g.scale.setScalar(tr.scale);
    g.rotation.set(0.35 + Math.sin(time * 0.45) * 0.35, tr.t * tr.spin, Math.sin(time * 0.33) * 0.3);
    if (flame.current) {
      const f = 0.8 + Math.sin(time * 31) * 0.12 + Math.sin(time * 47) * 0.08;
      flame.current.scale.set(1, f, 1);
    }
  });

  return (
    <group ref={group} visible={false}>
      {/* centre the ~0.75-tall model on the group's origin */}
      <group position={[0, -0.35, 0]}>
        <RobotModel status="navigating" />
        <group ref={flame} position={[0, 0.02, 0]}>
          <mesh position={[0, -0.12, 0]} rotation={[Math.PI, 0, 0]}>
            <coneGeometry args={[0.1, 0.24, 12]} />
            <meshBasicMaterial color="#ffb347" transparent opacity={0.9} />
          </mesh>
          <mesh position={[0, -0.08, 0]} rotation={[Math.PI, 0, 0]}>
            <coneGeometry args={[0.055, 0.14, 12]} />
            <meshBasicMaterial color="#fff3c4" />
          </mesh>
        </group>
      </group>
    </group>
  );
}
