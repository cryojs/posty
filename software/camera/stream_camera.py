#!/usr/bin/env python3
"""Broadcast the Pi's USB webcam over Wi-Fi as MJPEG, without ROS.

    python3 stream_camera.py                      # /dev/video0, 640x480, 15 fps, port 8080
    python3 stream_camera.py --size 1280x720 --fps 30

It answers on the same addresses as web_video_server in robot.launch.py, so the
control room's camera feed finds it with no changes:

    http://<pi>:8080/                         a page with the live view (the feed's "is the Pi up?" check)
    http://<pi>:8080/stream?topic=/image_raw  the MJPEG stream the control room shows
    http://<pi>:8080/snapshot                 one JPEG

The webcam (a Logitech with the Carl Zeiss Tessar lens) compresses frames to JPEG
itself, so ffmpeg only copies them through and the Pi's CPU stays nearly idle. A
camera without MJPEG falls back to ffmpeg encoding. Only the standard library and
ffmpeg (`sudo apt install ffmpeg`) are needed.

Only one program can open the webcam. Stop this before running robot.launch.py with
its camera, or launch that with camera:=false.
"""

import argparse
import shutil
import socket
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

BOUNDARY = b'postyframe'
SOI, EOI = b'\xff\xd8', b'\xff\xd9'
MAX_BUFFER = 8 * 1024 * 1024  # drop junk if no complete frame turns up


class FrameSplitter:
    """Cuts a stream of concatenated JPEGs into single frames."""

    def __init__(self):
        self._buf = bytearray()

    def feed(self, data):
        self._buf += data
        frames = []
        while True:
            start = self._buf.find(SOI)
            if start < 0:
                self._buf.clear()
                break
            end = self._buf.find(EOI, start + 2)
            if end < 0:
                del self._buf[:start]
                if len(self._buf) > MAX_BUFFER:
                    self._buf.clear()
                break
            frames.append(bytes(self._buf[start:end + 2]))
            del self._buf[:end + 2]
        return frames


class LatestFrame:
    """The newest frame, shared by the camera thread and every viewer."""

    def __init__(self):
        self._cond = threading.Condition()
        self._frame = None
        self._count = 0

    def publish(self, frame):
        with self._cond:
            self._frame = frame
            self._count += 1
            self._cond.notify_all()

    def wait_newer(self, seen, timeout):
        """Blocks until there is a frame newer than `seen`. Returns (count, frame), frame None on timeout."""
        with self._cond:
            if not self._cond.wait_for(lambda: self._count > seen, timeout):
                return seen, None
            return self._count, self._frame

    def latest(self):
        with self._cond:
            return self._frame


def ffmpeg_commands(device, size, fps, quality):
    """First choice: pass the camera's own JPEGs through. Fallback: ffmpeg encodes them."""
    base = ['ffmpeg', '-hide_banner', '-loglevel', 'error', '-nostdin',
            '-f', 'v4l2', '-framerate', str(fps), '-video_size', size]
    out = ['-f', 'image2pipe', '-']
    return [
        ('camera MJPEG, passed through',
         base + ['-input_format', 'mjpeg', '-i', device, '-c:v', 'copy'] + out),
        ('raw video, encoded by ffmpeg',
         base + ['-i', device, '-c:v', 'mjpeg', '-q:v', str(quality), '-pix_fmt', 'yuvj420p'] + out),
    ]


def run_camera(args, frames, stop):
    """Keeps ffmpeg running, and restarts it if the webcam is unplugged or ffmpeg exits."""
    commands = ffmpeg_commands(args.device, args.size, args.fps, args.quality)
    choice = 0
    while not stop.is_set():
        label, cmd = commands[choice]
        print(f'camera: starting ({label})', flush=True)
        started = time.monotonic()
        got_frame = False
        proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        splitter = FrameSplitter()
        try:
            while not stop.is_set():
                chunk = proc.stdout.read1(65536)
                if not chunk:
                    break
                for frame in splitter.feed(chunk):
                    if not got_frame:
                        print(f'camera: live, {len(frame) // 1024} KB per frame', flush=True)
                        got_frame = True
                    frames.publish(frame)
        finally:
            proc.kill()
            err = proc.stderr.read().decode(errors='replace').strip()
            proc.wait()
        if stop.is_set():
            return
        if err:
            print(f'camera: ffmpeg said: {err.splitlines()[-1]}', flush=True)
        if not got_frame:
            if choice + 1 < len(commands):
                choice += 1  # this mode doesn't work with this camera; try the next one
                continue
            choice = 0
            print(f'camera: no video from {args.device}, retrying in 3 s '
                  '(is it plugged in? is robot.launch.py using it?)', flush=True)
            stop.wait(3)
        elif time.monotonic() - started < 5:
            stop.wait(1)  # it worked but died at once; don't spin


