import * as THREE from 'three';

/**
 * Perspective camera moves for flying around the paper earth (radius 1, lon 0 facing +z,
 * north = +y; see components/globe/earth.ts). The globe itself never moves: the camera
 * orbits it, so it can fly anywhere.
 */

/** The field of view once the globe is flying (degrees). */
export const FLY_FOV = 35;

export interface GlobeView {
  dir: THREE.Vector3;
  distance: number;
  /** globe radii to move the globe down the screen (aims the camera above its center) */
  lift: number;
  fov: number;
  /** turn the view about the line of sight (radians) */
  roll: number;
}

const north = new THREE.Vector3();

export function placeGlobeCamera(camera: THREE.PerspectiveCamera, v: GlobeView) {
  camera.position.copy(v.dir).setLength(v.distance);
  // "up" on screen = north, projected onto the plane facing the camera
  north.set(0, 1, 0).addScaledVector(v.dir, -v.dir.y / v.dir.lengthSq());
  if (north.lengthSq() < 1e-8) north.set(0, 0, -1);
  north.normalize();
  camera.up.set(0, 1, 0);
  camera.lookAt(north.multiplyScalar(v.lift));
  if (v.roll) camera.rotateZ(v.roll);
  camera.fov = v.fov;
  camera.near = Math.max(1e-3, (v.distance - 1.1) * 0.3);
  camera.far = v.distance + 2;
  camera.updateProjectionMatrix();
}
