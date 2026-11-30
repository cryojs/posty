import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { type CSSProperties, type ReactNode, useEffect, useMemo, useRef } from 'react';
import { AdditiveBlending, BackSide, Color, type Group, IcosahedronGeometry, Quaternion, Vector3 } from 'three';
import { buildPaperEarth, latLonToVector } from './earth';
import { FloatingRobot, Nebula, ShootingStars, TwinklingStars, useParallax, usePrefersReducedMotion } from './Space';

/** Deep-space background behind the globe (CSS). */
export const SPACE_BACKGROUND = 'radial-gradient(ellipse 120% 80% at 50% 100%, #1c2a4d 0%, #0e1426 55%, #080b16 100%)';

/** Where the globe sits on screen. */
export type GlobeLayout = 'peek' | 'full';

// ---------------------------------------------------------------- the globe

/** Pick (or vary) the clouds deterministically. */
function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** Crumpled tissue-paper clouds drifting just above the surface. */
function Clouds({ count = 16 }: { count?: number }) {
  const puffs = useMemo(() => {
    const rand = seeded(7);
    const geo = new IcosahedronGeometry(1, 1);
    return Array.from({ length: count }, () => {
      const lat = (rand() * 2 - 1) * 65;
      const lon = rand() * 360 - 180;
      const up = latLonToVector(lat, lon);
      const pos = up.clone().multiplyScalar(1.045);
      // Lie flat on the surface: local +z points away from the earth.
      const quat = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), up);
      const spin = rand() * Math.PI;
      const blobs = Array.from({ length: 3 + Math.floor(rand() * 4) }, (_, i) => ({
        x: (i - 2) * 0.04 + (rand() - 0.5) * 0.02,
        y: (rand() - 0.5) * 0.025,
        s: 0.022 + rand() * 0.02,
        r: rand() * Math.PI,
      }));
      quat.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), spin));
      return { pos, quat, blobs, geo };
    });
  }, [count]);

  return (
    <group>
      {puffs.map((p, i) => (
        <group key={i} position={p.pos} quaternion={p.quat}>
          {p.blobs.map((b, j) => (
            <mesh key={j} geometry={p.geo} position={[b.x, b.y, 0]} rotation={[0, 0, b.r]} scale={[b.s * 1.5, b.s, b.s * 0.3]}>
              <meshStandardMaterial color="#ffffff" emissive="#b8c7e0" emissiveIntensity={0.35} flatShading transparent opacity={0.88} roughness={1} />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  );
}

const glowVertex = /* glsl */ `
  varying vec3 vNormal;
  void main() {
    vNormal = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const glowFragment = /* glsl */ `
  uniform vec3 color;
  varying vec3 vNormal;
  void main() {
    // Back faces of a slightly bigger sphere: brightest at the planet's edge, fading outwards.
    float i = pow(clamp(-vNormal.z * 2.0, 0.0, 1.0), 2.5) * 0.85;
    gl_FragColor = vec4(color * i, i);
  }
`;

/** Soft blue rim around the planet, the "seen from space" glow. */
function Atmosphere() {
  const uniforms = useMemo(() => ({ color: { value: new Color('#6fb4ff') } }), []);
  return (
    <mesh scale={1.14}>
      <sphereGeometry args={[1, 64, 32]} />
      <shaderMaterial
        vertexShader={glowVertex}
        fragmentShader={glowFragment}
        uniforms={uniforms}
        side={BackSide}
        blending={AdditiveBlending}
        transparent
        depthWrite={false}
      />
    </mesh>
  );
}

export type PaperEarthProps = {
  /** Radians per second around the earth's axis. Real direction (west to east). */
  speed?: number;
  /** Longitude (degrees) facing the viewer at the start. */
  startLongitude?: number;
  /** Tip the north pole away from the viewer (radians), so a globe peeking from the bottom shows mid-latitudes rather than the Arctic. */
  lean?: number;
  /** Sideways tilt of the spin axis (radians). The real earth's is 0.41. */
  tilt?: number;
  clouds?: boolean;
  atmosphere?: boolean;
  /** Icosphere subdivisions; lower for slow devices. */
  detail?: number;
  /** How deeply the paper is folded: 1 is the full origami crumple, lower is smoother paper. */
  crumple?: number;
};

/**
 * The origami earth, radius 1, centred on the origin. Put it anywhere in an R3F scene
 * (scale/position the parent group). Needs some light: see `EarthLights`.
 */
export function PaperEarth({ speed = 0.05, startLongitude = -40, lean = 0.55, tilt = 0.12, clouds = true, atmosphere = true, detail = 18, crumple = 1 }: PaperEarthProps) {
  const geometry = useMemo(() => {
    // the same defaults as buildPaperEarth, scaled
    const soften = Math.min(1, 18 / detail);
    return buildPaperEarth({ detail, landHeight: 0.022 * Math.sqrt(soften) * Math.max(crumple, 0.6), fold: 0.03 * soften * crumple });
  }, [detail, crumple]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const spin = useRef<Group>(null);
  const sky = useRef<Group>(null);

  useFrame((_, dt) => {
    const step = Math.min(dt, 1 / 20) * speed;
    if (spin.current) spin.current.rotation.y += step;
    if (sky.current) sky.current.rotation.y += step * 1.35; // clouds drift a bit faster
  });

  return (
    <group rotation={[-lean, 0, 0]}>
      <group rotation={[0, 0, tilt]}>
        <group ref={spin} rotation={[0, (-startLongitude * Math.PI) / 180, 0]}>
          <mesh geometry={geometry}>
            <meshStandardMaterial vertexColors flatShading roughness={0.95} metalness={0} />
          </mesh>
          {clouds && (
            <group ref={sky}>
              <Clouds />
            </group>
          )}
        </group>
      </group>
      {atmosphere && <Atmosphere />}
    </group>
  );
}

/** Paper-friendly lighting: soft fill plus a low sun from the upper left so the folds show. */
export function EarthLights() {
  return (
    <>
      <ambientLight intensity={0.55} />
      <hemisphereLight args={['#dfe9ff', '#1a2140', 0.5]} />
      <directionalLight position={[-3, 2.5, 4]} intensity={2.1} />
    </>
  );
}

// ---------------------------------------------------------------- scene

/** Screen-space placement for each layout, in pixels (orthographic camera, zoom 1). */
export function globePlacement(layout: GlobeLayout, width: number, height: number, peek = 0.4) {
  if (layout === 'full') return { radius: Math.min(width, height) * 0.36, y: 0 };
  // Wide enough that the curve runs off both sides, and `peek` of the screen height shows.
  const radius = Math.max(width * 0.7, height * 0.85);
  return { radius, y: -height / 2 - radius + height * peek };
}

/** Moves and scales the globe to the layout, easing between layouts. */
function Placement({ layout, peek, children }: { layout: GlobeLayout; peek: number; children: ReactNode }) {
  const ref = useRef<Group>(null);
  const size = useThree((s) => s.size);
  const first = useRef(true);
  useFrame((_, dt) => {
    const g = ref.current;
    if (!g) return;
    const t = globePlacement(layout, size.width, size.height, peek);
    const k = first.current ? 1 : 1 - Math.exp(-dt * 3.5);
    first.current = false;
    g.position.y += (t.y - g.position.y) * k;
    const s = g.scale.x + (t.radius - g.scale.x) * k;
    g.scale.setScalar(s);
  });
  return <group ref={ref}>{children}</group>;
}

export type PaperEarthSceneProps = PaperEarthProps & {
  /** 'peek': rising from the bottom edge. 'full': whole globe in the middle. */
  layout?: GlobeLayout;
  /** In 'peek', the fraction of the screen height the globe fills. */
  peek?: number;
  /** Twinkling, drifting star layers. */
  stars?: boolean;
  /** Nebula haze and shooting stars. */
  ambient?: boolean;
  /** Posty floating across the sky now and then. */
  robot?: boolean;
  className?: string;
  style?: CSSProperties;
};

/**
 * A ready-made full-bleed space scene with the paper earth. Drop it in a sized,
 * positioned container (e.g. `absolute inset-0`) and lay your UI on top.
 */
export function PaperEarthScene({
  layout = 'peek',
  peek = 0.4,
  stars = true,
  ambient = true,
  robot = true,
  className,
  style,
  speed,
  ...earth
}: PaperEarthSceneProps) {
  // Visitors who ask for less motion get a still sky and a still globe.
  const reduced = usePrefersReducedMotion();
  return (
    <div className={className} style={{ background: SPACE_BACKGROUND, ...style }}>
      <div className="relative h-full w-full">
        <Canvas flat orthographic dpr={[1, 2]} camera={{ position: [0, 0, 5000], zoom: 1, near: 1, far: 20000 }}>
          <Sky stars={stars} ambient={ambient} robot={robot} still={reduced} />
          <EarthLights />
          <Placement layout={layout} peek={peek}>
            <PaperEarth {...earth} speed={reduced ? 0 : speed} />
          </Placement>
        </Canvas>
        {/* darker corners for depth */}
        <div
          className="pointer-events-none absolute inset-0"
          style={{ background: 'radial-gradient(ellipse 90% 75% at 50% 45%, transparent 55%, rgba(3,5,12,.55) 100%)' }}
        />
      </div>
    </div>
  );
}

function Sky({ stars, ambient, robot, still }: { stars: boolean; ambient: boolean; robot: boolean; still: boolean }) {
  const parallax = useParallax(still);
  return (
    <>
      {ambient && <Nebula parallax={parallax} still={still} />}
      {stars && <TwinklingStars parallax={parallax} still={still} />}
      {ambient && !still && <ShootingStars />}
      {robot && !still && <FloatingRobot />}
    </>
  );
}
