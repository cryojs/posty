"""Tests for stream_camera.py. No webcam or ffmpeg needed:  python -m unittest -v"""

import threading
import unittest
import urllib.request
from http.server import ThreadingHTTPServer

from stream_camera import BOUNDARY, FrameSplitter, LatestFrame, ffmpeg_commands, make_handler

JPEG_A = b'\xff\xd8' + b'frame-a' + b'\xff\xd9'
JPEG_B = b'\xff\xd8' + b'frame-b' + b'\xff\xd9'


class FrameSplitterTest(unittest.TestCase):
    def test_whole_frames(self):
        self.assertEqual(FrameSplitter().feed(JPEG_A + JPEG_B), [JPEG_A, JPEG_B])

    def test_frame_split_across_reads(self):
        s = FrameSplitter()
        self.assertEqual(s.feed(JPEG_A[:5]), [])
        self.assertEqual(s.feed(JPEG_A[5:] + JPEG_B[:3]), [JPEG_A])
        self.assertEqual(s.feed(JPEG_B[3:]), [JPEG_B])

    def test_junk_before_a_frame_is_skipped(self):
        self.assertEqual(FrameSplitter().feed(b'junk' + JPEG_A), [JPEG_A])

    def test_marker_split_between_reads(self):
        s = FrameSplitter()
        self.assertEqual(s.feed(JPEG_A[:-1]), [])
        self.assertEqual(s.feed(JPEG_A[-1:]), [JPEG_A])


class FfmpegCommandTest(unittest.TestCase):
    def test_passthrough_first_then_encode(self):
        (_, first), (_, second) = ffmpeg_commands('/dev/video0', '640x480', 15, 5)
        self.assertIn('mjpeg', first[first.index('-input_format') + 1])
        self.assertEqual(first[first.index('-c:v') + 1], 'copy')
        self.assertNotIn('-input_format', second)
        self.assertEqual(second[second.index('-c:v') + 1], 'mjpeg')


class ServerTest(unittest.TestCase):
    """The control room's camera feed fetches / to check the Pi is up and shows /stream?topic=/image_raw."""

    def setUp(self):
        self.frames, self.stop = LatestFrame(), threading.Event()
        self.server = ThreadingHTTPServer(('127.0.0.1', 0), make_handler(self.frames, self.stop))
        self.server.daemon_threads = True
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.base = f'http://127.0.0.1:{self.server.server_address[1]}'

    def tearDown(self):
        self.stop.set()
        self.server.shutdown()
        self.server.server_close()

    def test_root_lists_the_topic(self):
        with urllib.request.urlopen(self.base + '/', timeout=5) as r:
            self.assertEqual(r.status, 200)
            self.assertIn(b'/image_raw', r.read())

    def test_snapshot_before_and_after_the_camera_starts(self):
        with self.assertRaises(urllib.error.HTTPError) as e:
            urllib.request.urlopen(self.base + '/snapshot', timeout=5)
        self.assertEqual(e.exception.code, 503)
        e.exception.close()
        self.frames.publish(JPEG_A)
        with urllib.request.urlopen(self.base + '/snapshot', timeout=5) as r:
            self.assertEqual(r.headers['Content-Type'], 'image/jpeg')
            self.assertEqual(r.read(), JPEG_A)

    def test_stream_sends_each_new_frame(self):
        self.frames.publish(JPEG_A)
        with urllib.request.urlopen(self.base + '/stream?topic=/image_raw&type=mjpeg&quality=60', timeout=5) as r:
            self.assertIn('multipart/x-mixed-replace', r.headers['Content-Type'])
            self.assertIn(BOUNDARY.decode(), r.headers['Content-Type'])
            self.assertEqual(self._read_part(r), JPEG_A)
            self.frames.publish(JPEG_B)
            self.assertEqual(self._read_part(r), JPEG_B)

    def test_unknown_path(self):
        with self.assertRaises(urllib.error.HTTPError) as e:
            urllib.request.urlopen(self.base + '/nope', timeout=5)
        self.assertEqual(e.exception.code, 404)
        e.exception.close()

    @staticmethod
    def _read_part(r):
        assert r.readline().strip() == b'--' + BOUNDARY
        headers = {}
        while (line := r.readline().strip()):
            k, v = line.decode().split(':', 1)
            headers[k.strip().lower()] = v.strip()
        body = r.read(int(headers['content-length']))
        r.readline()
        return body


if __name__ == '__main__':
    unittest.main()
