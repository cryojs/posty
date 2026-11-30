# How the hardware and software connect

This is the map of every link in Posty, from the web page down to the wheels: the code on both sides of each link and whether it works yet. [bringup.md](bringup.md) is the step-by-step for getting the real robot running.

```
 Browser: control room              software/frontend
    │  rosbridge websocket  ws://<pi>:9090
    ▼
 Raspberry Pi 4B · Ubuntu 24.04 · ROS 2 Jazzy        software/slam/hotelbot_slam  (robot.launch.py)
    ├─ rosbridge_server ◄──► web_bridge     /web/pose, /web/scan, /web/alignment
    ├─ Nav2 (navigate)  or  slam_toolbox (mapping)
    │     planner ─► controller ─► velocity smoother ─► /cmd_vel ─┐
    │                                    web app ─► /cmd_vel_teleop ─┤
    ├─ AMCL ◄── /scan ◄── scan normalizer ◄── LD19 driver ◄── USB ── LD19 lidar
    └─ esp32_bridge ──► /odom, odom→base_link, drive/state ◄───────┘
          │  USB serial, protocol v1 (newline-delimited JSON, 115200)
          ▼
 ESP32 DevKit V1 · pi-drive-controller firmware      hardware/firmware/pi-drive-controller
    ├─ PWM + Rotation ──► 2 × ZS-X11H V2 ──► 2 × hoverboard hub motors
    └─ Hall A/B/C ◄────── 3.3 V buffers ◄── each motor's Hall harness
 Mechanics                                            hardware/models/motor-mount
    165 mm wheels, 460 mm track, 450 × 350 mm deck
```

## Every link