PAGE = b"""<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Posty camera</title>
<style>body{margin:0;background:#111;color:#eee;font:14px sans-serif;text-align:center}
img{max-width:100%;height:auto;display:block;margin:0 auto}p{margin:8px}</style>
<p>Posty Bot camera &middot; topics: <a href="/stream?topic=/image_raw" style="color:#9cf">/image_raw</a></p>
<img src="/stream?topic=/image_raw" alt="live camera">
"""


def make_handler(frames, stop):
    class Handler(BaseHTTPRequestHandler):
        protocol_version = 'HTTP/1.1'

        def log_message(self, fmt, *a):
            pass

        def _headers(self, code, ctype, length=None):
            self.send_response(code)
            self.send_header('Content-Type', ctype)
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Access-Control-Allow-Origin', '*')
            if length is not None:
                self.send_header('Content-Length', str(length))
            self.end_headers()

        def do_GET(self):
            path = urlparse(self.path).path
            if path == '/':
                self._headers(200, 'text/html; charset=utf-8', len(PAGE))
                self.wfile.write(PAGE)
            elif path == '/stream':
                self._stream()
            elif path == '/snapshot':
                frame = frames.latest()
                if frame is None:
                    self.send_error(503, 'camera not ready')
                    return
                self._headers(200, 'image/jpeg', len(frame))
                self.wfile.write(frame)
            else:
                self.send_error(404)

        def _stream(self):
            self.close_connection = True
            self._headers(200, f'multipart/x-mixed-replace; boundary={BOUNDARY.decode()}')
            print(f'viewer: {self.client_address[0]} connected', flush=True)
            seen = 0
            try:
                while not stop.is_set():
                    seen, frame = frames.wait_newer(seen, timeout=5)
                    if frame is None:
                        continue  # camera stalled; keep the viewer connected and wait
                    self.wfile.write(b'--' + BOUNDARY + b'\r\nContent-Type: image/jpeg\r\nContent-Length: '
                                     + str(len(frame)).encode() + b'\r\n\r\n' + frame + b'\r\n')
                    self.wfile.flush()
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                pass
            print(f'viewer: {self.client_address[0]} left', flush=True)

    return Handler


def lan_addresses():
    """This machine's address on the local network, for the printed URL. Sends nothing."""
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(('10.255.255.255', 1))
            return [s.getsockname()[0]]
    except OSError:
        return []


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    p.add_argument('--device', default='/dev/video0', help='webcam device (default /dev/video0)')
    p.add_argument('--size', default='640x480', help='WIDTHxHEIGHT the camera supports (default 640x480)')
    p.add_argument('--fps', type=int, default=15, help='frames per second (default 15)')
    p.add_argument('--port', type=int, default=8080, help='HTTP port; the control room expects 8080')
    p.add_argument('--quality', type=int, default=5, help='JPEG quality when ffmpeg has to encode, 2 best to 31 worst')
    args = p.parse_args(argv)

    if not shutil.which('ffmpeg'):
        sys.exit('ffmpeg is not installed. On the Pi: sudo apt install ffmpeg')

    frames, stop = LatestFrame(), threading.Event()
    try:
        server = ThreadingHTTPServer(('0.0.0.0', args.port), make_handler(frames, stop))
    except OSError as e:
        sys.exit(f'Port {args.port} is busy ({e.strerror}). Is robot.launch.py (web_video_server) '
                 'or another copy of this script running?')
    server.daemon_threads = True

    camera = threading.Thread(target=run_camera, args=(args, frames, stop), daemon=True)
    camera.start()

    hosts = lan_addresses() or ['<pi address>']
    print(f'Streaming {args.device} at {args.size}, {args.fps} fps. Open on the same Wi-Fi:', flush=True)
    for host in hosts:
        print(f'  http://{host}:{args.port}/                 live view', flush=True)
        print(f'  control room: /control?camera=http://{host}:{args.port}/stream?topic=/image_raw', flush=True)
    print('Ctrl+C to stop.', flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        stop.set()
        server.server_close()


if __name__ == '__main__':
    main()
