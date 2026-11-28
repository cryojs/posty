"""The Remote control page's /camera relay. Runs without a webcam: a fake MJPEG server stands in."""

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Event, Thread
from types import SimpleNamespace
import json
import unittest
import urllib.error
import urllib.request

from bench_web import Handler

FRAME = b"--postyframe\r\nContent-Type: image/jpeg\r\nContent-Length: 4\r\n\r\n\xff\xd8\xff\xd9\r\n"


class FakeCamera(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Type", "multipart/x-mixed-replace; boundary=postyframe")
        self.end_headers()
        self.wfile.write(FRAME * 3)
        self.wfile.flush()


def serve(handler):
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    Thread(target=server.serve_forever, daemon=True).start()
    return server


class CameraProxyTests(unittest.TestCase):
    def setUp(self):
        self.camera = serve(FakeCamera)
        self.addCleanup(self.camera.server_close)
        self.addCleanup(self.camera.shutdown)
        self.page = serve(Handler)
        self.addCleanup(self.page.server_close)
        self.addCleanup(self.page.shutdown)
        self.page.bench = SimpleNamespace(closed=Event())
        self.page.camera_url = f"http://127.0.0.1:{self.camera.server_port}/stream?topic=/image_raw"
        self.base = f"http://127.0.0.1:{self.page.server_port}"

    def get(self, path):
        return urllib.request.urlopen(self.base + path, timeout=5)

    def test_relays_the_stream(self):
        with self.get("/camera?attempt=1") as response:
            self.assertTrue(response.headers["Content-Type"].startswith("multipart/x-mixed-replace"))
            self.assertIn("default-src 'self'", response.headers["Content-Security-Policy"])
            self.assertEqual(response.read(), FRAME * 3)
        with self.get("/api/camera") as response:
            self.assertEqual(json.load(response), {"live": True})

    def test_not_live_before_any_frames(self):
        with self.get("/api/camera") as response:
            self.assertEqual(json.load(response), {"live": False})

    def test_camera_offline(self):
        self.page.camera_url = "http://127.0.0.1:1/stream"
        with self.assertRaises(urllib.error.HTTPError) as caught:
            self.get("/camera")
        self.assertEqual(caught.exception.code, 503)
        caught.exception.close()

    def test_camera_disabled(self):
        self.page.camera_url = ""
        with self.assertRaises(urllib.error.HTTPError) as caught:
            self.get("/camera")
        self.assertEqual(caught.exception.code, 503)
        caught.exception.close()

    def test_page_includes_the_camera(self):
        with self.get("/drive") as response:
            self.assertIn(b'id="camera"', response.read())
        with self.get("/camera.js") as response:
            self.assertIn(b"/camera?attempt=", response.read())

    def test_loopback_only(self):
        request = urllib.request.Request(self.base + "/camera", headers={"Host": "robot.example:8719"})
        with self.assertRaises(urllib.error.HTTPError) as caught:
            urllib.request.urlopen(request, timeout=5)
        self.assertEqual(caught.exception.code, 403)
        caught.exception.close()


if __name__ == "__main__":
    unittest.main()
