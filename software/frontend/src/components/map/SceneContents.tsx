import { Grid, useTexture } from '@react-three/drei';
import type { ThreeEvent } from '@react-three/fiber';
import { memo, Suspense, useLayoutEffect } from 'react';
import * as THREE from 'three';
import { useRobot } from '../../robot/store';
import type { FloorPlan, Obstacle } from '../../robot/types';
import { worldSize } from '../../lib/grid';
import { GridWalls } from './GridWalls';
import { LidarBuiltMap, LiveScan } from './LidarLayers';
import { ElevatorMarker, GoalMarker, ObstacleLayer } from './Markers';
import { PathLine } from './PathLine';
import { FloorDecor } from './FloorDecor';
import { PovWalls, PovWorld } from './PovWorld';
import { RobotMarker } from './RobotMarker';
import { COLORS, fromScene } from './coords';

/** Big maps (the real building) get different lighting and grid spacing than the toy one. */
export function isLargeMap(plan: FloorPlan): boolean {
  const { w, h } = worldSize(plan.grid);
  return Math.max(w, h) > 40;
}

/** The architect's drawing printed on the floor, lined up cell-for-cell with the grid. */
const PlanFloor = memo(function PlanFloor({ plan, url, tint }: { plan: FloorPlan; url: string; tint?: string }) {
  const tex = useTexture(url);
  useLayoutEffect(() => {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    tex.needsUpdate = true;
  }, [tex]);
  const { w, h } = worldSize(plan.grid);
  return (
    <mesh rotation-x={-Math.PI / 2} position={[plan.grid.origin.x + w / 2, 0.002, -(plan.grid.origin.y + h / 2)]} receiveShadow>
      <planeGeometry args={[w, h]} />
      <meshBasicMaterial map={tex} color={tint ?? '#ffffff'} toneMapped={false} />
    </mesh>
  );
});

/**
 * The robot's route and goal. These change every tick while it drives, so they get their own
 * component: the rest of the scene (walls, furniture, people) doesn't re-render as it moves.
 */
function RouteLayer() {
  const path = useRobot((s) => s.snapshot?.path);
  const goal = useRobot((s) => s.snapshot?.goal);
  const status = useRobot((s) => s.snapshot?.status);
  const trip = useRobot((s) => s.snapshot?.trip);
  return (
    <>
      {path && path.length > 1 && <PathLine path={path} color={COLORS.route} />}
      {goal && status !== 'arrived' && status !== 'cancelled' && (
        // on another floor the marker sits at the elevator door until the robot gets there
        <GoalMarker position={trip && trip.stage !== 'to_destination' ? trip.door : goal.position} color={COLORS.goal} />
      )}
    </>
  );
}

const NO_OBSTACLES: Obstacle[] = [];

/**
 * Everything in the world. Shared by the main map and the robot's POV camera;
 * `interactive` adds click handling and UI overlays that make no sense in the POV.
 * The POV camera always shows the real walls (it's a camera, it sees the building)
 * and never the lidar overlays; with `pov` it also sees what the maps leave out:
 * full-height walls, desks, and the simulator's furniture and people (PovWorld).
 */
export function SceneContents({ plan, interactive = true, pov = false }: { plan: FloorPlan; interactive?: boolean; pov?: boolean }) {
  // only what changes rarely: the route and goal re-render on their own (RouteLayer)
  const obstacles = useRobot((s) => s.snapshot?.obstacles ?? NO_OBSTACLES);
  const previewPath = useRobot((s) => s.previewPath);
  const pendingGoal = useRobot((s) => s.pendingGoal);
  const mapClick = useRobot((s) => s.mapClick);
  const client = useRobot((s) => s.client);
  const layers = useRobot((s) => s.layers);
  const elevators = client?.getBuilding().elevators.filter((e) => e.doors[plan.floor]) ?? [];
  const { w, h } = worldSize(plan.grid);
  const cx = plan.grid.origin.x + w / 2;
  const cy = plan.grid.origin.y + h / 2;
  const large = isLargeMap(plan);

  const showPlan = !!plan.planImage && (layers.plan || !interactive);
  // the robot's camera sees real walls; the map view shows walls as the lidar finds them
  // (maps without a drawing fall back to the known walls so there's something to see)
  const showWalls = !interactive || !plan.planImage;
  const showLidar = interactive && layers.lidar;
  // a pencil grid every meter (5 m sections) on big maps; one per cell on the toy map
  const cell = plan.grid.resolution >= 0.25 ? plan.grid.resolution : 1;

  const onFloorClick = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 4) return; // it was an orbit drag, not a click
    e.stopPropagation();
    mapClick(fromScene(e.point.x, e.point.z));
  };

  return (
    <>
      <ambientLight intensity={1.1} />
      <directionalLight
        position={[cx - 5, 14, -cy + 9]}
        intensity={1.5}
        castShadow={!large}
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0005}
      >
        <orthographicCamera attach="shadow-camera" args={[-14, 14, 14, -14, 0.1, 50]} />
      </directionalLight>
      <hemisphereLight args={['#fff8ea', '#c9b892', 0.5]} />

      {/* floor (also the click target) */}
      <mesh
        rotation-x={-Math.PI / 2}
        position={[cx, 0, -cy]}
        receiveShadow
        onClick={interactive ? onFloorClick : undefined}
        onDoubleClick={interactive ? () => void useRobot.getState().sendPending() : undefined}
        onPointerMove={interactive ? (e) => useRobot.getState().setPointer(fromScene(e.point.x, e.point.z)) : undefined}
        onPointerOver={interactive ? () => (document.body.style.cursor = 'crosshair') : undefined}
        onPointerOut={interactive ? () => (document.body.style.cursor = '') : undefined}
      >
        <planeGeometry args={[w, h]} />
        <meshStandardMaterial color={COLORS.floor} roughness={0.95} />
      </mesh>
      {showPlan && (
        <Suspense fallback={null}>
          {/* on camera the drawing reads as flooring: same lines, a warm terrazzo tone */}
          <PlanFloor plan={plan} url={plan.planImage!} tint={pov ? '#d9ccb4' : undefined} />
        </Suspense>
      )}
      {/* the rooms' furniture layout on the drawing (the camera sees the real thing instead) */}
      {showPlan && !pov && <FloorDecor floor={plan.floor} />}
      {!showPlan && (
        <Grid
          args={[w, h]}
          position={[cx, 0.003, -cy]}
          cellSize={cell}
          cellThickness={0.7}
          cellColor={COLORS.floorGrid}
          sectionSize={large ? 5 : cell * 4}
          sectionThickness={1.1}
          sectionColor={COLORS.floorSection}
          fadeDistance={large ? 120 : 60}
        />
      )}

      {showWalls && (pov ? <PovWalls plan={plan} /> : <GridWalls grid={plan.grid} />)}
      {pov && <PovWorld floor={plan.floor} />}
      {showLidar && <LidarBuiltMap grid={plan.grid} />}
      {showLidar && <LiveScan />}
      {elevators.map((e) => (
        <ElevatorMarker key={e.id} position={e.doors[plan.floor]} />
      ))}
      <ObstacleLayer obstacles={obstacles.filter((o) => o.floor === plan.floor)} />
      <RobotMarker />
      <RouteLayer />

      {interactive && (
        <>
          {previewPath && <PathLine path={previewPath} color={COLORS.preview} dashed />}
          {pendingGoal && (pendingGoal.floor ?? plan.floor) === plan.floor && <GoalMarker position={pendingGoal.position} color={COLORS.preview} />}
        </>
      )}
    </>
  );
}
