import { useFrame } from '@react-three/fiber';
import { memo, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { LidarMap } from '../../lidar/LidarMap';
import { useRobot } from '../../robot/store';
import type { OccupancyGrid } from '../../robot/types';
import { worldSize } from '../../lib/grid';

/** heights (m) of the stacked points drawn for each wall cell the lidar has seen */
const LAYERS = [0.04, 0.2, 0.36, 0.52, 0.68, 0.84, 1.0];
const MAX_CELLS = 120_000;
const LOW = new THREE.Color('#2f5aa8');
const HIGH = new THREE.Color('#d64534');

/** Re-reads the store's lidar map each frame, so a reset or floor change swaps it in. */
function useLidarMap(): React.RefObject<LidarMap | null> {
  const ref = useRef<LidarMap | null>(null);
  useFrame(() => {
    ref.current = useRobot.getState().lidarMap();
  });
  return ref;
}

/**
 * The map the robot has built so far, from its own scans:
 * - a wash on the floor (blue = seen free, ink = wall), like the SLAM map in RViz
 * - every wall cell as a little column of points, colored by height, so the
 *   building rises out of the floor as the robot drives
 * A 2D lidar sees one slice at ~25 cm; the columns extrude that slice so it reads as walls.
 */
export const LidarBuiltMap = memo(function LidarBuiltMap({ grid }: { grid: OccupancyGrid }) {
  const mapRef = useLidarMap();
  const { w, h } = worldSize(grid);
  const cx = grid.origin.x + w / 2;
  const cy = grid.origin.y + h / 2;

  const state = useMemo(() => {
    const geom = new THREE.BufferGeometry();
    const pos = new THREE.BufferAttribute(new Float32Array(MAX_CELLS * LAYERS.length * 3), 3);
    const col = new THREE.BufferAttribute(new Float32Array(MAX_CELLS * LAYERS.length * 3), 3);
    pos.setUsage(THREE.DynamicDrawUsage);
    col.setUsage(THREE.DynamicDrawUsage);
    geom.setAttribute('position', pos);
    geom.setAttribute('color', col);
    geom.setDrawRange(0, 0);
    // never cull: the bounding sphere would go stale as points are added
    geom.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, 0, -cy), 1e6);
    const tex = new THREE.DataTexture(new Uint8Array(grid.width * grid.height * 4), grid.width, grid.height, THREE.RGBAFormat);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    return { geom, pos, col, tex, slots: new Int32Array(grid.width * grid.height).fill(-1), used: 0, version: -1, map: null as LidarMap | null };
  }, [grid, cx, cy]);

  useEffect(
    () => () => {
      state.geom.dispose();
      state.tex.dispose();
    },
    [state],
  );

  useFrame(() => {
    const map = mapRef.current;
    if (!map || map.width !== grid.width || map.height !== grid.height) return;
    if (map !== state.map) {
      // new map (reset or new floor): start over
      state.map = map;
      state.slots.fill(-1);
      state.used = 0;
      state.version = -1;
      state.geom.setDrawRange(0, 0);
      // replay all occupied cells from the new map
      map.changed = [];
      for (let i = 0; i < map.occupied.length; i++) if (map.occupied[i]) map.changed.push(i);
    }
    if (map.version === state.version) return;
    state.version = map.version;

    state.tex.image.data = map.rgba;
    state.tex.needsUpdate = true;

    if (map.changed.length === 0) return;
    const P = state.pos.array as Float32Array;
    const C = state.col.array as Float32Array;
    const n = LAYERS.length;
    const r = grid.resolution;
    state.pos.clearUpdateRanges();
    state.col.clearUpdateRanges();
    const c = new THREE.Color();
    for (const idx of map.changed) {
      let slot = state.slots[idx];
      const on = map.occupied[idx] === 1;
      if (slot < 0) {
        if (!on || state.used >= MAX_CELLS) continue;
        slot = state.used++;
        state.slots[idx] = slot;
      }
      const x = grid.origin.x + ((idx % grid.width) + 0.5) * r;
      const y = grid.origin.y + (Math.floor(idx / grid.width) + 0.5) * r;
      for (let k = 0; k < n; k++) {
        const o = (slot * n + k) * 3;
        // a little jitter so it reads as a point cloud, not a grid
        P[o] = x + (Math.random() - 0.5) * r * 0.8;
        P[o + 1] = on ? LAYERS[k] + (Math.random() - 0.5) * 0.05 : -1000;
        P[o + 2] = -(y + (Math.random() - 0.5) * r * 0.8);
        c.copy(LOW).lerp(HIGH, k / (n - 1));
        C[o] = c.r;
        C[o + 1] = c.g;
        C[o + 2] = c.b;
      }
      state.pos.addUpdateRange(slot * n * 3, n * 3);
      state.col.addUpdateRange(slot * n * 3, n * 3);
    }
    map.changed = [];
    state.pos.needsUpdate = true;
    state.col.needsUpdate = true;
    state.geom.setDrawRange(0, state.used * n);
  });

  return (
    <>
      <mesh rotation-x={-Math.PI / 2} position={[cx, 0.006, -cy]} renderOrder={1}>
        <planeGeometry args={[w, h]} />
        <meshBasicMaterial map={state.tex} transparent depthWrite={false} toneMapped={false} />
      </mesh>
      <points geometry={state.geom} frustumCulled={false}>
        <pointsMaterial size={0.11} sizeAttenuation vertexColors toneMapped={false} />
      </points>
    </>
  );
});

