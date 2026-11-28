import * as THREE from 'three';

/**
 * Perspective camera moves for flying around the paper earth (radius 1, lon 0 facing +z,
 * north = +y; see components/globe/earth.ts). The globe itself never moves: the camera
 * orbits it, so the same scene can idle like the landing page and then fly to a city.
 */

/**
 * The landing page's resting view, matched to PaperEarthScene's `peek` layout:
 * north pole tipped 0.55 rad away (so we look from 31.5°S and the peeking top shows the
 * mid-latitudes), axis tilted 0.12 rad sideways, mid-Atlantic facing us, turning west to
 * east at 0.05 rad/s.
 */
export const PEEK = { lat: -31.5, lon: -40, roll: -0.12, distance: 4, spin: 0.05, peek: 0.4 };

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

/**
 * Field of view and lift that put the globe where PaperEarthScene's `peek` layout does:
 * radius max(0.7·w, 0.85·h) px with its top `peek` of the screen height up from the bottom.
 */
export function peekFraming(width: number, height: number, distance = PEEK.distance, peek = PEEK.peek) {
  const radiusPx = Math.max(width * 0.7, height * 0.85);
  const centerPx = -height / 2 + height * peek - radiusPx; // from screen center, up positive
  const tanAlpha = Math.tan(Math.asin(1 / distance));
  const tanHalf = (tanAlpha * (height / 2)) / radiusPx;
  return { fov: THREE.MathUtils.radToDeg(2 * Math.atan(tanHalf)), lift: (-centerPx / (height / 2)) * tanHalf * distance };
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
