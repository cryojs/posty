import { useFrame } from '@react-three/fiber';
import { use, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { STATIONS } from './stations';

/**
 * A folded-paper Earth: a low-poly sphere whose facets are colored land or sea,
 * with each corner nudged in or out a little so the faces catch the light like creases.
 *
 * Shared by the landing page (peeking up from the bottom) and the order transition,
 * so the two can hand off without a visible swap.
 */

/** The landing page's framing: the top of the globe peeking up from the bottom of the screen. */
export const PEEK = { fov: 35, distance: 3, lift: 1.25, lat: 18, lon: -40 };

/** Space behind the globe, and the paper the control room is printed on. */
export const SPACE = '#121a2c';

const DETAIL = 14;
const CRUMPLE = 0.01;
const OCEAN = ['#2f5aa8', '#3a66b4', '#3460ad', '#4470bb'];
const LAND = ['#ead9b4', '#e2cd9f', '#dcc391', '#efe1c0'];
const ICE = ['#fbf7ee', '#f1ebdd'];

/** Unit-sphere point for a latitude/longitude (y = north pole, lon 0 faces +z). */
export function latLonToVec(lat: number, lon: number, r = 1, out = new THREE.Vector3()): THREE.Vector3 {
  const p = (lat * Math.PI) / 180;
  const l = (lon * Math.PI) / 180;
  return out.set(r * Math.cos(p) * Math.sin(l), r * Math.sin(p), r * Math.cos(p) * Math.cos(l));
}

function vecToLatLon(v: THREE.Vector3): [number, number] {
  const n = v.clone().normalize();
  return [(Math.asin(n.y) * 180) / Math.PI, (Math.atan2(n.x, n.z) * 180) / Math.PI];
}

/**
 * Point the camera at the globe. `lift` moves the globe down the screen
 * (in globe radii) by aiming above its center; 0 centers it.
 */
export function placeGlobeCamera(
  camera: THREE.PerspectiveCamera,
  dir: THREE.Vector3,
  distance: number,
  lift: number,
) {
  camera.position.copy(dir).setLength(distance);
  // "up" on screen = north, projected onto the plane facing the camera
  const north = new THREE.Vector3(0, 1, 0).addScaledVector(dir, -dir.y / dir.lengthSq());
  if (north.lengthSq() < 1e-8) north.set(0, 0, -1);
  north.normalize();
  camera.up.set(0, 1, 0);
  camera.lookAt(north.multiplyScalar(lift));
  // on tall screens keep the same width of view, so the globe still fits side to side
  const half = THREE.MathUtils.degToRad(PEEK.fov / 2);
  camera.fov = camera.aspect < 1 ? THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(half) / camera.aspect)) : PEEK.fov;
  // stay sharp right down to the surface
  camera.near = Math.max(1e-4, (distance - 1) * 0.2);
  camera.far = distance + 2;
  camera.updateProjectionMatrix();
}

type Rings = number[][];
interface Geo {
  q: number;
  land: Rings;
  lakes: Rings;
}

// Natural Earth 110m land + the biggest 50m lakes (public domain), trimmed to ~100 KB.
let geoPromise: Promise<Geo> | null = null;
function loadGeo(): Promise<Geo> {
  geoPromise ??= import('./geo.json').then((m) => m.default as Geo);
  return geoPromise;
}

