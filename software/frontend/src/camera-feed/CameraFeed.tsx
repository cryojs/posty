import { useEffect, useMemo, useRef, useState } from 'react';
import { BRAND } from '../brand';
import { checkCamera, newHealthMemory } from './health';
import { cameraStreamUrl, withAttempt } from './streamUrl';

/** offline: the Pi doesn't answer. stalled: it answers, but the webcam sends no new pictures */
type State = 'connecting' | 'live' | 'stalled' | 'offline';

/** wait this long before trying a dead stream again */
const RETRY_MS = 5000;
/** while live, check this often that pictures are still coming (see health.ts) */
const CHECK_MS = 5000;

/**
 * Live video from the webcam on the robot's Raspberry Pi: MJPEG from web_video_server
 * (robot.launch.py) or from software/camera/stream_camera.py, which serve the same addresses.
 *
 * It fills the width it's given at 16:9; size and place it with `className`, e.g.
 * "absolute right-3 top-3 w-[clamp(160px,30vw,440px)]" for a small box at the top right.
 * Until the stream answers it says so, and it keeps retrying by itself. `url` overrides
 * where the stream comes from (see `cameraStreamUrl`).
 */
export function CameraFeed({ url, className = '' }: { url?: string; className?: string }) {
  const streamUrl = useMemo(() => url ?? cameraStreamUrl(), [url]);
  const [state, setState] = useState<State>('connecting');
  const [attempt, setAttempt] = useState(0);
  const live = state === 'live';
  const stateRef = useRef(state);
  stateRef.current = state;

  const retryNow = () => {
    setState('connecting');
    setAttempt((a) => a + 1);
  };

  // a failed stream: try again in a bit, and right away when the network comes back
  useEffect(() => {
    if (!streamUrl || state !== 'offline') return;
    const t = setTimeout(retryNow, RETRY_MS);
    window.addEventListener('online', retryNow);
    return () => {
      clearTimeout(t);
      window.removeEventListener('online', retryNow);
    };
  }, [streamUrl, state]);

  // A browser keeps showing the last frame when the stream goes quiet, with no error.
  // So while live (or stalled), check now and then that new pictures are still coming.
  const watching = state === 'live' || state === 'stalled';
  useEffect(() => {
    if (!streamUrl || !watching) return;
    const memory = newHealthMemory();
    let busy = false;
    const timer = setInterval(async () => {
      if (document.hidden || busy) return;
      busy = true;
      const health = await checkCamera(streamUrl, memory);
      busy = false;
      if (health === 'gone') setState('offline');
      else if (health === 'stalled') setState('stalled');
      else if (stateRef.current === 'stalled') retryNow(); // pictures again: reconnect for a clean stream
    }, CHECK_MS);
    return () => clearInterval(timer);
  }, [streamUrl, watching]);

  return (
    <figure
      className={`${className} overflow-hidden rounded-[6px_9px_7px_8px] border-2 border-ink bg-ink shadow-[3px_3px_0_var(--color-ink)]`}
    >
      <div className="relative aspect-video">
        {streamUrl && state !== 'offline' && (
          <img
            key={attempt}
            src={withAttempt(streamUrl, attempt)}
            alt={`Live view from ${BRAND.name}'s camera`}
            onLoad={() => setState('live')}
            onError={() => setState('offline')}
            className={`h-full w-full object-contain ${live ? '' : 'invisible'}`}
          />
        )}

        {!live && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 p-2 text-center text-card">
            <span className="font-hand text-lg leading-tight">
              {!streamUrl
                ? 'camera turned off'
                : state === 'connecting'
                  ? 'looking for the camera…'
                  : state === 'stalled'
                    ? 'camera paused, waiting for pictures…'
                    : 'camera offline, retrying…'}
            </span>
            {streamUrl && state === 'offline' && (
              <span className="hidden break-all font-mono text-[10px] leading-snug text-card/60 sm:block">{streamUrl}</span>
            )}
          </div>
        )}

        <div className="pointer-events-none absolute left-1.5 top-1.5 flex items-center gap-1.5 rounded-sm bg-ink/80 px-1.5 py-0.5 font-mono text-[10px] font-bold text-card">
          <span className={`h-1.5 w-1.5 rounded-full ${live ? 'animate-pulse bg-mail-red' : 'bg-ink-faint'}`} />
          {live ? 'LIVE' : 'OFF'}
        </div>
      </div>
    </figure>
  );
}
