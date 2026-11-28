# SLAM: mapping and localization for the delivery robot

SLAM (Simultaneous Localization And Mapping) is how the robot builds a map of a
floor while working out where it is on that map. Once a floor is mapped, the
robot only needs the second half: **localization**, finding itself on a saved map
during deliveries.

## Which kind of SLAM, and why

We use **2D lidar SLAM with wheel odometry**, not visual SLAM (VSLAM) or
visual-inertial SLAM (VI-SLAM):

| Option | Why not / why |
|---|---|
| VI-SLAM (camera + IMU, e.g. ORB-SLAM3, VINS) | The robot has no IMU. |
| VSLAM (camera only) | The camera is optional, a single camera cannot measure distance (scale) on its own, visual SLAM is heavy for a Raspberry Pi 4, and it produces sparse point maps instead of the occupancy grid that Nav2 and AMCL need. |
| **2D lidar SLAM** | The robot has a 360° lidar. It measures distance directly, works in the dark, fits on a Pi 4 (about half of one core in our tests), and produces exactly the map format the navigation stack uses. Commercial delivery robots (Keenon, Pudu) rely on lidar SLAM, and the TurtleBot 4 runs this exact setup on the same Pi 4 + ROS 2 Jazzy. |

The SLAM engine is **[slam_toolbox](https://github.com/SteveMacenski/slam_toolbox)**, the default SLAM in ROS 2 Nav2.
We did not write our own scan matcher: slam_toolbox is maintained, field-proven
and was the most accurate 2D SLAM in recent ROS 2 comparisons. A home-made one
would be the riskiest part of the robot during a 6-hour hackathon. Our code is
everything around it: odometry, configuration, saving maps per floor, switching
floors, lining maps up with the floor plan, and a test suite that measures how
well the whole thing works. The research behind these choices is in
[docs/research.md](docs/research.md).

## How it works: the pipeline

```
   ESP32 signed Hall counts    360° lidar (/scan)
   (drive/esp32_bridge)              │
          ▼                          │
 ① odometry/  ─ odom→base_link ─┐    │
   "how far did the wheels      │    │
    say we moved?"              ▼    ▼
                         ② mapping/  slam_toolbox ──► map.pgm/yaml per floor
                           scan matching: line each scan up with the last ones
                           loop closure: recognise places seen before, fix drift
                                        │
                                        ▼ saved floor maps
                         ③ localization/  AMCL ──► "robot is at (x, y, θ) on floor N"
                           used during deliveries; switch_floor after the elevator
                                        │
                         ④ alignment/   SLAM map ⇄ floor-plan coordinates,
                           so the named rooms in software/map/destinations.json still work
```

**Transforms.** ROS describes "where things are" as a chain of coordinate frames:
`map → odom → base_link → base_laser`.
- `odom → base_link` comes from the wheels (step ①, published by `esp32_bridge`). It is smooth but drifts.
- `map → odom` comes from SLAM or AMCL (steps ② and ③). It is the correction that removes the drift.
- `base_link → base_laser` is where the lidar is bolted on the robot (launch arguments).

## Folder layout

```
software/slam/
├── README.md                     ← you are here
├── docs/research.md              why we chose this design, with sources
├── hotelbot_slam/                the ROS 2 package that runs on the robot
│   ├── config/
│   │   ├── robot.yaml            ESP32 port, wheel geometry, speed limits  (MEASURE THESE)
│   │   ├── mapping.yaml          slam_toolbox settings, each explained
│   │   ├── localization.yaml     map server + AMCL settings
│   │   ├── nav2.yaml             Nav2: planner, controller, costmaps, robot footprint
│   │   └── building.yaml         floors and elevator door positions
│   ├── launch/
│   │   ├── robot.launch.py       everything on the robot: ESP32, LD19, mapping or deliveries, rosbridge
│   │   ├── mapping.launch.py     ESP32 bridge + lidar mount + slam_toolbox
│   │   ├── localization.launch.py  ESP32 bridge + lidar mount + map server + AMCL
│   │   └── navigation.launch.py  localization + Nav2
│   ├── hotelbot_slam/
│   │   ├── geometry.py           2D pose math used everywhere (compose, between, map fitting)
│   │   ├── drive/                the Pi ⇄ drive ESP32 link (USB protocol v1)
│   │   │   ├── protocol_v1.py        the wire format and its limits
│   │   │   ├── bridge.py             handshake, arming rules, wheel speeds from /cmd_vel
│   │   │   ├── esp32_bridge_node.py  ROS node: owns the port, /odom, drive/arm, drive/stop
│   │   │   └── mock_esp32.py         a pretend ESP32 for tests and running without the robot
│   │   ├── odometry/             ① wheel counts → robot motion
│   │   │   ├── kinematics.py         the differential-drive math
│   │   │   └── encoder_odometry.py   signed Hall counts → pose, with baseline resets
│   │   ├── web/                  what the control room reads (web/pose, web/scan, web/alignment)
│   │   ├── mapping/              ② building maps
│   │   │   └── save_floor_map.py     save the current map as floor N
│   │   ├── localization/         ③ using maps during deliveries
│   │   │   └── floor_switcher.py     load another floor's map after the elevator
│   │   ├── alignment/            ④ SLAM map ⇄ floor plan
│   │   │   └── align_maps.py         fit the two maps from a few landmarks
│   │   ├── launch_helpers.py     pieces shared by the launch files
│   │   └── ros_utils.py          small ROS service helper
│   └── test/                     unit tests (pytest), no robot needed; the drive tests also
│                                 compile the firmware's protocol code and run against it
└── evaluation/                   how we know it works (runs on a laptop, not the robot)
    ├── README.md                 what we test, how, and what the numbers mean
    ├── simulator/                a simulated robot driving the real ENG floor plan
    ├── datasets/                 the standard Freiburg 2D SLAM benchmark logs
    ├── metrics/                  trajectory error and map accuracy
    └── results/                  the test report and plots
```

## Using it on the robot

The step-by-step, from a fresh Pi to the first delivery, is in
[docs/bringup.md](../../docs/bringup.md). In short, `robot.launch.py` starts
everything:

```bash
# map a floor, driving by remote control from the control room
ros2 launch hotelbot_slam robot.launch.py mode:=mapping esp32_port:=$ESP32_PORT lidar_port:=$LIDAR_PORT laser_x:=0.15
ros2 run hotelbot_slam save_floor_map --floor 1

# line the map up with the floor plan (instructions at the top of alignment/align_maps.py)
ros2 run hotelbot_slam align_maps --landmarks landmarks.yaml \
    --destinations ../map/destinations.json --out ~/hotelbot_maps/floor_1/alignment.json

# deliveries
ros2 launch hotelbot_slam robot.launch.py map:=$HOME/hotelbot_maps/floor_1/map.yaml \
    alignment:=$HOME/hotelbot_maps/floor_1/alignment.json esp32_port:=$ESP32_PORT lidar_port:=$LIDAR_PORT laser_x:=0.15
ros2 run hotelbot_slam switch_floor --floor 1 --building <path>/building.yaml   # after each elevator ride
```

Wait until the first map appears before moving when mapping: scans that arrive
before slam_toolbox is active are lost. Drive slowly (≤ 0.5 m/s) and come back
through places you already visited so loops close. The map's orientation is
fixed by the robot's heading when mapping starts, so it may come out tilted
relative to the floor plan. That is harmless, because the alignment step lines it up.

The motors start off. The control room's **turn on** button (the `drive/arm`
service) enables them, and stops, faults or a lost link turn them off again.
Without the robot, `ros2 run hotelbot_slam mock_esp32` serves a pretend ESP32
on a pseudo-terminal; pass its path as `esp32_port:=`.

