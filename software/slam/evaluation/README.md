# Testing the SLAM system

Two questions, two kinds of test:

1. **Is slam_toolbox itself accurate?** Run it on the standard real-world 2D
   SLAM benchmark (Freiburg datasets) and compare with published results.
2. **Does our setup work for our robot, in our building, when things go wrong?**
   Simulate the robot driving the real ENG floor plan, with realistic sensor
   errors, and measure against ground truth. Then test localization (AMCL) on
   the map SLAM produced, like during deliveries.

Every test runs the robot's real launch files (`mapping.launch.py`,
`localization.launch.py`) and tools (`save_floor_map`, `switch_floor`).
Only the sensors are replaced, by a recording.

## The simulator (`simulator/`)

- **World:** the ENG lower-ground occupancy grid (`software/map/eng_lg.pgm`) is
  the ground truth: the simulated walls *are* that map (`world.py`).
- **Lidar:** 360 beams, 10 Hz, 0.15–12 m, like an RPLIDAR C1 / LD19, with range
  noise, missing beams and optionally lost scans (`world.py`).
- **Robot:** follows a planned route (`routes.py`, A* around walls) with a
  pure-pursuit controller at 0.5 m/s (`robot.py`).
- **Wheel odometry with realistic errors** (`robot.py`): each wheel's size slightly
  wrong, track width slightly wrong, random noise per step, optional slip bursts.
- **People** walking the halls as moving obstacles (`people.py`).
- **Scenarios** (`scenarios.py`): each changes one thing from the baseline. The
  baseline is a 304 m tour of all the destinations, out to the south end and back.
- `make_bag.py` writes everything into a ROS 2 bag exactly like a robot recording,
  plus the ground truth it can never know.

## The metrics (`metrics/`)