| Link | Hardware side | Software side | Status |
| --- | --- | --- | --- |
| Pi ⇄ ESP32 drive link | [`pi-drive-controller`](../hardware/firmware/pi-drive-controller) (`protocol.cpp`, `wire.cpp`) | [`drive/protocol_v1.py`](../software/slam/hotelbot_slam/hotelbot_slam/drive/protocol_v1.py), [`drive/bridge.py`](../software/slam/hotelbot_slam/hotelbot_slam/drive/bridge.py), [`esp32_bridge_node.py`](../software/slam/hotelbot_slam/hotelbot_slam/drive/esp32_bridge_node.py) | Built and tested against the firmware's own protocol code. Not yet run on the robot |
| Wheel odometry | Signed cumulative Hall counts in every `state` message | [`odometry/encoder_odometry.py`](../software/slam/hotelbot_slam/hotelbot_slam/odometry/encoder_odometry.py) → `/odom`, `odom → base_link` | Built and tested. Uses the same rules as Olivier's Pi odometry |
| Velocity → dashboard | Same Hall counts | [`odometry/velocity.py`](../software/slam/hotelbot_slam/hotelbot_slam/odometry/velocity.py) in `esp32_bridge` → `/web/velocity` (JSON, 10 Hz) over rosbridge → the control room's **Motion** panel. See [velocity.md](velocity.md) | Unit-tested. The panel works in `/demo` and against the fake robot. Not yet on the robot |
| Wheel geometry | [`parameters.json`](../hardware/models/motor-mount/parameters.json) (CAD), [`drive_config.h`](../hardware/firmware/pi-drive-controller/src/drive_config.h) (90 transitions per turn) | [`robot.yaml`](../software/slam/hotelbot_slam/config/robot.yaml) | CAD values. Measure on the robot |
| Lidar → `/scan` | LD19 on USB | `robot.launch.py lidar:=ld19` runs the vendor driver and HotelBot's [scan normalizer](../hardware/firmware/raspberry-pi/slam/scan_normalizer.py) (450 fixed bins) | Olivier has live scans on the Pi |
| Lidar mount `base_link → base_laser` | Not in the CAD yet | `laser_x`, `laser_y`, `laser_yaw` launch arguments | Measure once it's bolted on |
| Robot footprint | Deck and wheel positions from the CAD | `footprint` in [`nav2.yaml`](../software/slam/hotelbot_slam/config/nav2.yaml) | Assumes the axle is mid-deck. Measure |
| Mapping | — | slam_toolbox, `robot.launch.py mode:=mapping` | Olivier saved a first LD19 map |
| Deliveries | — | AMCL + Nav2, `robot.launch.py map:=…` | Drove itself to its destinations on ENG LG at the Terminal Hacks demo (Nov 28, 2026) |
| Floor plan ⇄ robot map | — | [`align_maps`](../software/slam/hotelbot_slam/hotelbot_slam/alignment/align_maps.py) → `alignment:=` → `/web/alignment` | Works. Run it once per saved map |
| Control room ⇄ robot | — | [`RosbridgeRobotClient.ts`](../software/frontend/src/robot/RosbridgeRobotClient.ts) over rosbridge | Tested against a fake rosbridge ([`fake_rosbridge.py`](../software/frontend/tools/fake_rosbridge.py)) |
| Voice (VoiceOS) → robot and control room | — | [`software/voice`](../software/voice) runs VoiceOS's tools over rosbridge (Nav2 goals, `/drive/stop`) and reports each command and reply on `/web/voice`. The control room shows them: a "heard" banner over the map, a voice tab and logbook entries. While VoiceOS runs it, `/web/voiceos` heartbeats turn the VoiceOS dot in the voice tab green | Works in VoiceOS on Windows against the fake robot. Not yet on the robot |
| Control room → voice (what's on screen) | — | The control room publishes `/web/context` (std_msgs/String, JSON, floor-plan meters) about once a second: the mouse on the map, the trip picked by clicking, the open tab. `software/voice` uses it for "go there", "send it" and "what am I pointing at", and its VoiceOS transcript hook passes it to VoiceOS's agent | Tested against the fake robot. The hook's wire names follow the VoiceOS docs (`voiceos_hook_*` tools) but aren't confirmed in VoiceOS yet |
| Talk box and microphone in the control room | — | The voice tab runs the same tools from the browser on any robot (sim or live): a chat thread with one bar to talk (mic, or hold **V**; Web Speech API, Chrome/Edge/Safari) or type. Replies are read aloud | Works in Chrome on the simulator and the fake robot |
| Remote control | — | Control room drive tab → `/cmd_vel_teleop` → `collision_monitor_teleop` (lidar check) → `esp32_bridge` | Works in the simulator and against the fake robot |
| Collision checking | LD19 `/scan` | Nav2 Collision Monitor in front of `esp32_bridge`, for remote control and for Nav2: slows down near obstacles, stops 15 cm short, stops if the lidar goes quiet. The control room shows why (`/teleop_collision_state`, `/nav_collision_state`) | Tested against the mock ESP32 and a pretend wall. The reason line works in `/demo` and against the fake robot. Not yet on the robot |
| Camera → dashboard | USB webcam on the Pi | `robot.launch.py` starts `v4l2_camera` + `web_video_server` when a webcam is at `/dev/video0` (`camera:=auto`); the control room's camera tab and the standalone [`camera-feed`](../software/frontend/src/camera-feed) component find `http://<pi>:8080/stream?topic=/image_raw` by itself. Without ROS, [`software/camera/stream_camera.py`](../software/camera/stream_camera.py) serves the same addresses, and the Pi's Remote control page (`bench_web.py`) shows it above the joystick | Tested against a fake stream. Not yet with the Logitech (Zeiss Tessar) webcam on the Pi |
| Battery → dashboard | Hoverboard pack and BMS. Nothing measures it | The control room shows `/battery_state` if anything publishes it | No sensor |
| Floor detection | Optional BMP390 on the Pi's I²C pins 1, 3, 5 and 6, address 0x77 | `switch_floor` is run by hand after each elevator ride | Not used by software yet |
| Speech | USB mic and a speaker on the Pi's 3.5 mm jack | — | Not started |

## The drive link: protocol v1

The full contract is in the [firmware README](../hardware/firmware/pi-drive-controller/README.md#serial-v1). Here's what the Pi bridge does with it:

1. **Handshake.** `hello` with a fresh session ID. The ESP32 replies `hello_ack` with its boot ID and wheel speed limit, then sends `state` every 40 ms.
2. **Arm only when a person asks.** The motors start disarmed. The control room's **turn on** button calls the `drive/arm` service, and the bridge sends `arm`. The ESP32 refuses unless the wheels are calibrated, fault-free and still.
3. **Stream.** While armed, the bridge sends `set_wheel_speeds` 25 times a second, in °/s per wheel. Both command sources are collision-checked first: remote control arrives on `/cmd_vel_teleop_safe` and Nav2 on `/cmd_vel`. Remote control wins while it is fresh. A source that goes quiet for 0.5 s counts as zero, so the bridge streams zeros and the link stays up.
4. **Anything unexpected disarms.** The ESP32 cuts throttle 250 ms after the last command and latches `link_timeout`, and it disarms on any wheel fault. The bridge disarms when feedback goes stale, when the port drops, or on `drive/stop`. Nothing re-arms by itself. After a reconnect or a latched fault, the next **turn on** starts a fresh session first.

`esp32_bridge` is the only program that may open the ESP32's port. Olivier's bench dashboard (`hotelbot-wheel-bench` service) and CLI also open it, so stop them first.

### What keeps the two sides in step

- [`test_hardware_contract.py`](../software/slam/hotelbot_slam/test/test_hardware_contract.py) reads the firmware sources and checks:
  - the frame limit, watchdog, state period and baud rate
  - the message, field, fault and error names
  - the tick counts and wheel geometry
- [`test_drive_bridge.py`](../software/slam/hotelbot_slam/test/test_drive_bridge.py) runs each scenario twice: once against a Python mock, and once against the firmware's real `protocol.cpp` and `wire.cpp` compiled for the PC ([`firmware_host/harness.cpp`](../software/slam/hotelbot_slam/test/firmware_host/harness.cpp)). The scenarios cover:
  - arm, drive, stop
  - unplug, then reconnect and re-arm
  - an uncalibrated board
  - an ESP32 reboot

## Two firmwares, one board

| | `pi-drive-controller` | `drive-controller` |
| --- | --- | --- |
| Driven by | the Pi over USB (protocol v1) | a phone over Wi-Fi (joystick page) |
| Hall sensing | A, B and C per wheel, signed counts | C only, speed magnitude |
| Use it for | everything with ROS: mapping, deliveries, remote control from the control room | quick driving and PID tuning without the Pi |

They are separate builds for the same ESP32. Flash `pi-drive-controller` for the robot stack.

## Pins

From the [pi-drive-controller README](../hardware/firmware/pi-drive-controller/README.md). The DevKit V1 is the board on the robot today. The S3-Zero needs its calibration filled in before it will arm.

| Signal | DevKit left | DevKit right | S3 left | S3 right |
| --- | ---: | ---: | ---: | ---: |
| PWM | 15 | 16 | 4 | 5 |
| Rotation via ground switch | 23 | 4 | 6 | 7 |
| Hall A via 3.3 V buffer | 19 | 17 | 8 | 9 |
| Hall B via 3.3 V buffer | 21 | 5 | 10 | 12 |
| Hall C via 3.3 V buffer | 22 | 18 | 11 | 13 |

The DevKit shows up on the Pi as `/dev/ttyUSB*` (CP2102), and the S3 as `/dev/ttyACM*`. The DevKit and the LD19's adapter can share a CP2102 serial number, so use the physical `/dev/serial/by-path/` names for `esp32_port:=` and `lidar_port:=`.

## Speed limits

`1 m/s` is about 116 RPM, or 694 °/s, on 165 mm wheels.

| Where | Limit |
| --- | --- |
| Firmware wheel limit (`kMaxWheelRpm`) | 200 RPM = 1200 °/s ≈ 1.7 m/s |
| Firmware PWM cap (`kMaxPwmDuty`) | 35 % duty, so the real top speed is lower |
| Nav2 and `esp32_bridge` (`max_linear_mps`) | 0.5 m/s, 1.5 rad/s |
| Remote control (`teleop_max_linear_mps`) | 0.35 m/s, 1.2 rad/s; the control room's slow / normal are 0.15 and 0.3 m/s |
| SLAM mapping drive | walking pace, ≤ 0.5 m/s |

## Frames

`map → odom → base_link → base_laser`. `base_link` is the drive axle midpoint, with x forward and y left.
- **`odom → base_link`:** `esp32_bridge` publishes it from wheel counts.
- **`map → odom`:** slam_toolbox publishes it while mapping, and AMCL during deliveries.
- **`base_link → base_laser`:** a static transform from the `laser_*` launch arguments.

The control room works in floor-plan coordinates. `web_bridge` publishes the plan → map transform from `align_maps`, and the browser converts poses and goals both ways.

## Gaps

In the order the robot needs them:

1. **Measurements:**
   - wheel radius
   - track width
   - where the axle sits on the deck, for the footprint
   - lidar position and heading
2. **Powered bench checks with the wheels lifted:** the pending rows in Olivier's [bench table](../hardware/firmware/raspberry-pi/README.md#powered-tests-with-both-wheels-secured-clear-of-the-ground). Then the same with `esp32_bridge` and the control room's drive tab. See [bringup.md](bringup.md).
3. **Tune deliveries:** the first autonomous deliveries ran at the demo. Measure stopping distance and tune speeds and the footprint with the measurements above.
4. **Collision checking on the real robot:** Nav2's Collision Monitor now sits between both command sources and the bridge ([`collision_monitor.yaml`](../software/slam/hotelbot_slam/config/collision_monitor.yaml)). Check it with the measured footprint, and make sure the lidar doesn't see part of the robot. Remote control keeps its lower speed limits until then.
5. **The rest:**
   - multi-floor trips on the real robot (the simulator already does the elevator flow)
   - speech
   - battery sensing
   - barometer floor detection