**For the web app** (`RosbridgeRobotClient`): `web_bridge` publishes the robot
pose (`/web/pose`), lidar scans placed on the map (`/web/scan`) and the plan →
map alignment (`/web/alignment`), all as JSON strings. `esp32_bridge` publishes
the motors' state on `/drive/state` and the smoothed velocity on `/web/velocity`
([docs/velocity.md](../../docs/velocity.md)).

## Before the hackathon: things only the real robot can tell us

1. **Wheel radius and track width** (`robot.yaml`). Odometry quality matters: see the
   `bad_odometry` results. Measure both as described in the file.
2. **Where the lidar is mounted** → the `laser_x`, `laser_y`, `laser_yaw` launch arguments,
   and where the axle sits on the deck → `footprint` in `nav2.yaml`.
3. **The LD19's usable range** → `max_laser_range` in `mapping.yaml` and
   `laser_max_range` in `localization.yaml` (12 m now, matching the scan normalizer).
4. **The powered bench checks** in [docs/bringup.md](../../docs/bringup.md#4-bench-test-with-the-wheels-lifted):
   arm, drive, stop, unplug and reconnect, with the wheels lifted.
5. Record one real mapping drive with `ros2 bag record /scan /tf /tf_static` and
   replay it with `evaluation/run_slam.py`. That is the best test we can do before the event.

The full map of how this package connects to the firmware, the lidar and the
web app, including what is still missing, is in [docs/system.md](../../docs/system.md).

## How well it works

See [evaluation/README.md](evaluation/README.md) for the full test report.

In short, on a simulated robot driving the real ENG floor plan, and on standard real-world recordings:

- **Mapping:** the robot's position is known to ~0.15 m during a 300 m mapping drive,
  and ~90% of the drawn walls are within 20 cm of the real ones.
- **Deliveries:** AMCL on the saved map stays within ~0.16 m on average (95% of the
  time within 0.32 m), and recovers from a start pose 1 m / 15° off in about 8 s.
- **Handles:** people walking around, noisy or partly blocked lidar, lidar mounted backwards.
- **Main risk: wheel odometry.** Slip or uncalibrated wheels let the position drift
  in the long corridor until a loop closes. Calibrate the wheels, map at walking pace,
  and drive back through mapped corridors often.
- **CPU:** about half of one Raspberry Pi 4 core while mapping.
