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
   ESP32 wheel speeds          360° lidar (/scan)
          │                          │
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
`map → odom → base_link → laser`.
- `odom → base_link` comes from the wheels (step ①). It is smooth but drifts.
- `map → odom` comes from SLAM or AMCL (steps ② and ③). It is the correction that removes the drift.
- `base_link → laser` is where the lidar is bolted on the robot (a launch argument).

## Folder layout

```
software/slam/
├── README.md                     ← you are here
├── docs/research.md              why we chose this design, with sources
├── hotelbot_slam/                the ROS 2 package that runs on the robot
│   ├── config/
│   │   ├── robot.yaml            wheel size, track width, serial port  (MEASURE THESE)
│   │   ├── mapping.yaml          slam_toolbox settings, each explained
│   │   ├── localization.yaml     map server + AMCL settings
│   │   └── building.yaml         floors and elevator door positions
│   ├── launch/
│   │   ├── mapping.launch.py     odometry + lidar mount + slam_toolbox
│   │   └── localization.launch.py  odometry + lidar mount + map server + AMCL
│   ├── hotelbot_slam/
│   │   ├── geometry.py           2D pose math used everywhere (compose, between, map fitting)
│   │   ├── odometry/             ① wheel speeds → robot motion
│   │   │   ├── kinematics.py         the differential-drive math
│   │   │   ├── esp32_telemetry.py    parse the ESP32's serial output
│   │   │   └── wheel_odometry_node.py  ROS node publishing /odom and odom→base_link
│   │   ├── mapping/              ② building maps
│   │   │   └── save_floor_map.py     save the current map as floor N
│   │   ├── localization/         ③ using maps during deliveries
│   │   │   └── floor_switcher.py     load another floor's map after the elevator
│   │   ├── alignment/            ④ SLAM map ⇄ floor plan
│   │   │   └── align_maps.py         fit the two maps from a few landmarks
│   │   ├── launch_helpers.py     pieces shared by the two launch files
│   │   └── ros_utils.py          small ROS service helper
│   └── test/                     unit tests (pytest), no robot needed
└── evaluation/                   how we know it works (runs on a laptop, not the robot)
    ├── README.md                 what we test, how, and what the numbers mean
    ├── simulator/                a simulated robot driving the real ENG floor plan
    ├── datasets/                 the standard Freiburg 2D SLAM benchmark logs
    ├── metrics/                  trajectory error and map accuracy
    └── results/                  the test report and plots
```

## Using it on the robot

**One-time setup** (on the Pi, Ubuntu 24.04 + ROS 2 Jazzy):
```bash
sudo apt install ros-jazzy-slam-toolbox ros-jazzy-nav2-amcl ros-jazzy-nav2-map-server \
                 ros-jazzy-nav2-lifecycle-manager python3-serial
mkdir -p ~/ws/src && ln -s <repo>/software/slam/hotelbot_slam ~/ws/src/
cd ~/ws && colcon build && source install/setup.bash
```
Then edit `config/robot.yaml` (wheel diameter, track width, serial port) and start the lidar's
ROS driver so it publishes `/scan` with `frame_id: laser`. The lidar model is not
decided yet; RPLIDAR uses `rplidar_ros`, LD19/LD06 uses `ldlidar_stl_ros2`.

**1. Map each floor** (about 15 minutes per floor):
```bash
ros2 launch hotelbot_slam mapping.launch.py laser_x:=0.15   # where the lidar sits, m ahead of the axle
# wait until the first map appears in RViz (/map) before moving: scans that
# arrive before slam_toolbox is active are lost.
# drive slowly (≤ 0.5 m/s) down every corridor, come back through places you
# already visited so loops close, then:
ros2 run hotelbot_slam save_floor_map --floor 1
```
Watch the map build in RViz (`/map`). If a corridor looks doubled or bent, drive
back through it slowly; loop closure usually fixes it. The map's orientation is
fixed by the robot's heading when mapping starts, so it may come out tilted
relative to the floor plan. That is harmless: step 2 lines it up.

**2. Line the map up with the floor plan** (so `destinations.json` works):
stand the robot on 3+ recognisable spots, note `/amcl_pose`, list them in a
landmarks file and run `ros2 run hotelbot_slam align_maps ...` (instructions are
at the top of `alignment/align_maps.py`).

**3. Deliveries:**
```bash
ros2 launch hotelbot_slam localization.launch.py map:=$HOME/hotelbot_maps/floor_1/map.yaml laser_x:=0.15
ros2 run hotelbot_slam switch_floor --floor 1 --building <path>/building.yaml   # also after each elevator ride
```

**For the web app** (`RosbridgeRobotClient`): the map is on `/map`, the robot pose
on `/amcl_pose`, and the transform `map → base_link` is available on `/tf`.

## Before the hackathon: things only the real robot can tell us

1. **Wheel diameter and track width** (`robot.yaml`). Odometry quality matters: see the
   `bad_odometry` results. Measure both as described in the file.
2. **Lidar model and usable range** → `max_laser_range` in `mapping.yaml` and
   `laser_max_range` in `localization.yaml`.
3. **Where the lidar is mounted** → the `laser_x`, `laser_y`, `laser_yaw` launch arguments.
4. **The ESP32 telemetry**: the odometry node reads the existing `log on` CSV
   output of [the drive firmware](../../hardware/firmware/drive-controller). Calibrate
   its Hall inputs first, or it reports 0 RPM. If the firmware switches to the planned signed Hall-count message,
   only `odometry/esp32_telemetry.py` changes.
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
