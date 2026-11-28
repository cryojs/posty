/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "sim" (default) or "ros" for the live control room */
  readonly VITE_ROBOT_MODE?: 'sim' | 'ros';
  readonly VITE_ROSBRIDGE_URL?: string;
  /** MJPEG camera stream for the dashboard, e.g. http://<pi>:8080/stream?topic=/image_raw */
  readonly VITE_CAMERA_URL?: string;
  /** LiDAR is the default. Use ?map=floorplan for TMU rooms; placeholder enables the test building. Legacy eng/slam values no longer override the default. */
  readonly VITE_MAP?: 'slam' | 'eng' | 'placeholder';
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
