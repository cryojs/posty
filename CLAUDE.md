# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Posty Bot: a delivery robot monorepo. A Raspberry Pi (Ubuntu 24.04, ROS 2 Jazzy) maps a building with an LD19 lidar, localizes with AMCL and drives deliveries with Nav2. An ESP32 runs the wheel-speed loops for two hoverboard hub motors. A web control room and a VoiceOS voice integration talk to the Pi over rosbridge. `docs/system.md` is the authoritative map of every link and its status; `docs/bringup.md` is the robot bring-up checklist.

```
browser (software/frontend) ─┐
voice   (software/voice)    ─┴─ rosbridge ws://<pi>:9090 ─► software/slam/hotelbot_slam (ROS 2 package)
                                                              └─ esp32_bridge ─ USB serial, protocol v1 ─► hardware/firmware/pi-drive-controller
```

- `hardware/` is a **git subtree** of OlivierA-Y/delivery-bot ("HotelBot"). Commands documented under `hardware/` run from `hardware/`; everything else runs from the repo root. Update it with `git subtree pull --prefix=hardware https://github.com/OlivierA-Y/delivery-bot main`.
- `software/map/` holds the ENG lower-ground-floor occupancy grid and `destinations.json` (named rooms in floor-plan/map meters), shared by the robot, the frontend and the voice tools.

## Commands

```sh
# Frontend (React 19 + Vite + R3F + zustand + Tailwind 4)
cd software/frontend && npm ci
npm run dev                 # http://localhost:5173
npm test                    # vitest run
npx vitest run src/lib/astar.test.ts      # single test file
npm run build               # tsc --noEmit + vite build
npm run fake-robot          # tools/fake_rosbridge.py: pretend robot on ws://localhost:9090 + test webcam on :8080 (pip install websockets pillow)
#   then open /control?robot=ws://localhost:9090

# ROS package (rclpy tests need ROS 2 Jazzy; others run anywhere)
cd software/slam/hotelbot_slam && python -m pytest test
python -m pytest test/test_drive_bridge.py -k <name>   # single test

# SLAM evaluation harness
cd software/slam/evaluation && python -m pytest -q tests
python run_matrix.py final  # runs scenarios through the real launch files (needs ROS)

# Voice (stdlib only)
cd software/voice && python -m unittest -v
python posty_voice.py try deliver_to "room b"   # exercise a tool against a running (fake) robot

# Map (numpy + Pillow)
cd software/map && python3 build_map.py && python3 check_map.py 0.20 && python3 render_plan.py

# Firmware
cd hardware && pio run -d firmware/pi-drive-controller -e esp32dev     # default env is waveshare_esp32_s3_zero; the robot uses esp32dev
cd hardware && bash firmware/pi-drive-controller/test/host/run.sh      # protocol tests compiled for the PC (needs c++ and libcjson)
```

On Windows, the repo's READMEs use `py -3` instead of `python3`.

## Cross-component contracts (read before changing either side)

- **Protocol v1** (newline-delimited JSON over USB serial, 115200) is defined in `hardware/firmware/pi-drive-controller/src/protocol.cpp`/`wire.cpp` (spec in that README) and mirrored in `software/slam/hotelbot_slam/hotelbot_slam/drive/protocol_v1.py`.
  - `test/test_hardware_contract.py` parses the firmware sources and CAD (`hardware/models/motor-mount/parameters.json`, `drive_config.h`) and asserts limits, message/field/fault names, tick counts and wheel geometry match the Python side.
  - `test/test_drive_bridge.py` runs every scenario against both `MockEsp32` and the real firmware protocol code compiled via `test/firmware_host/harness.cpp` (see `test/conftest.py`; it skips the firmware variant without a C++ compiler + libcjson). A change on either side should keep both variants passing.