| Metric | Plain meaning | Good value |
|---|---|---|
| **Path error, aligned** (ATE RMSE) | How far SLAM's idea of the robot's position is from the truth, on average, after the best overall rotation+shift of the whole map. This is the number that matters for navigation: a map that is merely rotated as a whole works perfectly. | < 0.3 m |
| **Path error, raw** | The same without that alignment. The difference shows how much the whole map ended up rotated. | informational |
| **Final graph error** | The same, for the path after the last loop closure. The saved map is drawn from this one. | < 0.3 m |
| **Drift per 10 m** (RPE) | Error accumulated over every 10 m stretch: how good the short-term tracking is. | < 1% |
| **Map precision** | Of the walls SLAM drew, the share within 20 cm of a real wall. Low = ghost walls. | > 85% |
| **Map recall** | Of the real walls the lidar saw, the share SLAM drew within 20 cm. Low = missing/misplaced walls. | > 80% |
| **Odometry-only error** | The same path error using the wheels alone: what we would have without SLAM. | (shows SLAM's benefit) |
| **CPU, % of one core** | slam_toolbox's CPU use at real driving speed, on this laptop (AMD Ryzen AI 9 365). A Pi 4 core is roughly 3–4× slower. | |
| **Relation error** (datasets) | Kümmerle et al. 2009: error in reproducing hand-checked relative motions between scan pairs, translation and rotation separately. Comparable to their published tables. | close to the published graph-SLAM numbers |
| **AMCL error** | During a separate delivery drive on the saved map: how far AMCL's position is from the truth (mean, 95th percentile, worst), and how long it is more than 0.3 m off. | mean < 0.15 m |

## Running the tests

Everything runs on Linux with ROS 2 Jazzy (we used WSL2 Ubuntu 24.04 with the
RoboStack conda packages). With `hotelbot_slam` built and sourced, from this folder:

```bash
python -m simulator.make_bag baseline people bad_odometry wheel_slip noisy_lidar \
       fast lidar_backwards worst_case baseline_seed1 baseline_seed2 delivery_run
bash datasets/fetch.sh && for d in intel aces mit-csail fr079; do
  python -m datasets.carmen_to_bag ~/hotelslam_runs/datasets/$d.clf --out ~/hotelslam_runs/bags/$d; done

python run_matrix.py config            # which settings to use
python run_matrix.py config_matching   # the wider matching window on hard scenarios
python run_matrix.py final             # every scenario with the shipped mapping.yaml
python run_matrix.py speed             # does fast replay change results?
python run_matrix.py datasets          # literature comparison (every scan a node)
python run_matrix.py datasets_robot_config   # the datasets with the robot's settings
python run_localization.py ...         # AMCL on a saved map; see the file's docstring
python summarize.py --plots            # → results/results.md and results/plots/
python -m pytest -q tests              # checks on the harness itself
```

One run takes about 3 minutes (bags replay at 4× speed); runs in parallel are
isolated with `ROS_DOMAIN_ID`.

**To watch SLAM work** (RViz window: map being drawn, current lidar scan in red,
pose graph and loop closures), replay any scenario or a real robot recording:

```bash
bash watch.sh ~/hotelslam_runs/bags/baseline 4     # 4 = playback speed
bash watch.sh ~/hotelslam_runs/bags/wheel_slip 4   # watch drift, then a loop closure snap it back
```

The same view works live on the robot: on a laptop on the robot's network, run
`rviz2 -d $(ros2 pkg prefix hotelbot_slam)/share/hotelbot_slam/config/slam.rviz`.
It also has RViz's "2D Pose Estimate" and "Nav2 Goal" tools. On WSL, if the
RViz window never appears, run `wsl --shutdown` in PowerShell and try again.

## Results

All tables: [results/results.md](results/results.md). One picture per scenario: [results/plots/](results/plots/).
Simulated runs were repeated 2–3 times because slam_toolbox is not deterministic
(it skips different scans depending on timing), and we report "mean (worst)".

### 1. Our building, normal conditions: works well

With the final `mapping.yaml` (baseline, 3 different random worlds × 2 runs):

| | value |
|---|---|
| robot position error during mapping (aligned) | **0.14–0.16 m** (worst 0.19 m) |
| final map position error | **0.13 m** |
| map walls within 20 cm of a real wall (precision) | **~90%** |
| real walls drawn within 20 cm (recall) | **~86%** |
| wheel odometry alone, same drive | 62–71 m (so SLAM matters) |

![baseline](results/plots/baseline.png)

### 2. Localization during deliveries: works well

AMCL on a map built by SLAM, on a different 320 m drive, started at the true pose,
0.3 m / 5° off, and 1 m / 15° off:

| | value |
|---|---|
| mean position error | **0.16 m** in all three cases |
| 95% of the time within | **0.30–0.32 m** |
| time to lock on from a 1 m / 15° wrong start | **8 s** |
| heading error | ~1.1° |

The 0.16 m equals the map's own error: AMCL tracks the robot on the map almost
perfectly, and what remains is that the map itself is slightly bent. The test
used our real `localization.launch.py` and `switch_floor` tool.

### 3. Robustness: what it handles and what it doesn't

| Scenario | Result | Verdict |
|---|---|---|
| 25 people walking around | 0.09 m, 95% map precision | ✅ people do not end up in the map |
| lidar mounted backwards | 0.14 m | ✅ just set `laser_yaw:=3.14159` |
| noisy lidar (5 cm noise, 20% beams + 10% scans lost) | 0.12 m | ✅ |
| driving at 1.0 m/s | 0.58 m live, 0.23 m final map | ⚠️ drive mapping runs at ≤ 0.5 m/s |
| uncalibrated wheels (3% size, 8% track width) | 0.62 m live, 0.43 m final, 66% precision | ⚠️ calibrate `robot.yaml` |
| wheel slip every ~5 s | 0.84 m live (up to ~5 m in the long corridor), 0.20 m final | ⚠️ loop closure repairs it on the way back |
| all of the above at once | fails (7.5 m) | ❌ known limit |

**The one real risk is wheel odometry.** In the 134 m corridor the lidar sees the same thing for
long stretches, so SLAM leans on the wheels; with slip or bad calibration the live
position drifts until the robot gets back somewhere it recognises and a loop
closes (visible as a sudden drop in the error plot, e.g. `results/plots/wheel_slip.png`).
What to do: calibrate the wheels (see `config/robot.yaml`), map at walking pace,
and close loops often (drive back through corridors you have already mapped instead of one long out-and-back).

### 4. Choosing the settings

| Config (baseline) | position error | map precision | worst case |
|---|---|---|---|
| slam_toolbox defaults | 0.27 m | 82% | broken (16 m) |
| ours, first version (nodes every 0.3 m) | 0.15 m | 91% | broken in 1 of 2 runs |
| + searching farther for loop closures (6 m) | 0.57–2.4 m | ~50% | (false loop closures: rejected) |
| **+ wider scan-matching window (final)** | **0.11–0.16 m** | **90–96%** | still fails when everything goes wrong at once |

The wider scan-matching window (`correlation_search_space_dimension: 1.0`) costs
~1.6× CPU but absorbs odometry jumps: on the real Freiburg 079 recording, which is
known for odometry jumps, it turned a broken map (2.8–9.9 m error) into a usable one (0.15 m median).

### 5. Real recorded data (Freiburg benchmark)

slam_toolbox on the standard datasets, scored with Kümmerle et al.'s relation
metric (median error, final graph; full tables in results.md):

With our final robot settings (wider matching window, max range 25 m for these
older long-range scanners). Ours: mean (median); published values are means.

| dataset | ours: translation | ours: rotation | published graph SLAM | published particle filter |
|---|---|---|---|---|
| Intel | 4.7 cm (2.3) | 0.54° (0.38) | 3.1 cm / 1.3° | 7.0 cm / 3.0° |
| ACES | 4.2 cm (3.3) | 0.45° (0.34) | 4.4 cm / 0.4° | 6.0 cm / 1.2° |
| MIT CSAIL | 8.9 cm (6.5) | 0.93° (0.84) | 0.4 cm / 0.05° | 4.9 cm / 0.6° |
| Freiburg 079 | 40.6 cm (14.6) | 13.0° (4.1) | 5.6 cm / 0.6° | 6.1 cm / 0.6° |

On Intel and ACES, slam_toolbox with our settings is as accurate as the published
graph-SLAM results (which were optimised offline). MIT CSAIL is fine (map clean,
a few centimetres). Freiburg 079, known for odometry jumps, is the hardest: usable
but clearly worse, and with the default matching window it broke completely
(2.8–9.9 m). Bad odometry is the weak spot, the same lesson as in simulation.

Caveat: these scores use only relations whose two scans both became graph nodes
(30–80 per dataset with these settings), so they are indicative rather than exact.

### 6. CPU

slam_toolbox used ~16% of one laptop core (AMD Ryzen AI 9 365) at real speed with
the final settings. A Raspberry Pi 4 core is roughly 3–4× slower, so expect about
half of one Pi core: fine, but keep other heavy work (e.g. the camera detector) off it while mapping.

### Things we learned about testing SLAM (and fixed)

- Replaying at 4× gives the same accuracy as real time (checked: `speed` experiment).
- Parallel runs must use different `ROS_DOMAIN_ID`s or they hear each other.
- If the recording starts before slam_toolbox is active, the first seconds are lost and
  the whole map ends up rotated by whatever the odometry drifted meanwhile. Harmless
  for navigation, but on the robot: **wait for the first map before driving**.
- Scoring against hand-checked relations needs a pose for every scored scan;
  slam_toolbox (async) skips scans under load, so we score relations between graph nodes.
