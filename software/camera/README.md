# Camera stream without ROS

`stream_camera.py` broadcasts the Pi's USB webcam over Wi-Fi so the control room can show it. It's for times you want the camera without the whole robot stack, for example before ROS 2 is set up or at a demo table.

```
USB webcam ─► ffmpeg (copies the camera's own JPEGs) ─► stream_camera.py ─► http://<pi>:8080/stream?topic=/image_raw ─► control room
```

It answers on the same addresses as `web_video_server` in `robot.launch.py`, so the control room's camera feed works with it unchanged:

| Address | What it is |
| --- | --- |
| `http://<pi>:8080/` | A page with the live view. The control room also uses it to check the Pi is still there |
| `http://<pi>:8080/stream?topic=/image_raw` | The MJPEG stream the control room shows |
| `http://<pi>:8080/snapshot` | One JPEG |

The webcam (the Logitech with the Carl Zeiss Tessar lens) compresses its frames to JPEG itself, so the script just passes them through and the Pi's CPU stays nearly idle. If a camera can't send JPEG, ffmpeg encodes the frames instead. That works, but it uses more CPU.

## Run it on the Pi

```sh
sudo apt install ffmpeg                         # once
python3 software/camera/stream_camera.py        # /dev/video0, 640x480, 15 fps, port 8080
```

It prints the address to open, for example `http://192.168.1.42:8080/`. Open that on a laptop or phone **on the same Wi-Fi** to check the picture.

Options:

| Option | Default | Meaning |
| --- | --- | --- |
| `--device` | `/dev/video0` | Which webcam |
| `--size` | `640x480` | Picture size. It must be one the camera supports (see below) |
| `--fps` | `15` | Frames per second |
| `--port` | `8080` | The control room expects 8080 |
| `--quality` | `5` | JPEG quality, only used when ffmpeg has to encode: 2 best, 31 worst |

To see the sizes your webcam supports: `sudo apt install v4l-utils`, then `v4l2-ctl -d /dev/video0 --list-formats-ext`. Look under `MJPG`. 1280x720 at 30 fps is fine on Wi-Fi; 1920x1080 can stutter.

## Show it in the control room

Point the control room at the Pi by opening:

```
http://localhost:5173/control?robot=ws://<pi>:9090
```

The camera feed takes the Pi's address from `?robot=` and looks on port 8080. If rosbridge isn't running, give the camera address directly:

```
http://localhost:5173/control?camera=http://<pi>:8080/stream?topic=/image_raw
```

Use the dev server (`npm run dev`) or `npm run preview` on a laptop. The GitHub Pages site is https, and browsers block plain-http video on https pages.

## Show it on the joystick page

The Pi's **Remote control** page (`hardware/firmware/raspberry-pi/bench_web.py`, http://127.0.0.1:8719/drive over the SSH tunnel) shows this stream above the joystick. Start this script, then start or reload that page. See [Camera](../../hardware/firmware/raspberry-pi/README.md#camera) in its README.

## Run it at boot (optional)

To start the stream whenever the Pi turns on, create `/etc/systemd/system/posty-camera.service`. Change the user and path to match your Pi:

```ini
[Unit]
Description=Posty Bot camera stream
After=network-online.target

[Service]
User=ubuntu
ExecStart=/usr/bin/python3 /home/ubuntu/tx26-delivery-bot/software/camera/stream_camera.py
Restart=always

[Install]
WantedBy=multi-user.target
```

Then `sudo systemctl enable --now posty-camera`. To stop it, run `sudo systemctl stop posty-camera`.

## With robot.launch.py

Only one program can open the webcam, and only one can use port 8080. Do one of these:

- Stop this script before launching the robot, and let `robot.launch.py` run the camera (`camera:=auto`).
- Keep this script running, and launch the robot with `camera:=false`.

## If it doesn't work

- **"no video from /dev/video0"**: run `ls /dev/video*` to check the webcam is plugged in. Check nothing else is using it, such as `robot.launch.py` or the `posty-camera` service.
- **"Port 8080 is busy"**: `web_video_server` or another copy of the script is already running.
- **Page loads on the Pi but not on the laptop**: put both on the same Wi-Fi. Some university networks block devices from reaching each other; a phone hotspot works.
- **Picture in Chrome but not Safari**: some webcams leave out part of the JPEG data that Safari needs. Use Chrome or Firefox.

## Tests

```sh
cd software/camera && python3 -m unittest -v      # no webcam or ffmpeg needed
```
