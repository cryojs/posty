/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "sim" (default) or "ros" for the live control room */
  readonly VITE_ROBOT_MODE?: 'sim' | 'ros';
  readonly VITE_ROSBRIDGE_URL?: string;
  /** MJPEG camera stream for the dashboard, e.g. http://<pi>:8080/stream?topic=/image_raw */
  readonly VITE_CAMERA_URL?: string;
  /** "eng" (default): the real ENG lower ground floor. "placeholder": the pretend two-floor building. */
  readonly VITE_MAP?: 'slam' | 'eng' | 'placeholder';
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
