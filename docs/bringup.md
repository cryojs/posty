# Robot bring-up: from a fresh Pi to the first delivery

Do the steps in order. Each one checks something the next one relies on. [system.md](system.md) explains how the pieces connect.

**Safety:**
- Do every powered step with the wheels lifted and secured until step 6.
- Keep the motor-power disconnect within reach.
- The robot coasts after throttle goes to zero, so leave room.

## 1. Set up the Pi (once)

Ubuntu Server 24.04 ARM64 with the [ROS 2 Jazzy apt source](https://docs.ros.org/en/jazzy/Installation/Ubuntu-Install-Debs.html) configured.

```sh
sudo apt install ros-jazzy-ros-base ros-jazzy-slam-toolbox ros-jazzy-navigation2 \
  ros-jazzy-rosbridge-server python3-serial python3-colcon-common-extensions \
  ros-jazzy-eigen3-cmake-module build-essential cmake git libeigen3-dev libboost-dev
# the webcam stream for the control room's camera tab
sudo apt install ros-jazzy-v4l2-camera ros-jazzy-web-video-server

git clone https://github.com/otterbox901/tx26-delivery-bot.git ~/tx26-delivery-bot
# the LD19 driver, built from pinned sources (HotelBot's script)
bash ~/tx26-delivery-bot/hardware/firmware/raspberry-pi/slam/build_drivers.sh ~/hotelbot/slam_ws
# our package
mkdir -p ~/posty_ws/src && ln -s ~/tx26-delivery-bot/software/slam/hotelbot_slam ~/posty_ws/src/
cd ~/posty_ws && source /opt/ros/jazzy/setup.bash && colcon build
```

Put this in `~/.bashrc`, so every shell has both workspaces:

```sh
source /opt/ros/jazzy/setup.bash
source ~/hotelbot/slam_ws/install/setup.bash
source ~/posty_ws/install/setup.bash
export POSTY_HARDWARE_DIR=~/tx26-delivery-bot/hardware   # robot.launch.py finds the LD19 scan normalizer here
```

Leave out `ROS_AUTOMATIC_DISCOVERY_RANGE=LOCALHOST` if you want RViz on a laptop to see the robot's topics. Keep it if other robots share the network.

## 2. Flash and check the drive ESP32

The robot runs the [`pi-drive-controller`](../hardware/firmware/pi-drive-controller/README.md) firmware, not the Wi-Fi `drive-controller`. Olivier has already flashed and calibrated the DevKit (90 transitions per turn, forward positive). To reflash, run this from `hardware/` with motor power off:

```sh
pio run -d firmware/pi-drive-controller -e esp32dev -t upload
```

Find both serial ports by physical USB path. The DevKit and the LD19 adapter can share a CP2102 serial number, so the `by-id` names are not reliable.

```sh
ls -l /dev/serial/by-path/
export ESP32_PORT=/dev/serial/by-path/…-usb-0:1.2:1.0-port0    # the ESP32 (1.2 on HotelBot)
export LIDAR_PORT=/dev/serial/by-path/…-usb-0:1.3:1.0-port0    # the LD19 (1.3 on HotelBot)
```

Free the ESP32 port, then check the handshake with the HotelBot bench tool. Only one program can use the port.

```sh
sudo systemctl stop hotelbot-wheel-bench hotelbot-slam
python3 ~/tx26-delivery-bot/hardware/firmware/raspberry-pi/bench.py "$ESP32_PORT" status
```

Expect protocol v1, a boot ID, `armed=False` and no faults.

## 3. Measure the robot and fill in the config

| What | Where it goes | How |
| --- | --- | --- |
| Wheel radius (each) | `left_wheel_radius_m`, `right_wheel_radius_m` in [`robot.yaml`](../software/slam/hotelbot_slam/config/robot.yaml) | Roll one revolution on the floor, loaded. Radius = distance ÷ 2π |
| Track width | `track_width_m` in `robot.yaml` | Centre of the left tire to centre of the right tire. Refine in step 6 |
| Axle position on the deck | `footprint` (twice) in [`nav2.yaml`](../software/slam/hotelbot_slam/config/nav2.yaml) | Front and back edges in metres from the axle (x), sides from the centre line (y) |
| Lidar position | `laser_x`, `laser_y`, `laser_yaw` launch arguments | Metres forward and left of the axle midpoint. Yaw is the counter-clockwise angle from chassis-forward to the lidar's 0° |

Rebuild after editing configs (`cd ~/posty_ws && colcon build`), or build once with `--symlink-install` so edits apply directly.

## 4. Bench test with the wheels lifted

```sh
ros2 launch hotelbot_slam robot.launch.py mode:=mapping esp32_port:=$ESP32_PORT lidar_port:=$LIDAR_PORT \
    laser_x:=<m> laser_yaw:=<rad>
```

On a laptop on the same network, start the control room and open the live robot:

```sh
cd software/frontend && npm install && npm run dev
# http://localhost:5173/control?robot=ws://hotelbot-pi.local:9090   (log in with your team account; no login in dev without Supabase keys)
```

Check each row, and write down what you saw:

| Check | Pass |
| --- | --- |
| Header says **live robot**, motors card says **off** | The Pi bridge has the ESP32. Nothing arms by itself |
| **turn on** → **motors on** | The ESP32 armed. If it refuses, the card says why (for example "wheels not calibrated") |
| Drive tab, slow, hold ↑ | Both wheels turn chassis-forward. `ros2 topic echo /odom --field pose.pose.position.x` rises |
| Hold ↺ (spin left) | Left wheel backward, right wheel forward. Odometry yaw rises |
| Let go | Wheels stop being driven within half a second |
| **turn off** while holding ↑ | Wheels stop. The card says stopped by the operator |
| Unplug the ESP32 USB while driving | Wheels stop (firmware watchdog, 250 ms). The card says the link was lost. Plug back in: still off until **turn on** |
| `Ctrl+C` the launch while driving | Wheels stop |
| Nothing within 40 cm of the robot: `ros2 topic echo /teleop_collision_state` while holding ↑ | `action_type` stays 0 (no action). If it says stop with nothing around, the lidar is seeing the robot itself: crop it out of `/scan` |
| Put a box 30 cm in front of the lidar, hold ↑ | Wheels don't turn. Hold ↓: they turn backward. (For bench tests where the room is in the way, `teleop_collision_check:=false` turns this off. Never drive on the floor with it off) |
| Camera tab (webcam plugged into the Pi) | Shows **LIVE** and the webcam picture. The launch log says `Camera on: /dev/video0`, or why it's off |

If a wheel turns the wrong way, fix it in the firmware (`forwardLevel` in `drive_config.h`), not in the Pi config. The counts and the drive direction must agree.

## 5. Map the floor

Put it on the floor. In mapping mode, drive slowly by remote control down every corridor, and come back through places you've already been so loops close. Watch the lidar layer fill in. Then save:

```sh
ros2 run hotelbot_slam save_floor_map --floor 1     # -> ~/hotelbot_maps/floor_1/map.{pgm,yaml}
```

Refine the track width now. Spin 10 turns in place by remote control. If odometry reports more than 10, increase `track_width_m` by that ratio, and the other way round.

## 6. Line the map up with the floor plan

This makes the control room's rooms and drawing line up with the robot's map. Stand the robot on three or more spots you can find on both maps. Note each pose from `ros2 topic echo /amcl_pose` (run step 7's launch without the alignment for this). Then:

```sh
ros2 run hotelbot_slam align_maps --landmarks landmarks.yaml \
    --destinations ~/tx26-delivery-bot/software/map/destinations.json \
    --out ~/hotelbot_maps/floor_1/alignment.json
```

The landmarks file format is at the top of [`align_maps.py`](../software/slam/hotelbot_slam/hotelbot_slam/alignment/align_maps.py). To skip this step, navigate on the floor-plan map itself: `map:=~/tx26-delivery-bot/software/map/eng_lg.yaml`, with no alignment. That's coarser, but it works on day one.

## 7. Deliver

```sh
ros2 launch hotelbot_slam robot.launch.py map:=$HOME/hotelbot_maps/floor_1/map.yaml \
    alignment:=$HOME/hotelbot_maps/floor_1/alignment.json \
    esp32_port:=$ESP32_PORT lidar_port:=$LIDAR_PORT laser_x:=<m> laser_yaw:=<rad>
```

In the control room:
1. Click **… lost? set where it is on the map**, then click where it stands and then the way it faces.
2. Press **turn on**.
3. Pick a room and **send**.

**stop** cancels the delivery. **turn off** stops the motors. Taking over on the drive tab also cancels the delivery.

Before demoing near people, measure the stopping distance from 0.5 m/s with **turn off** and with an unplugged USB cable. Make sure the footprint plus the inflation radius in `nav2.yaml` covers it.

## When something's off

| Symptom | Likely cause |
| --- | --- |
| Motors card: "the Pi has no link to the drive ESP32" | Wrong `esp32_port`, or the bench dashboard still has the port (`sudo systemctl stop hotelbot-wheel-bench`) |
| **turn on** refused: wheels still turning | The ESP32 only arms below 8 °/s. Wait for the wheels to stop |
| Motors turn off by themselves, "lost the Pi link" | Something blocked the bridge for 250 ms. Check `top`, and that only one launch is running |
| Robot drawn in the wrong place | Set its position again, or redo the alignment for this map |
| Map smears when turning | The lidar yaw or position is off, or `track_width_m` is off |
| Control room can't connect from GitHub Pages | Browsers block `ws://` from an https page. Use `npm run dev` on a laptop |
| `ldlidar_stl_ros2` not found | Source `~/hotelbot/slam_ws/install/setup.bash` (step 1) |
| Camera tab shows the map view, "no webcam stream" | Read the `Camera off: …` line in the launch log. The webcam may be at another device (`v4l2-ctl --list-devices`, then `camera_device:=/dev/video2`), or the camera packages are missing. Open `http://<pi>:8080/` to see what web_video_server is serving |
| Webcam picture is choppy | It streams 640×480 at 15 fps as JPEG quality 60. Lower `&quality=` with `?camera=<url>` if the Wi-Fi is weak |