- **Safety rules, which every client must keep:** motors start disarmed. Only a person arms them (control room **turn on** → `drive/arm` service). Any stop, fault, stale feedback or lost link disarms, and nothing re-arms automatically. Voice never arms. Both command sources pass through Nav2's Collision Monitor (`config/collision_monitor.yaml`) before `esp32_bridge`: remote control `/cmd_vel_teleop` → `/cmd_vel_teleop_safe`, and Nav2 `/cmd_vel_smoothed` → `/cmd_vel`. Remote control takes priority while fresh; a source quiet for 0.5 s counts as zero. `esp32_bridge` is the only process allowed to open the ESP32 port.
- **Coordinates:** frames are `map → odom → base_link → base_laser` (`base_link` = axle midpoint, x forward, y left). The frontend and voice work in **floor-plan coordinates**; `align_maps` produces a plan ⇄ map transform that `web_bridge` publishes on `/web/alignment`, and clients convert both ways (`frontend/src/robot/ros/alignment.ts`, `voice/places.py`). `web_bridge` also publishes `/web/pose` and `/web/scan` (scans with the lidar pose attached).
- **Voice ⇄ control room:** `/web/voice` (commands and replies, from `software/voice` or the control room's own talk box), `/web/voiceos` (heartbeat: VoiceOS is running `software/voice`) and `/web/context` (what's on screen: mouse on the map, picked trip; floor-plan meters) are `std_msgs/String` JSON. `/web/context` is built in `frontend/src/robot/context.ts` and read in `voice/context.py`; keep the two in step (the snap distance and pointing timeout too). Voice tools are listed in `voice/posty_voice.py`, `voice/voiceos.integration.json` (a test checks they match) and `frontend/src/robot/voice.ts`.
- **Velocity:** `esp32_bridge` publishes `/web/velocity` (`std_msgs/String` JSON, 10 Hz): forward speed, turn rate, wheel speeds and distance driven, smoothed over 0.4 s of wheel odometry, with `valid`/`reason`. Use it for speed readouts instead of the per-sample `/odom` twist. Field meanings, signs and frontend usage are in `docs/velocity.md`; the calculation is `hotelbot_slam/odometry/velocity.py`, the JSON is `web/messages.py` `velocity_json`, and `frontend/tools/fake_rosbridge.py` publishes the same fields. Keep all four in step.
- **Frontend robot abstraction:** the UI talks only to the `RobotClient` interface (`src/robot/RobotClient.ts`). `SimRobotClient` (A*, raycast lidar, Nav2-like status; used by `/demo`) and `RosbridgeRobotClient` (real robot; topics listed inside) implement it. Data types follow ROS conventions (`nav_msgs/OccupancyGrid`, row 0 at the bottom, meters, CCW theta). `?robot=ws://…` on `/control` switches to the live robot at runtime; env vars `VITE_ROBOT_MODE`, `VITE_ROSBRIDGE_URL`, `VITE_CAMERA_URL`, `VITE_MAP` (`placeholder` = two-floor building with elevator) are in the frontend README.
- **Generated files:** `software/frontend/src/data/engLgGrid.ts` and the floor textures are generated by `software/map/render_plan.py` (run after `build_map.py`). Don't hand-edit them.

## ROS package layout notes

`software/slam/hotelbot_slam` (ament_python): `robot.launch.py` is the single entry point on the robot (`mode:=mapping` or `map:=…`, `esp32_port:=`, `lidar_port:=`, `laser_x/y/yaw:=`, `camera:=auto`). Console scripts: `esp32_bridge`, `mock_esp32` (serves a pretend ESP32 on a pty, for running without hardware), `save_floor_map`, `switch_floor`, `align_maps`, `web_bridge`. Wheel geometry and speed limits live in `config/robot.yaml`, and the Nav2 footprint in `config/nav2.yaml`. Both are still CAD values that need measuring on the robot.

## Conventions

- Keep the status tables in `docs/system.md` (and `src/pages/HowItWorks.tsx` statuses) current when a link starts working.
- The robot's public name comes from `software/frontend/src/brand.ts`.
- Work is tracked in GitHub Issues on otterbox901/tx26-delivery-bot.

## Team workflow

The team is first-year university students on a hackathon deadline, and most are new to git and group projects. Explain git and GitHub steps in plain words. When the person needs to do something themselves, say exactly what to click or type, and why.

Several teammates may each be using Claude Code at once. Sessions can't see each other, so GitHub is how everyone knows who is doing what:

1. **Before starting a task**, pull `main` and check for existing work: open issues and their assignees, open and draft PRs, and recently pushed branches (`gh issue list`, `gh pr list`, `git fetch` then `git branch -r`). If someone else is already assigned, or a branch or PR covers the task, stop and tell the person instead of starting a duplicate.
2. **Claim the task.** Make sure an issue exists and is assigned to the person, and suggest they also say so in the group chat.
3. **Pushing straight to `main` is allowed.** When the person asks to push to `main`, do it: commit on `main`, `git pull --rebase origin main` (fix any conflicts), run the tests and build for the parts that changed (see Commands), and only then `git push`. Never force-push `main`. For bigger or riskier work, or when the person wants teammates to look first, use a branch instead: push it and open a draft PR early, linking the issue (`Closes #N`), so teammates can see the work in progress.
4. **Keep PRs small and merge them soon.** Merge only when every check in `.github/workflows/checks.yml` is green; a red ✗ means fix first. After merging, delete the branch and pull `main`.
5. **Never push to, rebase or delete a teammate's branch** without asking them.

**GitHub Issues are the to-do list.** When asked to "work on #N", start with `gh issue view N --comments` and follow the steps above.

When suggesting new work, file it as an issue that a fresh session could pick up cold: what to do, why, which files, and when it counts as done.

**The goal is to win the hackathon, whose prompt is "a web app that integrates VoiceOS".** Rank work by what judges will see: the VoiceOS integration showing in the web app, a live demo, polish, and reliability. Housekeeping comes after.
