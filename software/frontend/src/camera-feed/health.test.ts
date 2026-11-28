import { afterEach, describe, expect, it, vi } from 'vitest';
import { STALLED_AFTER, checkCamera, frameSignature, newHealthMemory, snapshotUrl } from './health';

const STREAM = 'http://pi:8080/stream?topic=/image_raw&type=mjpeg&quality=60';
const jpeg = (n: number) => new Response(new Uint8Array([0xff, 0xd8, n, n + 1]), { headers: { 'Content-Type': 'image/jpeg' } });

/** fake fetch: /snapshot answers with `snap()`, the root with `root()` */
function fakeFetch(snap: () => Response | Promise<Response>, root: () => Response | Promise<Response> = () => new Response('ok')) {
  const f = vi.fn((url: string) => (url.includes('/snapshot') ? snap() : root()));
  vi.stubGlobal('fetch', f);
  return f;
}

afterEach(() => vi.unstubAllGlobals());

describe('snapshotUrl', () => {
  it("asks the stream's server for one picture of the same topic", () => {
    expect(snapshotUrl(STREAM)).toBe('http://pi:8080/snapshot?topic=%2Fimage_raw');
    expect(snapshotUrl('http://pi:8080/cam.mjpg')).toBe('http://pi:8080/snapshot?topic=%2Fimage_raw');
    expect(snapshotUrl('nope')).toBeUndefined();
  });
});

describe('frameSignature', () => {
  it('tells pictures apart', () => {
    const a = new Uint8Array([1, 2, 3]).buffer;
    expect(frameSignature(a)).toBe(frameSignature(new Uint8Array([1, 2, 3]).buffer));
    expect(frameSignature(a)).not.toBe(frameSignature(new Uint8Array([1, 2, 4]).buffer));
  });
});

describe('checkCamera', () => {
  it('is ok while pictures change, stalled once the same picture repeats', async () => {
    let n = 0;
    fakeFetch(() => jpeg(n));
    const m = newHealthMemory();
    expect(await checkCamera(STREAM, m)).toBe('ok');
    n++;
    expect(await checkCamera(STREAM, m)).toBe('ok');
    for (let i = 0; i < STALLED_AFTER - 1; i++) expect(await checkCamera(STREAM, m)).toBe('ok');
    expect(await checkCamera(STREAM, m)).toBe('stalled');
    n++; // pictures again
    expect(await checkCamera(STREAM, m)).toBe('ok');
  });

  it("is stalled when stream_camera.py has no picture yet (503)", async () => {
    fakeFetch(() => new Response('camera not ready', { status: 503 }));
    expect(await checkCamera(STREAM, newHealthMemory())).toBe('stalled');
  });

  it("falls back to 'does the server answer?' when /snapshot can't be read, and stops asking", async () => {
    const f = fakeFetch(() => Promise.reject(new TypeError('CORS')));
    const m = newHealthMemory();
    expect(await checkCamera(STREAM, m)).toBe('ok');
    expect(m.snapshots).toBe(false);
    f.mockClear();
    expect(await checkCamera(STREAM, m)).toBe('ok');
    expect(f.mock.calls.map((c) => c[0])).toEqual(['http://pi:8080/']);
  });

  it('treats a server without /snapshot (404) the same way', async () => {
    fakeFetch(() => new Response('', { status: 404 }));
    const m = newHealthMemory();
    expect(await checkCamera(STREAM, m)).toBe('ok');
    expect(m.snapshots).toBe(false);
  });

  it('is gone when the server stops answering', async () => {
    fakeFetch(
      () => Promise.reject(new TypeError('down')),
      () => Promise.reject(new TypeError('down')),
    );
    expect(await checkCamera(STREAM, newHealthMemory())).toBe('gone');
  });
});
