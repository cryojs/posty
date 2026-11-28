# How the hardware and software connect

This is the map of every link in Posty Bot, from the web page down to the wheels. For each link it lists the code on both sides and whether that link works today.

```
 Browser: control room             software/frontend
    │  rosbridge websocket (ws://<pi>:9090)                         [stub]
    ▼
 Raspberry Pi 4B, ROS 2 Jazzy      software/slam/hotelbot_slam
    ├─ /scan ◄── USB ── 360° lidar  (driver depends on the model)    [lidar not chosen]
    ├─ slam_toolbox / AMCL ──► /map, /amcl_pose, map→odom
    ├─ wheel_odometry ──► /odom, odom→base_link
    │     ▲  'log on' CSV, 115200 baud
    │     │  USB serial (/dev/ttyUSB0 on the DevKit V1)                [works]
    │     ▼  motion commands from the Pi                             [missing]
 ESP32 drive controller            hardware/firmware/drive-controller
    │  also serves a phone joystick over Wi-Fi: SSID HotelBot, http://192.168.4.1/
    ├─ PWM + Rotation ──► 2 × ZS-X11H V2 ──► 2 × hoverboard hub motors
    └─ Hall C ◄────────── one Hall tap per motor (through a 3.3 V buffer)
 Mechanics                         hardware/models/motor-mount
    165 mm wheels, 460 mm track; the axle clamps hold the motors to the deck
```

## Every link