/** Rasterize land into an equirectangular mask once, then sample it per facet. */
function landSampler(geo: Geo): (lat: number, lon: number) => boolean {
  const W = 2048;
  const H = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const draw = (rings: Rings) => {
    for (const r of rings) {
      ctx.beginPath();
      for (let i = 0; i < r.length; i += 2) {
        const x = ((r[i] * geo.q + 180) / 360) * W;
        const y = ((90 - r[i + 1] * geo.q) / 180) * H;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
    }
  };
  ctx.fillStyle = '#fff';
  draw(geo.land);
  ctx.fillStyle = '#000';
  draw(geo.lakes);
  const px = ctx.getImageData(0, 0, W, H).data;
  return (lat, lon) => {
    const x = Math.min(W - 1, Math.max(0, Math.floor(((lon + 180) / 360) * W)));
    const y = Math.min(H - 1, Math.max(0, Math.floor(((90 - lat) / 180) * H)));
    return px[(y * W + x) * 4] > 127;
  };
}

/** Cheap, stable pseudo-random in [0, 1) from a few numbers. */
function hash(a: number, b: number, c: number): number {
  const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

function buildGeometry(isLand: (lat: number, lon: number) => boolean): THREE.BufferGeometry {
  const geom = new THREE.IcosahedronGeometry(1, DETAIL); // non-indexed: 3 vertices per face
  const pos = geom.getAttribute('position') as THREE.BufferAttribute;
  const faces = pos.count / 3;

  // facets are colored from their center, before crumpling moves the corners
  const centers: THREE.Vector3[] = [];
  const v = new THREE.Vector3();
  for (let f = 0; f < faces; f++) {
    const c = new THREE.Vector3();
    for (let k = 0; k < 3; k++) c.add(v.fromBufferAttribute(pos, f * 3 + k));
    centers.push(c.normalize());
  }
  // every station sits on land, even where the coarse coastline says lake
  const forced = new Set(
    STATIONS.map((s) => {
      const p = latLonToVec(s.lat, s.lon);
      let best = 0;
      for (let f = 1; f < faces; f++) if (centers[f].dot(p) > centers[best].dot(p)) best = f;
      return best;
    }),
  );

  const colors = new Float32Array(pos.count * 3);
  const col = new THREE.Color();
  for (let f = 0; f < faces; f++) {
    const [lat, lon] = vecToLatLon(centers[f]);
    const pick = hash(centers[f].x, centers[f].y, centers[f].z);
    const palette = Math.abs(lat) > 72 ? ICE : forced.has(f) || isLand(lat, lon) ? LAND : OCEAN;
    col.set(palette[Math.floor(pick * palette.length)]);
    for (let k = 0; k < 3; k++) col.toArray(colors, (f * 3 + k) * 3);
  }

  // crumple: shared corners move together, so the paper stays closed
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const r = 1 + (hash(+v.x.toFixed(4), +v.y.toFixed(4), +v.z.toFixed(4)) - 0.5) * 2 * CRUMPLE;
    v.multiplyScalar(r);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geom.computeVertexNormals();
  return geom;
}

let geometryCache: THREE.BufferGeometry | null = null;

/** The globe mesh, radius ~1 at the origin. Suspends until the coastline data has loaded. */
export function OrigamiGlobe({ onReady }: { onReady?: () => void }) {
  const geo = use(loadGeo());
  const geometry = useMemo(() => (geometryCache ??= buildGeometry(landSampler(geo))), [geo]);
  const ready = useRef(onReady);
  ready.current = onReady;
  useEffect(() => {
    ready.current?.();
  }, []);
  return (
    <mesh geometry={geometry}>
      <meshStandardMaterial vertexColors flatShading roughness={0.95} metalness={0} />
    </mesh>
  );
}

/** Lights for the globe. The key light rides with the camera, up and to the left, so the side facing you is lit. */
export function GlobeLights() {
  const light = useRef<THREE.DirectionalLight>(null);
  const right = useMemo(() => new THREE.Vector3(), []);
  const up = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera }) => {
    if (!light.current) return;
    right.setFromMatrixColumn(camera.matrixWorld, 0);
    up.setFromMatrixColumn(camera.matrixWorld, 1);
    const d = camera.position.length();
    light.current.position.copy(camera.position).addScaledVector(up, d * 0.7).addScaledVector(right, -d * 0.6);
  });
  return (
    <>
      <ambientLight intensity={0.9} />
      <hemisphereLight args={['#fff8ea', '#1b2440', 0.6]} />
      <directionalLight ref={light} intensity={1.7} />
    </>
  );
}
