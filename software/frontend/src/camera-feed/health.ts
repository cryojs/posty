import { CAMERA_TOPIC, serverRoot } from './streamUrl';

/**
 * Is the camera still sending pictures?
 *
 * A browser keeps showing the last MJPEG frame, with no error, when the stream goes
 * quiet. That happens in two ways:
 *   - the Pi goes away (off, out of Wi-Fi): its server stops answering
 *   - the webcam stalls or is unplugged while the server stays up. software/camera/
 *     stream_camera.py keeps viewers connected and waits for the webcam to come back
 *
 * So every few seconds we fetch one picture from /snapshot and compare it with the last
 * one: a webcam's pictures are never byte-for-byte the same, so a repeat means no new
 * frames. stream_camera.py allows this (it sends Access-Control-Allow-Origin). Servers
 * that don't let other sites read /snapshot fall back to only checking the server answers.
 */

export type Health = 'ok' | 'stalled' | 'gone';

/** what one check remembers for the next */
export interface HealthMemory {
  /** signature of the last picture */
  last?: string;
  /** how many checks in a row saw the same picture */
  same: number;
  /** false once we know this server won't let us read /snapshot */
  snapshots: boolean;
}

/** the same picture this many checks in a row counts as stalled */
export const STALLED_AFTER = 2;
const TIMEOUT_MS = 4000;

export const newHealthMemory = (): HealthMemory => ({ same: 0, snapshots: true });

/** /snapshot on the stream's server, for the same topic. */
export function snapshotUrl(streamUrl: string): string | undefined {
  const root = serverRoot(streamUrl);
  if (!root) return undefined;
  const topic = new URL(streamUrl).searchParams.get('topic') || CAMERA_TOPIC;
  return `${root}snapshot?topic=${encodeURIComponent(topic)}`;
}

/** A short fingerprint of a picture (its length and an FNV-1a hash). */
export function frameSignature(bytes: ArrayBuffer): string {
  const b = new Uint8Array(bytes);
  let h = 0x811c9dc5;
  for (let i = 0; i < b.length; i++) h = Math.imul(h ^ b[i], 0x01000193);
  return `${b.length}:${(h >>> 0).toString(16)}`;
}

/** One check. Updates `memory`; never throws. */
export async function checkCamera(streamUrl: string, memory: HealthMemory): Promise<Health> {
  const root = serverRoot(streamUrl);
  const snap = snapshotUrl(streamUrl);
  if (!root || !snap) return 'ok';

  if (memory.snapshots) {
    try {
      const r = await fetch(snap, { cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (r.status === 503) return 'stalled'; // stream_camera.py: no picture from the webcam yet
      if (r.ok && (r.headers.get('content-type') ?? '').startsWith('image/')) {
        const sig = frameSignature(await r.arrayBuffer());
        memory.same = sig === memory.last ? memory.same + 1 : 0;
        memory.last = sig;
        return memory.same >= STALLED_AFTER ? 'stalled' : 'ok';
      }
    } catch {
      // not allowed to read it, or the server is gone; the check below tells which
    }
    // no usable /snapshot here: stop asking, so the console doesn't fill with errors
    memory.snapshots = false;
  }

  try {
    // no-cors: we only need to know the server answered, not read the reply
    await fetch(root, { mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) });
    return 'ok';
  } catch {
    return 'gone';
  }
}
