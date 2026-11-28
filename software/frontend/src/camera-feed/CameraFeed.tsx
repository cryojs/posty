import { useEffect, useMemo, useState } from 'react';
import { BRAND } from '../brand';
import { cameraStreamUrl, serverRoot, withAttempt } from './streamUrl';

type State = 'connecting' | 'live' | 'offline';

/** wait this long before trying a dead stream again */
const RETRY_MS = 5000;
/** while live, check this often that the Pi still answers */
const CHECK_MS = 5000;
/** a check that takes longer than this counts as the Pi being gone */
const CHECK_TIMEOUT_MS = 4000;

/**
 * Live video from the webcam on the robot's Raspberry Pi (MJPEG from web_video_server).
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

  // A browser keeps showing the last frame when the Pi vanishes mid-stream, with no
  // error. So while live, check now and then that the Pi still answers.
  useEffect(() => {
    const root = streamUrl && serverRoot(streamUrl);
    if (!root || !live) return;
    const timer = setInterval(() => {
      if (document.hidden) return;
      // no-cors: we only need to know the server answered, not read the reply
      fetch(root, { mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout(CHECK_TIMEOUT_MS) }).catch(() =>
        setState('offline'),
      );
    }, CHECK_MS);
    return () => clearInterval(timer);
  }, [streamUrl, live]);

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
              {!streamUrl ? 'camera turned off' : state === 'connecting' ? 'looking for the camera…' : 'camera offline, retrying…'}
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