/** The latest sweep: faint rays from the lidar and bright dots where they hit. */
export function LiveScan() {
  const mapRef = useLidarMap();
  const state = useMemo(() => {
    const max = 1440;
    const rays = new THREE.BufferGeometry();
    rays.setAttribute('position', new THREE.BufferAttribute(new Float32Array(max * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage));
    const hits = new THREE.BufferGeometry();
    hits.setAttribute('position', new THREE.BufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage));
    return { rays, hits, stamp: -1 };
  }, []);
  useEffect(
    () => () => {
      state.rays.dispose();
      state.hits.dispose();
    },
    [state],
  );

  useFrame(() => {
    const scan = mapRef.current?.lastScan;
    if (!scan || scan.stamp === state.stamp) return;
    state.stamp = scan.stamp;
    const R = state.rays.getAttribute('position') as THREE.BufferAttribute;
    const H = state.hits.getAttribute('position') as THREE.BufferAttribute;
    const ra = R.array as Float32Array;
    const ha = H.array as Float32Array;
    const { pose, height } = scan;
    let nr = 0;
    let nh = 0;
    // draw every other ray so the fan stays light; all hit points
    for (let i = 0; i < scan.ranges.length && i < 1440; i++) {
      const a = pose.theta + scan.angleMin + i * scan.angleIncrement;
      const r = scan.ranges[i];
      const hit = Number.isFinite(r) && r <= scan.rangeMax;
      const d = hit ? r : scan.rangeMax;
      const ex = pose.x + Math.cos(a) * d;
      const ey = pose.y + Math.sin(a) * d;
      if (i % 2 === 0) {
        ra.set([pose.x, height, -pose.y, ex, height, -ey], nr * 6);
        nr++;
      }
      if (hit) {
        ha.set([ex, height, -ey], nh * 3);
        nh++;
      }
    }
    R.needsUpdate = true;
    H.needsUpdate = true;
    state.rays.setDrawRange(0, nr * 2);
    state.hits.setDrawRange(0, nh);
    state.rays.computeBoundingSphere();
    state.hits.computeBoundingSphere();
  });

  return (
    <>
      <lineSegments geometry={state.rays} frustumCulled={false}>
        <lineBasicMaterial color="#d64534" transparent opacity={0.12} depthWrite={false} />
      </lineSegments>
      <points geometry={state.hits} frustumCulled={false}>
        <pointsMaterial size={0.11} color="#ff3b1f" sizeAttenuation toneMapped={false} />
      </points>
    </>
  );
}
