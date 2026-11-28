import { Grid } from '@react-three/drei';
import type { ThreeEvent } from '@react-three/fiber';
import { useRobot } from '../../robot/store';
import type { FloorPlan } from '../../robot/types';
import { worldSize } from '../../lib/grid';
import { GridWalls } from './GridWalls';
import { ElevatorMarker, GoalMarker, ObstacleLayer } from './Markers';
import { PathLine } from './PathLine';
import { RobotMarker } from './RobotMarker';
import { COLORS, fromScene } from './coords';

/**
 * Everything in the world. Shared by the main map and the robot's POV camera;
 * `interactive` adds click handling and UI overlays that make no sense in the POV.
 */
export function SceneContents({ plan, interactive = true }: { plan: FloorPlan; interactive?: boolean }) {
  const snapshot = useRobot((s) => s.snapshot);
  const previewPath = useRobot((s) => s.previewPath);
  const pendingGoal = useRobot((s) => s.pendingGoal);
  const mapClick = useRobot((s) => s.mapClick);
  const client = useRobot((s) => s.client);
  const elevators = client?.getBuilding().elevators.filter((e) => e.doors[plan.floor]) ?? [];
  const { w, h } = worldSize(plan.grid);
  const cx = plan.grid.origin.x + w / 2;
  const cy = plan.grid.origin.y + h / 2;

  const onFloorClick = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 4) return; // it was an orbit drag, not a click
    e.stopPropagation();
    mapClick(fromScene(e.point.x, e.point.z));
  };

  return (
    <>
      <ambientLight intensity={1.1} />
      <directionalLight position={[cx - 5, 14, -cy + 9]} intensity={1.5} castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0005}>
        <orthographicCamera attach="shadow-camera" args={[-14, 14, 14, -14, 0.1, 50]} />
      </directionalLight>
      <hemisphereLight args={['#fff8ea', '#c9b892', 0.5]} />

      {/* floor */}
      <mesh
        rotation-x={-Math.PI / 2}
        position={[cx, 0, -cy]}
        receiveShadow
        onClick={interactive ? onFloorClick : undefined}
        onPointerOver={interactive ? () => (document.body.style.cursor = 'crosshair') : undefined}
        onPointerOut={interactive ? () => (document.body.style.cursor = '') : undefined}
      >
        <planeGeometry args={[w, h]} />
        <meshStandardMaterial color={COLORS.floor} roughness={0.95} />
      </mesh>
      <Grid
        args={[w, h]}
        position={[cx, 0.003, -cy]}
        cellSize={plan.grid.resolution}
        cellThickness={0.7}
        cellColor={COLORS.floorGrid}
        sectionSize={plan.grid.resolution * 4}
        sectionThickness={1.1}
        sectionColor={COLORS.floorSection}
        fadeDistance={60}
      />

      <GridWalls grid={plan.grid} />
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