| Link | Hardware side | Software side | Status |
| --- | --- | --- | --- |
| Wheel speeds, ESP32 → Pi | `Serial.printf` telemetry in [`main.cpp`](../hardware/firmware/drive-controller/src/main.cpp) (`serviceSerial`) | [`esp32_telemetry.py`](../software/slam/hotelbot_slam/hotelbot_slam/odometry/esp32_telemetry.py) parses it, [`wheel_odometry_node.py`](../software/slam/hotelbot_slam/hotelbot_slam/odometry/wheel_odometry_node.py) publishes `/odom` | Works. Checked by [`test_hardware_contract.py`](../software/slam/hotelbot_slam/test/test_hardware_contract.py) |
| Motion commands, Pi → ESP32 | The firmware takes motion only from the Wi-Fi joystick page and from USB `bench start` steps (one wheel, ≤ 40 RPM, ≤ 4 s) | Nothing subscribes to `/cmd_vel` yet | **Missing.** See [gaps](#gaps) |
| Wheel geometry | [`parameters.json`](../hardware/models/motor-mount/parameters.json): `wheel_diameter` 165, `wheel_center_x` 230 (mm) | [`robot.yaml`](../software/slam/hotelbot_slam/config/robot.yaml): `wheel_diameter_m` 0.165, `track_width_m` 0.46 | Works. Checked by the contract test. Both are CAD values that still need measuring on the robot |
| Lidar → `/scan` | USB lidar on the Pi ([wiring guide](../hardware/models/motor-mount/wiring-guide.html), "Pi peripherals") | `mapping.launch.py` / `localization.launch.py` expect `/scan` with `frame_id: laser` | Model not chosen. RPLIDAR uses `rplidar_ros`, LD19/LD06 uses `ldlidar_stl_ros2` |
| Lidar mount (`base_link → laser`) | Not in the CAD yet | `laser_x`, `laser_y`, `laser_yaw` launch arguments | Measure once the lidar is bolted on |
| Map and pose → web page | — | `/map`, `/amcl_pose`, `/tf` from the SLAM stack; [`RosbridgeRobotClient.ts`](../software/frontend/src/robot/RosbridgeRobotClient.ts) documents the topic mapping | Stub. The control room runs on the simulator (`VITE_ROBOT_MODE=sim`) |
| Goals → Nav2 | — | `/navigate_to_pose` action (planned in the rosbridge client) | Nav2 not set up yet |
| Battery → `/battery_state` | Hoverboard pack and BMS. Nothing measures it ([system diagram](../hardware/models/motor-mount/system-diagram.html), Power tab) | The dashboard shows a battery level | No sensor yet |
| Camera → dashboard | Optional camera ("Coral + camera" in the system diagram) | `CameraFeed` takes a `web_video_server` MJPEG URL | Optional, not wired |
| Floor detection | Optional BMP390 barometer on the Pi's I²C pins 1, 3, 5 and 6, address 0x77 | `switch_floor` is run by hand after each elevator ride | Not used by software yet |
| Speech | USB mic and a speaker on the Pi's 3.5 mm jack (Vosk + Piper) | — | Not started |

## The serial link

The Pi opens the drive ESP32's USB serial port at **115200 baud**. Lines end in `\n`. The odometry node owns the port and sends one command, `log on`. The firmware then prints this every 100 ms:

```
ms,l_target_rpm,l_measured_rpm,l_pwm,r_target_rpm,r_measured_rpm,r_pwm
123456,30.0,29.4,18,30.0,30.1,19
```

`ms` is the ESP32's clock. Measured RPM takes its sign from the direction output the firmware is driving. Every other line on the port (status text, `PID,...` lines, `BENCH ...` replies) is skipped by the parser.

The firmware's other USB commands are listed by `help`: `show`, `ppr`, `pid`, `save`, `log pid`, `log off`, `bench ...` and `eduroam ...`. They are for calibration and bench tests with the tools in [`hardware/tools/`](../hardware/tools). Those tools need the same port, so stop the odometry node before you use them.

The odometry is only right once the Hall inputs are calibrated (`ppr l|r`, then `save`). Each wheel reports 0 RPM until it has a pulses-per-revolution value, and motion stays disabled until both do. See [Calibrate the Hall inputs](../hardware/firmware/drive-controller/README.md#calibrate-the-hall-inputs).

## Two ESP32 boards

The hardware docs cover two boards. Use the one the firmware is built for.

| | ESP32 DevKit V1 (classic, 30-pin) | Waveshare ESP32-S3-Zero |
| --- | --- | --- |
| Firmware | `drive-controller` builds for it (`env:esp32dev`) | Planned. Only `motor-sweep` and `pin-monitor` build for it today |
| Port on the Pi | `/dev/ttyUSB0` (CP2102 USB-UART) | `/dev/ttyACM0` (native USB). Set `serial_port` in `robot.yaml` |
| Left PWM / direction / Hall | GPIO15 / GPIO4 / GPIO22 (Hall C only) | GPIO4 / GPIO6 / GPIO8, 10, 11 (Hall A, B, C) |
| Right PWM / direction / Hall | GPIO16 / GPIO23 / GPIO18 (Hall C only) | GPIO5 / GPIO7 / GPIO9, 12, 13 |
| Wiring | [devkit-v1-wiring.html](../hardware/models/motor-mount/devkit-v1-wiring.html) | [wiring-guide.html](../hardware/models/motor-mount/wiring-guide.html), [full-wiring.html](../hardware/models/motor-mount/full-wiring.html) |

The pins are set in [`config.h`](../hardware/firmware/drive-controller/src/config.h).

## Speed limits

Wheel RPM and robot speed convert as `m/s = RPM × π × 0.165 / 60`, so 1 m/s is about 116 RPM.

| Where | Limit | As robot speed |
| --- | --- | --- |
| Firmware maximum (`kMaxWheelRpm`) | 240 RPM | 2.07 m/s |
| Joystick starting limit | 40 RPM | 0.35 m/s |
| Firmware Hall-override cap | 40 RPM | 0.35 m/s |
| SLAM mapping drive (slam README) | — | ≤ 0.5 m/s, about 58 RPM |
| Simulator cruise speed (`SimRobotClient`) | — | 0.6 m/s, about 69 RPM |

The firmware also caps PWM at 55 % duty while it is being tuned, so the top speed under load is lower than 240 RPM.

## Safety behaviour a Pi driver must respect

These rules live in the firmware. A ROS motion driver has to work with them, not around them.

- Throttle is cut 350 ms after the last fresh motion command, so the Pi must stream commands.
- Reversing a wheel coasts it first. The direction only changes after PWM has been off for 100 ms and the wheel is at or below 50 RPM.
- If a wheel gets PWM for 1.5 s with no Hall pulses, both wheels stop and stay stopped until the fault is cleared.
- Motion is disabled until both wheels are calibrated (`ppr`).

## Gaps

These are the links that do not exist yet, in the order the robot needs them.

1. **Pi → ESP32 motion commands.** Nav2 publishes `/cmd_vel`, but the firmware only accepts motion from the Wi-Fi page or the USB bench test. The [system diagram](../hardware/models/motor-mount/system-diagram.html) proposes `set_wheel_speeds(left_deg_s, right_deg_s)` and `move_wheels(left_deg, right_deg, max_deg_s)` over USB. The ROS side belongs in `wheel_odometry_node.py`, because that node already owns the serial port. It would turn `/cmd_vel` into wheel speeds with the same geometry in `kinematics.py`.
2. **Signed Hall counts for odometry.** The planned firmware message. Only `esp32_telemetry.py` changes when it lands.
3. **Lidar choice**, then its driver, range (`max_laser_range` in `mapping.yaml`, `laser_max_range` in `localization.yaml`) and mount offsets.
4. **rosbridge client** in the web app, then Nav2.
5. Battery sensing, the camera stream, barometer-based floor detection and speech.
