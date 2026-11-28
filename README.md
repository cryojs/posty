# TX26 Delivery Robot: Posty Bot

A delivery robot you can talk to. Say "Posty, take this to room B" through [VoiceOS](https://www.voiceos.com) and Posty drives there, while the web control room shows what it heard and where it is going. Posty maps a building with lidar and drives parcels to named rooms, or goes where you steer it by remote control. This repo holds the whole project: the electronics and mechanics, the motor firmware, the robot's ROS 2 software and the web control room.

```
hardware/                            the robot itself (the HotelBot repo, pulled in with git subtree)
├── firmware/pi-drive-controller/    ESP32 wheel control for the Pi: USB protocol v1, three-channel Hall counts
├── firmware/drive-controller/       ESP32 wheel control from a phone over Wi-Fi, PID tuning, OTA updates
├── firmware/raspberry-pi/           Pi bench tools: protocol CLI, web wheel bench, LD19 mapping
├── firmware/motor-sweep/            single-wheel PWM bench test
├── firmware/pin-monitor/            GPIO sampler for the pin plotter
├── tools/                           USB speed steps and PID plots, live GPIO traces, OTA upload
├── models/motor-mount/              motor-mount CAD, system diagram, wiring schematics, Pi ⇄ ESP32 protocol diagram
├── raspberry-pi-design-brief.md     what the Pi side has to do, and its safety rules
└── documentation.html               index of the interactive diagrams (open it locally)
software/
├── slam/hotelbot_slam/              ROS 2 package on the Pi: ESP32 bridge, odometry, mapping, localization, Nav2
├── voice/                           the VoiceOS integration: talk to Posty (deliver, go there, where is it, stop, go home)
├── map/                             the ENG lower ground floor map and its named destinations
└── frontend/                        the web control room: deliveries, remote control, motors, live map
docs/
├── system.md                        how every piece connects, what works and what is missing
└── bringup.md                       from a fresh Pi to the first delivery, step by step
```

## How it fits together

The ESP32 runs both wheel-speed loops and counts each wheel's Hall transitions. The Raspberry Pi talks to it over one USB cable (protocol v1): it streams wheel speeds 25 times a second while the motors are armed, and it turns the counts into odometry. On the Pi, ROS 2 builds a map with slam_toolbox, localizes with AMCL and drives deliveries with Nav2. The web control room talks to the Pi through rosbridge. You pick a room or steer by remote control, turn the motors on and off, and watch the robot and its lidar on the floor plan.

Voice goes through the same door. VoiceOS turns speech into a tool call (`deliver_to`, `send_posty_there`, `what_am_i_pointing_at`, `where_is_posty`, `stop_posty`, `send_posty_home`), and `software/voice` sends it to the robot over rosbridge. The control room tells the voice side what you're pointing at on the map, so you can point at a room and say "Posty, go there". Every command and Posty's reply also shows in the control room: a "Posty heard…" banner over the map, a voice tab and the logbook. You can also talk to Posty right in the control room: click the mic or hold **V**. Voice can send, stop and ask, but it never turns the motors on.

The motors start off, and a person has to turn them on. Any stop, fault or lost link turns them off again. [docs/system.md](docs/system.md) has the full map, and [docs/bringup.md](docs/bringup.md) has the bring-up checklist.

## Start here

| I want to… | Go to |
| --- | --- |
| See it without a robot | the `/demo` page: a simulated Posty, with buttons that run the voice commands ([software/frontend/README.md](software/frontend/README.md)) |
| Talk to Posty with VoiceOS | [software/voice/README.md](software/voice/README.md) |
| Get the real robot running | [docs/bringup.md](docs/bringup.md) |
| Wire the motors and ESP32 | [hardware/README.md](hardware/README.md) |
| Flash and calibrate the drive ESP32 | [hardware/firmware/pi-drive-controller/README.md](hardware/firmware/pi-drive-controller/README.md) |
| Map a floor, localize, navigate | [software/slam/README.md](software/slam/README.md) |
| Run the control room, or the demo | [software/frontend/README.md](software/frontend/README.md) |
| Edit the floor map or destinations | [software/map/README.md](software/map/README.md) |

Commands in the READMEs run from the repo root, except under `hardware/`, where they run from `hardware/`.

## Checks

```sh
cd software/frontend && npm ci && npm test                               # web app
cd software/voice && python -m unittest -v                               # VoiceOS tools
cd software/slam/hotelbot_slam && python -m pytest test                  # ROS package (the rclpy tests need ROS 2 Jazzy)
cd hardware && pio run -d firmware/pi-drive-controller -e esp32dev       # drive firmware
cd hardware && bash firmware/pi-drive-controller/test/host/run.sh        # its protocol tests on the PC
```

`test_hardware_contract.py` checks that the Pi bridge still matches the firmware and the CAD. `test_drive_bridge.py` runs the bridge against the firmware's own protocol code compiled for the PC, so a change on either side shows up as a failing test.

## Updating from the HotelBot repo

`hardware/` is a [git subtree](https://www.atlassian.com/git/tutorials/git-subtree) of [OlivierA-Y/delivery-bot](https://github.com/OlivierA-Y/delivery-bot). To bring in new work from it:

```sh
git subtree pull --prefix=hardware https://github.com/OlivierA-Y/delivery-bot main
```

Work is tracked in [Issues](https://github.com/otterbox901/tx26-delivery-bot/issues).
