# Camera feed

Live video from the USB webcam on the robot's Raspberry Pi, as a standalone component. `/map` shows it in the top-right corner.

It works with either camera server on the Pi; both serve the same addresses on port 8080:

- `web_video_server`, which `robot.launch.py` starts with the rest of the robot (`camera:=auto`)
- [`software/camera/stream_camera.py`](../../../camera/README.md), the camera on its own, without ROS

```
USB webcam ─► v4l2_camera ─► /image_raw ─► web_video_server ─► MJPEG on http://<pi>:8080/stream?topic=/image_raw ─► <CameraFeed />
             └──────────────────── on the Pi (robot.launch.py) ────────────────────┘                                  in the browser
```

## Use it

```tsx
import { CameraFeed } from './camera-feed';

// a small box in the top-right corner (about a tenth of the page); the parent needs `relative`
<CameraFeed className="absolute right-3 top-3 w-[clamp(160px,30vw,440px)]" />
```

It takes the width it's given and keeps a 16:9 shape. It shows **LIVE** once frames arrive. Until then it says **looking for the camera…**, and if the stream fails it says **camera offline, retrying…** and tries again every 5 seconds.

A browser keeps showing the last frame, with no error, when a stream goes quiet. So while live, it checks every 5 seconds that pictures are still coming (`health.ts`):

- With `stream_camera.py`, it fetches one picture from `/snapshot` and compares it with the last one. The same picture twice in a row (about 10–15 s) means the webcam stalled or was unplugged while the Pi stayed up. The box then says **camera paused, waiting for pictures…** and goes live again by itself when pictures return.
- If a server doesn't let other sites read its pictures (it sends no `Access-Control-Allow-Origin` header), the box asks once, then only checks that the Pi still answers. That catches the Pi switching off, but not a stalled webcam. `web_video_server` may be such a server; this hasn't been checked on the robot yet.

| File | What it does |
| --- | --- |
| `CameraFeed.tsx` | the component |
| `health.ts` | the "are pictures still coming?" check |
| `streamUrl.ts` | works out the stream address (below) |
| `index.ts` | what other code imports |

## Where it finds the stream

First match wins:

1. `?camera=<url>` in the page address. `?camera=off` turns it off.
2. `VITE_CAMERA_URL` when the site is built.
3. Port 8080 on the robot's address, from `?robot=ws://<pi>:9090` or `VITE_ROSBRIDGE_URL`, which the rest of the site uses too. Without either, it uses `localhost`.

Or pass `url="…"` to the component directly.

## Try it without the robot

```sh
cd software/frontend
pip install websockets pillow
npm run fake-robot        # a pretend robot, with a fake webcam on http://localhost:8080/stream
npm run dev
```

The fake webcam shows a test card with the time and the pretend robot's position.

## On the real robot

`robot.launch.py` starts the camera by itself when a webcam is plugged in (`camera:=auto`). It needs two ROS packages on the Pi:

```sh
sudo apt install ros-jazzy-v4l2-camera ros-jazzy-web-video-server
```

To run only the camera, for example to check the webcam before the rest of the robot works:

```sh
ros2 run v4l2_camera v4l2_camera_node --ros-args -p video_device:=/dev/video0 -p image_size:="[640,480]"
ros2 run web_video_server web_video_server      # in a second terminal
```

Then open `http://<pi>:8080/` in a browser on the same network. It lists `/image_raw`. Use `?robot=ws://<pi>:9090` (or `?camera=http://<pi>:8080/stream?topic=/image_raw`) on the page with the feed.

## If it doesn't show

- **Stays on "looking for the camera…" or "offline"**: open the stream address it prints (wide boxes only) directly in the browser. If that fails too, the Pi side isn't running. `robot.launch.py` logs `Camera off: …` with the reason.
- **Works from `npm run dev` but not from the GitHub Pages site**: the Pages site is https, and browsers block plain-http video on https pages. Use the dev server or `npm run preview` on a laptop, as for the rest of the live robot.
- **Laptop and Pi on different networks**: the browser has to reach the Pi on port 8080, so put them on the same Wi-Fi.
