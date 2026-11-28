/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "sim" (default) or "ros" for the live control room */
  readonly VITE_ROBOT_MODE?: 'sim' | 'ros';
  readonly VITE_ROSBRIDGE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
