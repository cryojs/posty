import { useFrame } from '@react-three/fiber';
import { memo, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { FREE, OCCUPIED } from '../../lib/grid';
import { useRobot } from '../../robot/store';
import type { FloorPlan, OccupancyGrid } from '../../robot/types';
import type { Furniture, PersonPose, SeatingArea, WorldView } from '../../robot/world';
import { GridWalls } from './GridWalls';
import { COLORS } from './coords';

/**
 * What the robot's camera sees that the maps don't draw: full-height walls, the seat rows
 * in the classrooms and lecture halls as desks, and (in the simulator) the furniture and
 * people from robot/world.ts. Only the POV camera renders this.
 */

/** walls as the camera sees them: ceiling height, not the map's knee-high blocks */
const POV_WALL_HEIGHT = 2.6;
const SKIRTING = 0.12;
const DESK_HEIGHT = 0.74;
const WALL = '#eee4d2';
const SKIRT = '#3a4563';

const WOOD = '#c89f6d';
const WOOD_DARK = '#9c7246';
const METAL = '#8a93a6';
const PANTS = ['#1f2a44', '#3a4563', '#5b4a3a', '#2b3a2f'];
const SKIN = ['#f1c9a5', '#d9a47a', '#a8714a', '#7a4a2e', '#e8b894'];
const SEAT_COLORS = [COLORS.blue, COLORS.red, '#3f7d4e', '#e8913a'];
const SHIRT_POOL = ['#d64534', '#2f5aa8', '#3f7d4e', '#e8913a', '#7a4fa0', '#1f2a44', '#c89f6d', '#e6c84a', '#4fa3a5', '#f2a7c3', '#8a93a6', '#ffffff'];
const HAIR = ['#2a1f17', '#5b3a22', '#1f2a44', '#8a5a2b', '#c9a15a'];

function useWorld(): WorldView | null {
  const client = useRobot((s) => s.client);
  return useMemo(() => client?.getWorld?.() ?? null, [client]);
}

/** Splits the floor's walls into real walls and, inside seating areas, desk rows. */
function splitSeats(grid: OccupancyGrid, seating: SeatingArea[], floor: number) {
  const walls = Int8Array.from(grid.data);
  const desks = new Int8Array(grid.data.length);
  for (const a of seating) {
    if (a.floor !== floor) continue;
    const x0 = Math.max(0, Math.floor((a.min.x - grid.origin.x) / grid.resolution));
    const x1 = Math.min(grid.width - 1, Math.floor((a.max.x - grid.origin.x) / grid.resolution));
    const y0 = Math.max(0, Math.floor((a.min.y - grid.origin.y) / grid.resolution));
    const y1 = Math.min(grid.height - 1, Math.floor((a.max.y - grid.origin.y) / grid.resolution));
    for (let cy = y0; cy <= y1; cy++)
      for (let cx = x0; cx <= x1; cx++) {
        const i = cy * grid.width + cx;
        if (walls[i] === OCCUPIED) {
          walls[i] = FREE;
          desks[i] = OCCUPIED;
        }
      }
  }
  return { walls: { ...grid, data: walls }, desks: { ...grid, data: desks } };
}

export const PovWalls = memo(function PovWalls({ plan }: { plan: FloorPlan }) {
  const world = useWorld();
  const split = useMemo(
    () => (world?.seating.length ? splitSeats(plan.grid, world.seating, plan.floor) : null),
    [plan.grid, plan.floor, world],
  );
  const walls = split?.walls ?? plan.grid;
  return (
    <>
      {/* painted walls on a dark skirting board, so corners and doorways read at a glance */}
      <GridWalls grid={walls} outline={false} height={SKIRTING} color={SKIRT} />
      <GridWalls grid={walls} outline={false} base={SKIRTING} height={POV_WALL_HEIGHT - SKIRTING} color={WALL} />
      {split && (
        <>
          {/* each desk row: a darker front panel under a light top */}
          <GridWalls grid={split.desks} outline={false} base={0.12} height={DESK_HEIGHT - 0.17} color={WOOD_DARK} />
          <GridWalls grid={split.desks} outline={false} base={DESK_HEIGHT - 0.05} height={0.05} color={WOOD} />
          <SeatRows grid={split.desks} seating={world!.seating.filter((a) => a.floor === plan.floor)} />
        </>
      )}
    </>
  );
});

/** A chair behind every desk row, every 0.6 m, facing the front of the room. One instanced mesh per part. */
function SeatRows({ grid, seating }: { grid: OccupancyGrid; seating: SeatingArea[] }) {
  const seats = useMemo(() => {
    const out: { x: number; y: number; facing: number; lecture: boolean }[] = [];
    const r = grid.resolution;
    const every = Math.max(1, Math.round(0.6 / r));
    const desk = (cx: number, cy: number) => cx >= 0 && cy >= 0 && cx < grid.width && cy < grid.height && grid.data[cy * grid.width + cx] === OCCUPIED;
    for (const a of seating) {
      // chairs sit on the side of the desk away from the front
      const back = Math.sin(a.facing) > 0 ? -1 : 1;
      const x0 = Math.floor((a.min.x - grid.origin.x) / r);
      const x1 = Math.floor((a.max.x - grid.origin.x) / r);
      const y0 = Math.floor((a.min.y - grid.origin.y) / r);
      const y1 = Math.floor((a.max.y - grid.origin.y) / r);
      for (let cx = x0; cx <= x1; cx += every)
        for (let cy = y0; cy <= y1; cy++) {
          if (!desk(cx, cy) || desk(cx, cy + back) || desk(cx, cy + back * 2) || desk(cx, cy + back * 3)) continue;
          const edge = cy + (back > 0 ? 1 : 0);
          out.push({
            x: grid.origin.x + (cx + 0.5) * r,
            y: grid.origin.y + edge * r + back * 0.28,
            facing: a.facing,
            lecture: a.kind === 'lecture',
          });
        }
    }
    return out;
  }, [grid, seating]);

  // about six in ten seats taken, the same ones every time
  const students = useMemo(() => seats.filter((_, i) => ((i * 2654435761) >>> 0) % 100 < 62), [seats]);

  const seat = useRef<THREE.InstancedMesh>(null);
  const backRest = useRef<THREE.InstancedMesh>(null);
  const post = useRef<THREE.InstancedMesh>(null);
  const torso = useRef<THREE.InstancedMesh>(null);
  const headM = useRef<THREE.InstancedMesh>(null);
  const hair = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    const color = new THREE.Color();
    seats.forEach((s, i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.facing);
      const bx = -Math.cos(s.facing) * 0.2;
      const by = -Math.sin(s.facing) * 0.2;
      seat.current!.setMatrixAt(i, m.compose(new THREE.Vector3(s.x, 0.45, -s.y), q, one));
      backRest.current!.setMatrixAt(i, m.compose(new THREE.Vector3(s.x + bx, s.lecture ? 0.72 : 0.68, -(s.y + by)), q, one));
      post.current!.setMatrixAt(i, m.compose(new THREE.Vector3(s.x, 0.22, -s.y), q, one));
      color.set(s.lecture ? COLORS.red : COLORS.blue);
      seat.current!.setColorAt(i, color);
      backRest.current!.setColorAt(i, color);
    });
    students.forEach((s, i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.facing);
      // sitting a touch back from the chair's middle, leaning in
      const bx = -Math.cos(s.facing) * 0.04;
      const by = -Math.sin(s.facing) * 0.04;
      torso.current!.setMatrixAt(i, m.compose(new THREE.Vector3(s.x + bx, 0.78, -(s.y + by)), q, one));
      headM.current!.setMatrixAt(i, m.compose(new THREE.Vector3(s.x + bx, 1.2, -(s.y + by)), q, one));
      hair.current!.setMatrixAt(i, m.compose(new THREE.Vector3(s.x + bx * 2, 1.25, -(s.y + by * 2)), q, one));
      const k = (i * 7919) >>> 0;
      torso.current!.setColorAt(i, color.set(SHIRT_POOL[k % SHIRT_POOL.length]));
      headM.current!.setColorAt(i, color.set(SKIN[k % SKIN.length]));
      hair.current!.setColorAt(i, color.set(HAIR[(k >> 3) % HAIR.length]));
    });
    for (const mesh of [seat.current!, backRest.current!, post.current!, torso.current!, headM.current!, hair.current!]) {
      if (!mesh) continue;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
  }, [seats, students]);

  if (!seats.length) return null;
  return (
    <>
      <instancedMesh key={`s${seats.length}`} ref={seat} args={[undefined, undefined, seats.length]}>
        <boxGeometry args={[0.4, 0.05, 0.42]} />
        <meshStandardMaterial roughness={0.8} />
      </instancedMesh>
      <instancedMesh key={`b${seats.length}`} ref={backRest} args={[undefined, undefined, seats.length]}>
        <boxGeometry args={[0.05, 0.42, 0.42]} />
        <meshStandardMaterial roughness={0.8} />
      </instancedMesh>
      <instancedMesh key={`p${seats.length}`} ref={post} args={[undefined, undefined, seats.length]}>
        <cylinderGeometry args={[0.025, 0.025, 0.44, 6]} />
        <meshStandardMaterial color={METAL} roughness={0.6} />
      </instancedMesh>
      {/* the students in them */}
      <instancedMesh key={`t${students.length}`} ref={torso} args={[undefined, undefined, students.length]}>
        <capsuleGeometry args={[0.17, 0.3, 4, 8]} />
        <meshStandardMaterial roughness={0.85} />
      </instancedMesh>
      <instancedMesh key={`h${students.length}`} ref={headM} args={[undefined, undefined, students.length]}>
        <sphereGeometry args={[0.11, 12, 10]} />
        <meshStandardMaterial roughness={0.8} />
      </instancedMesh>
      <instancedMesh key={`r${students.length}`} ref={hair} args={[undefined, undefined, students.length]}>
        <sphereGeometry args={[0.112, 12, 10, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshStandardMaterial roughness={0.95} />
      </instancedMesh>
    </>
  );
}

// ---------------------------------------------------------------- furniture

function Box({ size, at, color, rough = 0.9 }: { size: [number, number, number]; at: [number, number, number]; color: string; rough?: number }) {
  return (
    <mesh position={at} castShadow>
      <boxGeometry args={size} />
      <meshStandardMaterial color={color} roughness={rough} />
    </mesh>
  );
}

function Legs({ w, d, h, color = METAL, r = 0.02 }: { w: number; d: number; h: number; color?: string; r?: number }) {
  return (
    <>
      {[
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].map(([sx, sz], i) => (
        <mesh key={i} position={[(sx * w) / 2, h / 2, (sz * d) / 2]}>
          <cylinderGeometry args={[r, r, h, 6]} />
          <meshStandardMaterial color={color} roughness={0.6} />
        </mesh>
      ))}
    </>
  );
}

/** A laptop, open, facing local +x. */
function Laptop({ at, turn }: { at: [number, number, number]; turn: number }) {
  return (
    <group position={at} rotation-y={turn}>
      <Box size={[0.24, 0.015, 0.33]} at={[0, 0.008, 0]} color="#c7ccd6" rough={0.4} />
      <group position={[-0.12, 0.015, 0]} rotation-z={-0.35}>
        <Box size={[0.012, 0.22, 0.33]} at={[0, 0.11, 0]} color="#c7ccd6" rough={0.4} />
        <Box size={[0.004, 0.19, 0.29]} at={[0.008, 0.11, 0]} color="#2f5aa8" rough={0.3} />
      </group>
    </group>
  );
}

/** One piece, built facing local +x and centered on the origin. `w` is local x, `d` local z. */
function Piece({ f, i }: { f: Furniture; i: number }) {
  // models face +x; a seat's facing turns it, everything else keeps the map axes
  const turn = f.facing ?? 0;
  const [w, d] = f.facing != null && Math.abs(Math.sin(turn)) > 0.7 ? [f.h, f.w] : [f.w, f.h];
  const seat = SEAT_COLORS[i % SEAT_COLORS.length];
  let body: React.ReactNode;
  switch (f.kind) {
    case 'table':
      body = (
        <>
          <Box size={[w, 0.04, d]} at={[0, DESK_HEIGHT, 0]} color={WOOD} />
          <Legs w={w - 0.1} d={d - 0.1} h={DESK_HEIGHT - 0.02} />
          {w > 1.2 && f.name === 'table' && (
            <>
              <Laptop at={[-w / 4, DESK_HEIGHT + 0.02, d / 5]} turn={i % 2 ? Math.PI / 2 : -Math.PI / 2} />
              {i % 3 !== 0 && <Laptop at={[w / 4, DESK_HEIGHT + 0.02, -d / 5]} turn={Math.PI / 2} />}
            </>
          )}
          {f.name === 'snack table' &&
            [-0.8, -0.3, 0.25, 0.75].map((x, k) => (
              <mesh key={k} position={[x, DESK_HEIGHT + 0.09, 0]} castShadow>
                <cylinderGeometry args={[0.05, 0.05, 0.16, 10]} />
                <meshStandardMaterial color={[COLORS.red, '#e6c84a', COLORS.blue, '#3f7d4e'][k]} />
              </mesh>
            ))}
          {f.name === 'sign-in table' && <Box size={[0.3, 0.02, 0.22]} at={[0.2, DESK_HEIGHT + 0.03, 0]} color="#fffdf7" />}
        </>
      );
      break;
    case 'round-table':
      body = (
        <>
          <mesh position={[0, DESK_HEIGHT, 0]} castShadow>
            <cylinderGeometry args={[w / 2, w / 2, 0.04, 20]} />
            <meshStandardMaterial color="#f3ecdf" roughness={0.7} />
          </mesh>
          <mesh position={[0, DESK_HEIGHT / 2, 0]}>
            <cylinderGeometry args={[0.04, 0.04, DESK_HEIGHT, 8]} />
            <meshStandardMaterial color={METAL} />
          </mesh>
          <mesh position={[0, 0.02, 0]}>
            <cylinderGeometry args={[0.22, 0.22, 0.03, 16]} />
            <meshStandardMaterial color={METAL} />
          </mesh>
          <mesh position={[0.1, DESK_HEIGHT + 0.06, 0.05]}>
            <cylinderGeometry args={[0.04, 0.035, 0.1, 10]} />
            <meshStandardMaterial color={i % 2 ? COLORS.red : '#fffdf7'} />
          </mesh>
        </>
      );
      break;
    case 'chair':
      body = (
        <>
          <Box size={[0.42, 0.05, 0.42]} at={[0, 0.45, 0]} color={seat} />
          <Box size={[0.05, 0.42, 0.42]} at={[-0.2, 0.68, 0]} color={seat} />
          <Legs w={0.36} d={0.36} h={0.43} r={0.015} />
        </>
      );
      break;
    case 'bench':
      body = (
        <>
          <Box size={[w, 0.06, d]} at={[0, 0.44, 0]} color={WOOD} />
          {[-1, 1].map((s) => (
            <Box key={s} size={[w - 0.08, 0.42, 0.05]} at={[0, 0.21, (s * (d - 0.2)) / 2]} color={WOOD_DARK} />
          ))}
        </>
      );
      break;
    case 'sofa':
      body = (
        <>
          <Box size={[w, 0.4, d]} at={[0, 0.2, 0]} color="#5f8f8a" />
          <Box size={[0.2, 0.45, d]} at={[-w / 2 + 0.1, 0.55, 0]} color="#5f8f8a" />
          {[-1, 1].map((s) => (
            <Box key={s} size={[w, 0.25, 0.15]} at={[0, 0.5, (s * (d - 0.15)) / 2]} color="#4f7c77" />
          ))}
        </>
      );
      break;
    case 'bin':
    case 'recycling':
      body = (
        <mesh position={[0, 0.35, 0]} castShadow>
          <cylinderGeometry args={[w / 2 - 0.02, w / 2 - 0.05, 0.7, 14]} />
          <meshStandardMaterial color={f.kind === 'bin' ? '#4a5160' : COLORS.blue} roughness={0.6} />
        </mesh>
      );
      break;
    case 'fountain':
      body = (
        <>
          <Box size={[w, 0.9, d]} at={[0, 0.45, 0]} color="#b9c0cc" rough={0.35} />
          <Box size={[w + 0.05, 0.08, d + 0.08]} at={[0, 0.92, 0]} color="#d9dee6" rough={0.3} />
        </>
      );
      break;
    case 'easel':
      body = (
        <group rotation-y={Math.PI / 2}>
          <group rotation-x={-0.12} position={[0, 0, 0]}>
            <Box size={[0.62, 0.9, 0.03]} at={[0, 1.05, 0]} color="#fffdf7" />
            <Box size={[0.5, 0.22, 0.035]} at={[0, 1.3, 0]} color={COLORS.red} />
            <Box size={[0.5, 0.08, 0.035]} at={[0, 1.08, 0]} color={COLORS.blue} />
            <Box size={[0.5, 0.08, 0.035]} at={[0, 0.94, 0]} color={COLORS.blue} />
          </group>
          {[-0.25, 0.25].map((x) => (
            <Box key={x} size={[0.03, 1.5, 0.03]} at={[x, 0.75, -0.08]} color={WOOD_DARK} />
          ))}
        </group>
      );
      break;
    case 'planter':
      body = (
        <>
          <mesh position={[0, 0.22, 0]} castShadow>
            <cylinderGeometry args={[0.26, 0.2, 0.44, 14]} />
            <meshStandardMaterial color="#b8643f" roughness={0.9} />
          </mesh>
          {[
            [0, 0.75, 0, 0.32],
            [0.12, 1.0, 0.05, 0.22],
            [-0.1, 0.95, -0.08, 0.2],
          ].map(([x, y, z, r], k) => (
            <mesh key={k} position={[x, y, z]} castShadow>
              <icosahedronGeometry args={[r, 0]} />
              <meshStandardMaterial color={k ? '#4f8f55' : '#3f7d4e'} flatShading roughness={0.9} />
            </mesh>
          ))}
        </>
      );
      break;
    case 'cart':
      body = (
        <>
          {[0.15, 0.5, 0.85].map((y) => (
            <Box key={y} size={[w, 0.03, d]} at={[0, y, 0]} color={METAL} rough={0.5} />
          ))}
          <Legs w={w - 0.04} d={d - 0.04} h={0.86} />
          <Box size={[0.35, 0.25, 0.3]} at={[-0.15, 0.64, 0]} color={COLORS.kraft} />
          <Box size={[0.25, 0.2, 0.25]} at={[0.2, 0.98, 0]} color={COLORS.kraft} />
        </>
      );
      break;
    case 'podium':
      body = (
        <>
          <Box size={[w, 1.0, d]} at={[0, 0.5, 0]} color={WOOD_DARK} />
          <group position={[0, 1.05, 0]} rotation-z={0.25}>
            <Box size={[w + 0.05, 0.04, d + 0.05]} at={[0, 0, 0]} color={WOOD} />
          </group>
        </>
      );
      break;
    case 'armchair':
      body = (
        <>
          <Box size={[w, 0.42, d]} at={[0, 0.21, 0]} color="#c96f4a" />
          <Box size={[0.18, 0.45, d]} at={[-w / 2 + 0.09, 0.62, 0]} color="#c96f4a" />
          {[-1, 1].map((s) => (
            <Box key={s} size={[w, 0.2, 0.14]} at={[0, 0.52, (s * (d - 0.14)) / 2]} color="#b25f3d" />
          ))}
        </>
      );
      break;
    case 'beanbag':
      body = (
        <mesh position={[0, 0.22, 0]} scale={[1, 0.55, 1]} castShadow>
          <sphereGeometry args={[w / 2, 14, 10]} />
          <meshStandardMaterial color={['#d64534', '#2f5aa8', '#e6c84a', '#3f7d4e'][i % 4]} roughness={0.95} />
        </mesh>
      );
      break;
    case 'computer-desk':
      body = (
        <>
          <Box size={[w, 0.04, d]} at={[0, DESK_HEIGHT, 0]} color="#e9e4da" />
          <Box size={[0.03, 0.6, d - 0.1]} at={[-w / 2 + 0.03, 0.42, 0]} color="#b9b2a5" />
          <Legs w={w - 0.08} d={d - 0.08} h={DESK_HEIGHT - 0.02} />
          {(d > 1.7 ? [-d / 4, d / 4] : [0]).map((z) => (
            <group key={z} position={[-w / 2 + 0.18, DESK_HEIGHT + 0.02, z]}>
              <Box size={[0.08, 0.02, 0.2]} at={[0, 0.01, 0]} color="#3a4563" />
              <Box size={[0.03, 0.06, 0.03]} at={[0, 0.06, 0]} color="#3a4563" />
              <Box size={[0.03, 0.3, 0.52]} at={[0, 0.25, 0]} color="#1f2a44" rough={0.4} />
              <mesh position={[0.017, 0.25, 0]}>
                <boxGeometry args={[0.005, 0.26, 0.48]} />
                <meshStandardMaterial color={['#4f7fc9', '#3f7d4e', '#e8913a', '#7a4fa0'][(i + Math.round(z * 4)) & 3]} emissive="#2f5aa8" emissiveIntensity={0.25} />
              </mesh>
              <Box size={[0.16, 0.015, 0.42]} at={[0.3, -0.01, 0]} color="#d9dee6" />
            </group>
          ))}
        </>
      );
      break;
    case 'lab-bench':
      body = (
        <>
          <Box size={[w - 0.05, 0.85, d - 0.05]} at={[0, 0.43, 0]} color="#8fa3b8" />
          <Box size={[w, 0.05, d]} at={[0, 0.88, 0]} color="#3a4563" rough={0.5} />
          {f.name?.includes('robot arm') ? (
            <group position={[0, 0.9, 0]}>
              <mesh position={[0, 0.05, 0]}>
                <cylinderGeometry args={[0.12, 0.14, 0.1, 14]} />
                <meshStandardMaterial color="#e8913a" />
              </mesh>
              <group position={[0, 0.1, 0]} rotation-z={0.5}>
                <Box size={[0.08, 0.45, 0.08]} at={[0, 0.22, 0]} color="#e8913a" />
                <group position={[0, 0.45, 0]} rotation-z={-1.4}>
                  <Box size={[0.07, 0.4, 0.07]} at={[0, 0.2, 0]} color="#f2f2f2" />
                </group>
              </group>
            </group>
          ) : (
            <>
              <Box size={[0.3, 0.2, 0.35]} at={[-w / 2 + 0.25, 1.0, -d / 4]} color="#1f2a44" />
              <Box size={[0.22, 0.12, 0.3]} at={[0, 0.97, d / 5]} color={f.name?.includes('solder') ? '#e6c84a' : '#d64534'} />
              <Box size={[0.25, 0.08, 0.2]} at={[w / 5, 0.95, -d / 4]} color={COLORS.kraft} />
            </>
          )}
        </>
      );
      break;
    case 'counter':
      body = (
        <>
          <Box size={[w, 1.0, d]} at={[0, 0.5, 0]} color={f.name === 'cake case' ? '#f3ecdf' : WOOD_DARK} />
          <Box size={[w + 0.06, 0.05, d + 0.06]} at={[0, 1.02, 0]} color="#e9e4da" />
          {f.name === 'café counter' && (
            <>
              <Box size={[0.4, 0.45, 0.45]} at={[0, 1.27, d / 4]} color="#3a4563" rough={0.3} />
              {[-0.3, -0.15, 0, 0.15].map((z) => (
                <mesh key={z} position={[0.15, 1.1, -d / 4 + z]}>
                  <cylinderGeometry args={[0.04, 0.035, 0.1, 10]} />
                  <meshStandardMaterial color="#fffdf7" />
                </mesh>
              ))}
            </>
          )}
          {f.name === 'cake case' && (
            <mesh position={[0, 1.2, 0]}>
              <boxGeometry args={[w - 0.05, 0.3, d - 0.05]} />
              <meshStandardMaterial color="#d6eaf2" transparent opacity={0.45} roughness={0.1} />
            </mesh>
          )}
        </>
      );
      break;
    case 'shelf':
      body = (
        <>
          <Box size={[w, 1.9, d]} at={[0, 0.95, 0]} color={WOOD_DARK} />
          {[0.35, 0.8, 1.25, 1.7].map((y, k) => (
            <Box key={y} size={[0.06, 0.32, d - 0.1]} at={[w / 2, y, 0]} color={['#d64534', '#2f5aa8', '#3f7d4e', '#e6c84a', '#7a4fa0'][(i + k) % 5]} />
          ))}
        </>
      );
      break;
    case 'locker':
      body = (
        <>
          <Box size={[w, 1.85, d]} at={[0, 0.925, 0]} color="#7d93b0" rough={0.5} />
          {Array.from({ length: Math.max(1, Math.floor(d / 0.4)) - 1 }, (_, k) => (
            <Box key={k} size={[0.01, 1.8, 0.015]} at={[w / 2, 0.92, -d / 2 + (k + 1) * (d / Math.floor(d / 0.4))]} color="#3a4563" />
          ))}
        </>
      );
      break;
    case 'vending':
      body = (
        <>
          <Box size={[w, 1.8, d]} at={[0, 0.9, 0]} color={i % 2 ? '#d64534' : '#2f5aa8'} rough={0.4} />
          <mesh position={[w / 2 + 0.005, 1.1, -0.08]}>
            <boxGeometry args={[0.01, 1.1, d * 0.55]} />
            <meshStandardMaterial color="#d6eaf2" emissive="#ffffff" emissiveIntensity={0.25} />
          </mesh>
        </>
      );
      break;
    case 'printer3d':
      body = (
        <>
          <Box size={[w, 0.05, d]} at={[0, 0.7, 0]} color="#3a4563" />
          <Box size={[w, 0.7, d]} at={[0, 0.35, 0]} color="#e9e4da" />
          {[-1, 1].map((s) => (
            <Box key={s} size={[0.04, 0.55, 0.04]} at={[0, 1.0, (s * (d - 0.06)) / 2]} color="#3a4563" />
          ))}
          <Box size={[0.04, 0.04, d]} at={[0, 1.25, 0]} color="#3a4563" />
          <Box size={[0.14, 0.12, 0.14]} at={[0, 0.79, 0]} color="#e8913a" />
        </>
      );
      break;
    case 'pingpong':
      body = (
        <>
          <Box size={[w, 0.04, d]} at={[0, 0.76, 0]} color="#2f6f4f" rough={0.5} />
          <Box size={[0.02, 0.15, d + 0.1]} at={[0, 0.85, 0]} color="#fffdf7" />
          <Box size={[w, 0.005, 0.02]} at={[0, 0.785, 0]} color="#fffdf7" />
          <Legs w={w - 0.3} d={d - 0.3} h={0.74} color="#3a4563" r={0.03} />
        </>
      );
      break;
    case 'tv':
      body = (
        <>
          <Legs w={w - 0.1} d={d - 0.2} h={0.9} color="#3a4563" />
          <Box size={[0.05, 0.7, d]} at={[0, 1.25, 0]} color="#1f2a44" rough={0.3} />
          <mesh position={[0.03, 1.25, 0]}>
            <boxGeometry args={[0.005, 0.62, d - 0.1]} />
            <meshStandardMaterial color="#2f5aa8" emissive="#4f7fc9" emissiveIntensity={0.5} />
          </mesh>
        </>
      );
      break;
    case 'whiteboard':
      body = (
        <group position={[f.mounted ? -w / 2 + 0.02 : 0, 0, 0]}>
          {!f.mounted && <Legs w={0.4} d={d - 0.1} h={0.85} color={METAL} />}
          <Box size={[0.04, 1.1, d]} at={[0, 1.45, 0]} color="#b9c0cc" />
          <Box size={[0.045, 1.0, d - 0.1]} at={[0.005, 1.45, 0]} color="#fbfbf7" rough={0.2} />
          {[0, 1, 2].map((k) => (
            <Box key={k} size={[0.05, 0.03, d * (0.3 + ((i + k) % 3) * 0.15)]} at={[0.01, 1.7 - k * 0.18, -d * 0.12]} color={k === 1 ? COLORS.red : COLORS.blue} />
          ))}
        </group>
      );
      break;
    case 'screen':
      body = (
        <group position={[-w / 2 + 0.02, 0, 0]}>
          <Box size={[0.04, d * 0.56, d]} at={[0, 1.0 + d * 0.28, 0]} color="#1f2a44" />
          <mesh position={[0.025, 1.0 + d * 0.28, 0]}>
            <boxGeometry args={[0.005, d * 0.5, d * 0.94]} />
            <meshStandardMaterial color="#fffdf7" emissive="#fffdf7" emissiveIntensity={0.35} />
          </mesh>
          <Box size={[0.008, d * 0.08, d * 0.6]} at={[0.03, 1.0 + d * 0.44, 0]} color={COLORS.red} />
          <Box size={[0.008, d * 0.2, d * 0.35]} at={[0.03, 1.0 + d * 0.22, -d * 0.2]} color={COLORS.blue} />
          <Box size={[0.008, d * 0.2, d * 0.25]} at={[0.03, 1.0 + d * 0.22, d * 0.22]} color="#3f7d4e" />
        </group>
      );
      break;
    case 'noticeboard':
      body = (
        <group position={[-w / 2 + 0.02, 0, 0]}>
          <Box size={[0.03, 0.9, d]} at={[0, 1.45, 0]} color="#b8864f" />
          {Array.from({ length: Math.max(2, Math.round(d * 3)) }, (_, k) => (
            <Box
              key={k}
              size={[0.035, 0.22, 0.18]}
              at={[0.005, 1.25 + ((k * 7) % 3) * 0.22, -d / 2 + 0.15 + (k * (d - 0.3)) / Math.max(1, Math.round(d * 3) - 1)]}
              color={['#fffdf7', '#e6c84a', '#f2a7c3', '#d6eaf2'][(i + k) % 4]}
            />
          ))}
        </group>
      );
      break;
    case 'crate':
      body = (
        <>
          <Box size={[w, 0.6, d]} at={[0, 0.3, 0]} color={COLORS.kraft} />
          <Box size={[w * 0.8, 0.5, d * 0.8]} at={[0.05, 0.85, -0.03]} color="#b88d5c" />
        </>
      );
      break;
    case 'cone':
      body = (
        <>
          <mesh position={[0, 0.23, 0]} castShadow>
            <coneGeometry args={[0.13, 0.45, 14]} />
            <meshStandardMaterial color="#e8913a" />
          </mesh>
          <Box size={[0.3, 0.03, 0.3]} at={[0, 0.015, 0]} color="#e8913a" />
        </>
      );
      break;
    case 'wet-floor':
      body = (
        <>
          {[-1, 1].map((s) => (
            <group key={s} position={[s * 0.08, 0, 0]} rotation-z={-s * 0.22}>
              <Box size={[0.02, 0.62, 0.3]} at={[0, 0.31, 0]} color="#e6c84a" />
            </group>
          ))}
        </>
      );
      break;
    case 'backpack':
      body = (
        <mesh position={[0, 0.2, 0]} castShadow>
          <boxGeometry args={[w, 0.4, d]} />
          <meshStandardMaterial color={['#2f5aa8', '#d64534', '#3f7d4e', '#1f2a44'][i % 4]} roughness={0.9} />
        </mesh>
      );
      break;
    case 'prototype':
      body = (
        <group position={[0, f.mounted ? DESK_HEIGHT + 0.02 : 0, 0]}>
          <Box size={[w, 0.05, d]} at={[0, 0.09, 0]} color="#c98f58" />
          {[-1, 1].map((s) => (
            <mesh key={s} position={[0.08, 0.07, (s * d) / 2]} rotation-x={Math.PI / 2}>
              <cylinderGeometry args={[0.07, 0.07, 0.04, 14]} />
              <meshStandardMaterial color="#1f2a44" />
            </mesh>
          ))}
          <Box size={[0.22, 0.16, 0.24]} at={[-0.06, 0.2, 0]} color={COLORS.kraft} />
          <Box size={[0.04, 0.03, 0.18]} at={[-0.06, 0.2, 0]} color="#44d36b" />
        </group>
      );
      break;
    case 'rig':
      body = (
        <>
          {[
            [-1, -1],
            [1, -1],
            [1, 1],
            [-1, 1],
          ].map(([sx, sz], k) => (
            <Box key={k} size={[0.18, 2.2, 0.18]} at={[(sx * (w - 0.2)) / 2, 1.1, (sz * (d - 0.2)) / 2]} color="#e6c84a" rough={0.5} />
          ))}
          {[-1, 1].map((sz) => (
            <Box key={sz} size={[w, 0.22, 0.2]} at={[0, 2.2, (sz * (d - 0.2)) / 2]} color="#e6c84a" rough={0.5} />
          ))}
          <Box size={[w * 0.9, 0.35, 0.3]} at={[0, 0.7, 0]} color="#a7adb8" />
          <Box size={[0.25, 0.9, 0.25]} at={[0, 1.4, 0]} color="#d64534" />
        </>
      );
      break;
    case 'mat':
      body = (
        <>
          <mesh rotation-x={-Math.PI / 2} position={[0, 0.006, 0]}>
            <planeGeometry args={[w, d]} />
            <meshStandardMaterial color="#5b6475" roughness={0.95} />
          </mesh>
          {[
            [0, d / 2 - 0.04, w, 0.08],
            [0, -d / 2 + 0.04, w, 0.08],
            [w / 2 - 0.04, 0, 0.08, d],
            [-w / 2 + 0.04, 0, 0.08, d],
          ].map(([x, z, sx, sz], k) => (
            <mesh key={k} rotation-x={-Math.PI / 2} position={[x, 0.008, z]}>
              <planeGeometry args={[sx, sz]} />
              <meshStandardMaterial color="#e6c84a" />
            </mesh>
          ))}
        </>
      );
      break;
  }
  return (
    <group position={[f.center.x, 0, -f.center.y]} rotation-y={turn}>
      {body}
    </group>
  );
}

// ---------------------------------------------------------------- people

const HIP = 0.86;
const LEG = 0.84;

/** One person, re-posed every frame from the simulator and animated by what they're doing. Faces local +x. */
function Person({ id, world }: { id: number; world: WorldView }) {
  const root = useRef<THREE.Group>(null);
  const legL = useRef<THREE.Group>(null);
  const legR = useRef<THREE.Group>(null);
  const armL = useRef<THREE.Group>(null);
  const armR = useRef<THREE.Group>(null);
  const head = useRef<THREE.Group>(null);
  const first = world.people()[id];
  const skin = SKIN[(id * 7) % SKIN.length];
  const pants = PANTS[(id * 3) % PANTS.length];
  const sitting = first.sitting;
  const hip = sitting ? 0.47 : HIP;
  const rest = sitting ? 0.9 : 0;

  useFrame(({ clock }) => {
    const p: PersonPose | undefined = world.people()[id];
    const g = root.current;
    if (!p || !g) return;
    const robot = useRobot.getState().snapshot;
    // off this floor or far behind the fog: hide, and skip the work
    const near = !!robot && p.floor === robot.floor && Math.hypot(p.x - robot.pose.x, p.y - robot.pose.y) < 35;
    g.visible = near;
    if (!near) return;
    const t = clock.elapsedTime + id * 1.37;
    let aL = rest;
    let aR = rest;
    let tilt = 0;
    let turn = 0;
    let sway = 0;
    let shuffle = 0;
    let legSwing = 0;
    if (p.moving && !sitting) {
      legSwing = Math.sin(p.phase) * 0.5;
      aL = -legSwing * 0.7;
      aR = p.activity === 'phone' ? 2.7 : legSwing * 0.7;
    } else {
      switch (p.activity) {
        case 'type':
          aL = 1.0 + Math.sin(t * 14) * 0.05;
          aR = 1.0 + Math.sin(t * 13 + 1) * 0.05;
          tilt = -0.25;
          break;
        case 'read':
          aL = aR = 0.7;
          tilt = -0.4;
          turn = Math.sin(t * 0.3) * 0.1;
          break;
        case 'build':
          aL = 1.1 + Math.sin(t * 4) * 0.1;
          aR = 1.2 + Math.sin(t * 5 + 1) * 0.15;
          tilt = -0.45;
          break;
        case 'phone':
          aR = 2.7;
          turn = Math.sin(t * 0.7) * 0.3;
          break;
        case 'present':
          aR = 1.4 + Math.sin(t * 1.3) * 0.25;
          turn = Math.sin(t * 0.5) * 0.5;
          sway = Math.sin(t * 0.5) * 0.35;
          break;
        case 'write':
          aR = 1.9 + Math.sin(t * 7) * 0.12;
          tilt = 0.1;
          break;
        case 'play':
          aR = 0.9 + Math.sin(t * 7) * 0.7;
          shuffle = Math.sin(t * 3.5) * 0.18;
          break;
        default:
          // chatting: hands now and then, a look round, a little sway
          aR = rest + 0.3 + Math.max(0, Math.sin(t * 2.3)) * 0.6;
          aL = rest + 0.1 + Math.max(0, Math.sin(t * 1.7 + 2)) * 0.3;
          turn = Math.sin(t * 0.6) * 0.4;
          sway = Math.sin(t * 0.4) * 0.12;
      }
    }
    const heading = p.heading + sway;
    g.rotation.y = heading;
    // a sidestep (ping-pong) moves along local z: (sin θ, cos θ) in the scene
    g.position.set(p.x + Math.sin(heading) * shuffle, p.moving ? Math.abs(Math.cos(p.phase)) * 0.03 : 0, -p.y + Math.cos(heading) * shuffle);
    if (!sitting) {
      legL.current!.rotation.z = legSwing;
      legR.current!.rotation.z = -legSwing;
    }
    armL.current!.rotation.z = aL;
    armR.current!.rotation.z = aR;
    head.current!.rotation.set(0, turn, tilt);
  });

  const leg = (side: number, ref: React.RefObject<THREE.Group | null>) =>
    sitting ? (
      // thigh forward along the seat, shin down to the floor
      <group ref={ref}>
        <mesh position={[0.2, hip, side * 0.1]} rotation-z={Math.PI / 2}>
          <capsuleGeometry args={[0.07, 0.3, 4, 8]} />
          <meshStandardMaterial color={pants} />
        </mesh>
        <mesh position={[0.4, hip / 2, side * 0.1]}>
          <capsuleGeometry args={[0.06, hip - 0.1, 4, 8]} />
          <meshStandardMaterial color={pants} />
        </mesh>
      </group>
    ) : (
      <group ref={ref} position={[0, hip, side * 0.1]}>
        <mesh position={[0, -LEG / 2, 0]}>
          <capsuleGeometry args={[0.07, LEG - 0.14, 4, 8]} />
          <meshStandardMaterial color={pants} />
        </mesh>
      </group>
    );
  // +z is the person's right (x forward, y up)
  const arm = (side: number, ref: React.RefObject<THREE.Group | null>) => (
    <group ref={ref} position={[0, hip + 0.5, side * 0.24]} rotation-z={rest}>
      <mesh position={[0, -0.27, 0]}>
        <capsuleGeometry args={[0.05, 0.42, 4, 8]} />
        <meshStandardMaterial color={first.shirt} />
      </mesh>
      <mesh position={[0, -0.54, 0]}>
        <sphereGeometry args={[0.05, 8, 8]} />
        <meshStandardMaterial color={skin} />
      </mesh>
    </group>
  );

  return (
    <group ref={root}>
      {leg(1, legR)}
      {leg(-1, legL)}
      {/* torso */}
      <mesh position={[0, hip + 0.29, 0]} castShadow>
        <capsuleGeometry args={[0.17, 0.32, 4, 10]} />
        <meshStandardMaterial color={first.shirt} roughness={0.85} />
      </mesh>
      {arm(1, armR)}
      {arm(-1, armL)}
      {/* head and hair, on a neck that nods and turns */}
      <group ref={head} position={[0, hip + 0.62, 0]}>
        <mesh position={[0, 0.1, 0]} castShadow>
          <sphereGeometry args={[0.11, 14, 12]} />
          <meshStandardMaterial color={skin} roughness={0.8} />
        </mesh>
        <mesh position={[-0.02, 0.15, 0]}>
          <sphereGeometry args={[0.112, 14, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
          <meshStandardMaterial color={['#2a1f17', '#5b3a22', '#1f2a44', '#8a5a2b', '#c9a15a'][id % 5]} roughness={0.95} />
        </mesh>
      </group>
    </group>
  );
}

/** The simulator's furniture and people, for the robot's camera. */
export const PovWorld = memo(function PovWorld({ floor }: { floor: number }) {
  const world = useWorld();
  if (!world) return null;
  const pieces = world.furniture.map((f, i) => ({ f, i })).filter(({ f }) => f.floor === floor);
  return (
    <>
      {pieces.map(({ f, i }) => (
        <Piece key={i} f={f} i={i} />
      ))}
      {world.people().map((p) => (
        <Person key={p.id} id={p.id} world={world} />
      ))}
    </>
  );
});
