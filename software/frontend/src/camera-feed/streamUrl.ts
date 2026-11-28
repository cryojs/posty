/**
 * Where the Pi's webcam stream is. On the robot, `robot.launch.py` (camera:=auto) runs
 * v4l2_camera → /image_raw → web_video_server, which serves it as MJPEG on port 8080.
 */
export const CAMERA_PORT = 8080;
export const CAMERA_TOPIC = '/image_raw';

/**
 * The stream URL, first match wins:
 *   1. `?camera=<url>` in the address (`?camera=off` turns the camera off → undefined)
 *   2. `VITE_CAMERA_URL`
 *   3. port 8080 on the robot's host, taken from `?robot=ws://<pi>:9090` or `VITE_ROSBRIDGE_URL`
 *      (the same address the rest of the site uses for rosbridge), else localhost
 */
export function cameraStreamUrl(
  search: string = location.search,
  env: { VITE_CAMERA_URL?: string; VITE_ROSBRIDGE_URL?: string } = import.meta.env,
): string | undefined {
  const query = new URLSearchParams(search);
  const fromQuery = query.get('camera');
  if (fromQuery === 'off') return undefined;
  if (fromQuery) return fromQuery;
  if (env.VITE_CAMERA_URL) return env.VITE_CAMERA_URL;
  try {
    const host = new URL(query.get('robot') || env.VITE_ROSBRIDGE_URL || 'ws://localhost:9090').hostname;
    return `http://${host}:${CAMERA_PORT}/stream?topic=${CAMERA_TOPIC}&type=mjpeg&quality=60`;
  } catch {
    return undefined;
  }
}

/** The same URL with a retry counter, so the browser opens a fresh connection instead of reusing a dead one. */
export function withAttempt(url: string, attempt: number): string {
  return `${url}${url.includes('?') ? '&' : '?'}attempt=${attempt}`;
}

/** The server's root, for checking the Pi is still there without opening another video stream. */
export function serverRoot(url: string): string | undefined {
  try {
    return `${new URL(url).origin}/`;
  } catch {
    return undefined;
  }
}
