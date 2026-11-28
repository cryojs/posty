/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "sim" (default) or "ros" for the live control room */
  readonly VITE_ROBOT_MODE?: 'sim' | 'ros';
  readonly VITE_ROSBRIDGE_URL?: string;
  /** MJPEG camera stream for the dashboard, e.g. http://<pi>:8080/stream?topic=/image_raw */
  readonly VITE_CAMERA_URL?: string;
  /** "eng" (default): the real ENG lower ground floor. "placeholder": the pretend two-floor building. */
  readonly VITE_MAP?: 'eng' | 'placeholder';
  /** Supabase project for team login, e.g. https://abcd1234.supabase.co */
  readonly VITE_SUPABASE_URL?: string;
  /** The project's public anon/publishable key (safe in the browser) */
  readonly VITE_SUPABASE_ANON_KEY?: string;
  /** Same as VITE_SUPABASE_ANON_KEY, under the name Supabase's Connect panel uses */
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
