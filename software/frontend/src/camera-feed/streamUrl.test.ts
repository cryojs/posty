import { describe, expect, it } from 'vitest';
import { cameraStreamUrl, serverRoot, withAttempt } from './streamUrl';

const DEFAULT_STREAM = (host: string) => `http://${host}:8080/stream?topic=/image_raw&type=mjpeg&quality=60`;

describe('cameraStreamUrl', () => {
  it('uses ?camera= first, and ?camera=off turns it off', () => {
    expect(cameraStreamUrl('?camera=http://cam.local/x', { VITE_CAMERA_URL: 'http://env' })).toBe('http://cam.local/x');
    expect(cameraStreamUrl('?camera=off', { VITE_CAMERA_URL: 'http://env' })).toBeUndefined();
  });

  it('then VITE_CAMERA_URL', () => {
    expect(cameraStreamUrl('', { VITE_CAMERA_URL: 'http://env/stream' })).toBe('http://env/stream');
  });

  it("then port 8080 on the robot's host", () => {
    expect(cameraStreamUrl('?robot=ws://192.168.1.50:9090', {})).toBe(DEFAULT_STREAM('192.168.1.50'));
    expect(cameraStreamUrl('', { VITE_ROSBRIDGE_URL: 'ws://posty.local:9090' })).toBe(DEFAULT_STREAM('posty.local'));
    expect(cameraStreamUrl('', {})).toBe(DEFAULT_STREAM('localhost'));
  });

  it('gives up on a robot address it cannot read', () => {
    expect(cameraStreamUrl('?robot=not a url', {})).toBeUndefined();
  });
});

describe('helpers', () => {
  it('adds the retry counter whether or not the URL has a query', () => {
    expect(withAttempt('http://pi:8080/stream?topic=/image_raw', 2)).toBe('http://pi:8080/stream?topic=/image_raw&attempt=2');
    expect(withAttempt('http://pi:8080/cam.mjpg', 1)).toBe('http://pi:8080/cam.mjpg?attempt=1');
  });

  it("finds the stream server's root", () => {
    expect(serverRoot('http://pi:8080/stream?topic=/image_raw')).toBe('http://pi:8080/');
    expect(serverRoot('nope')).toBeUndefined();
  });
});
