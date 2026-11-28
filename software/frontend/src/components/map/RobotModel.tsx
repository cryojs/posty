import { Edges } from '@react-three/drei';
import { COLORS } from './coords';

function Ink() {
  return <Edges color={COLORS.ink} threshold={20} lineWidth={1.4} />;
}

/**
 * Stand-in Posty Bot: a cream box on a dark base with an airmail-red band,
 * a kraft parcel on top and a mailbox flag that goes up while it's delivering.
 * Faces +x. Swap for a GLTF of the real robot once it exists.
 */
export function RobotModel({
  status = 'idle',
  parcel = true,
  colors,
}: {
  status?: string;
  parcel?: boolean;
  /** Repaint it (e.g. the paper city's fleet). Defaults to the real robot's cream, red and ink. */
  colors?: { body?: string; band?: string; base?: string };
}) {
  const body = colors?.body ?? COLORS.robot;
  const band = colors?.band ?? COLORS.red;
  const base = colors?.base ?? COLORS.ink;
  const flagUp = status === 'navigating' || status === 'blocked';
  return (
    <group>
      {/* base */}
      <mesh position={[0, 0.09, 0]} castShadow>
        <cylinderGeometry args={[0.24, 0.26, 0.12, 28]} />
        <meshStandardMaterial color={base} roughness={0.7} />
      </mesh>
      {/* body */}
      <mesh position={[0, 0.32, 0]} castShadow>
        <boxGeometry args={[0.36, 0.34, 0.36]} />
        <meshStandardMaterial color={body} roughness={0.8} />
        <Ink />
      </mesh>
      {/* airmail band */}
      <mesh position={[0, 0.3, 0]}>
        <boxGeometry args={[0.365, 0.06, 0.365]} />
        <meshStandardMaterial color={band} roughness={0.7} />
      </mesh>
      {/* face window, front (+x) */}
      <mesh position={[0.181, 0.4, 0]}>
        <boxGeometry args={[0.01, 0.08, 0.16]} />
        <meshStandardMaterial color={COLORS.ink} roughness={0.3} />
      </mesh>
      {/* parcel */}
      {parcel && (
        <group position={[-0.01, 0.58, 0]} rotation-y={0.12}>
          <mesh castShadow>
            <boxGeometry args={[0.26, 0.17, 0.24]} />
            <meshStandardMaterial color={COLORS.kraft} roughness={0.9} />
            <Ink />
          </mesh>
          <mesh>
            <boxGeometry args={[0.04, 0.175, 0.245]} />
            <meshStandardMaterial color={COLORS.wall} roughness={0.9} />
          </mesh>
        </group>
      )}
      {/* mailbox flag */}
      <group position={[-0.17, 0.42, 0.19]} rotation-z={flagUp ? 0 : -Math.PI / 2.2}>
        <mesh position={[0, 0.14, 0]}>
          <cylinderGeometry args={[0.008, 0.008, 0.28, 6]} />
          <meshStandardMaterial color={COLORS.ink} />
        </mesh>
        <mesh position={[0.055, 0.25, 0]}>
          <boxGeometry args={[0.11, 0.07, 0.01]} />
          <meshStandardMaterial color={COLORS.red} />
        </mesh>
      </group>
    </group>
  );
}
