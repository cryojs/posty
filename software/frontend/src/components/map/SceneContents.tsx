import { Grid, useTexture } from '@react-three/drei';
import type { ThreeEvent } from '@react-three/fiber';
import { Suspense, useLayoutEffect } from 'react';
import * as THREE from 'three';
import { useRobot } from '../../robot/store';
import type { FloorPlan } from '../../robot/types';
import { worldSize } from '../../lib/grid';
import { GridWalls } from './GridWalls';
import { LidarBuiltMap, LiveScan } from './LidarLayers';
import { ElevatorMarker, GoalMarker, ObstacleLayer } from './Markers';
import { PathLine } from './PathLine';
import { RobotMarker } from './RobotMarker';
import { COLORS, fromScene } from './coords';

/** Big maps (the real building) get different lighting and grid spacing than the toy one. */
export function isLargeMap(plan: FloorPlan): boolean {
  const { w, h } = worldSize(plan.grid);
  return Math.max(w, h) > 40;
}

/** The architect's drawing printed on the floor, lined up cell-for-cell with the grid. */
function PlanFloor({ plan, url }: { plan: FloorPlan; url: string }) {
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
      <meshBasicMaterial map={tex} toneMapped={false} />
    </mesh>
  );
}

/**
 * Everything in the world. Shared by the main map and the robot's POV camera;
 * `interactive` adds click handling and UI overlays that make no sense in the POV.
 * The POV camera always shows the real walls (it's a camera, it sees the building)
 * and never the lidar overlays.
 */
export function SceneContents({ plan, interactive = true }: { plan: FloorPlan; interactive?: boolean }) {
  const snapshot = useRobot((s) => s.snapshot);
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
          <PlanFloor plan={plan} url={plan.planImage!} />
        </Suspense>
      )}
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

      {showWalls && <GridWalls grid={plan.grid} />}
      {showLidar && <LidarBuiltMap grid={plan.grid} />}
      {showLidar && <LiveScan />}
      {elevators.map((e) => (
        <ElevatorMarker key={e.id} position={e.doors[plan.floor]} />
      ))}
      <ObstacleLayer obstacles={(snapshot?.obstacles ?? []).filter((o) => o.floor === plan.floor)} />
      <RobotMarker />

      {snapshot && snapshot.path.length > 1 && <PathLine path={snapshot.path} color={COLORS.route} />}
      {snapshot?.goal && snapshot.status !== 'arrived' && snapshot.status !== 'cancelled' && (
        // on another floor the marker sits at the elevator door until the robot gets there
        <GoalMarker
          position={snapshot.trip && snapshot.trip.stage !== 'to_destination' ? snapshot.trip.door : snapshot.goal.position}
          color={COLORS.goal}
        />
      )}

      {interactive && (
        <>
          {previewPath && <PathLine path={previewPath} color={COLORS.preview} dashed />}
          {pendingGoal && (pendingGoal.floor ?? plan.floor) === plan.floor && <GoalMarker position={pendingGoal.position} color={COLORS.preview} />}
        </>
      )}
    </>
  );
}
