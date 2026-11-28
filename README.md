# TX26 Delivery Robot: Posty Bot

A delivery robot that maps a building with lidar and drives parcels to named rooms. This repo holds the whole project: the electronics and mechanics, the motor firmware, the robot's ROS 2 software and the web control room.

```
hardware/                         the robot itself (formerly the HotelBot repo)
├── firmware/drive-controller/    ESP32 wheel-speed control: PID per wheel, Hall feedback, Wi-Fi joystick, USB telemetry
├── firmware/motor-sweep/         single-wheel PWM bench test
├── firmware/pin-monitor/         GPIO sampler for the pin plotter
├── tools/drive-bench/            USB speed steps, PID plots, eduroam setup
├── tools/pin-plotter/            live GPIO traces
├── models/motor-mount/           motor-mount CAD, system diagram, wiring schematics
└── documentation.html            index of the interactive diagrams (open it locally)
software/
├── slam/                         ROS 2 package on the Pi: wheel odometry, lidar mapping, AMCL localization
├── map/                          the ENG lower ground floor map and its named destinations
└── frontend/                     the web control room (React + Three.js), runs against a simulator for now
docs/system.md                    how every piece connects, what works and what is missing
```

## How it fits together

The ESP32 drives the two hoverboard motors and measures their speed from Hall sensors. It streams the wheel speeds to the Raspberry Pi over USB. On the Pi, ROS 2 turns them into odometry, fuses them with the lidar to build and use floor maps, and will run Nav2. The web control room talks to the Pi through rosbridge.

[docs/system.md](docs/system.md) has the full map: every link, the serial protocol, the two ESP32 boards, speed limits and the gaps left before the hackathon. The biggest gap is that the Pi cannot send drive commands to the ESP32 yet.

## Start here

| I want to… | Go to |
| --- | --- |
| Wire the motors and ESP32 | [hardware/README.md](hardware/README.md) |
| Flash, calibrate and tune the drive controller | [hardware/firmware/drive-controller/README.md](hardware/firmware/drive-controller/README.md) |
| Map a floor and localize on it | [software/slam/README.md](software/slam/README.md) |
| Run the control room | [software/frontend/README.md](software/frontend/README.md) |
| Edit the floor map or destinations | [software/map/README.md](software/map/README.md) |

Commands in the READMEs are run from the repo root unless the README says otherwise.

## Checks

```sh
cd software/frontend && npm ci && npm test           # web app
cd software/slam/hotelbot_slam && python -m pytest test  # SLAM package, including the firmware/CAD contract tests
cd hardware/firmware/drive-controller && pio run       # firmware build (PlatformIO)
```

The SLAM tests that import `rclpy` need a ROS 2 Jazzy install. `test_hardware_contract.py` checks that the odometry's parser, baud rate and wheel geometry still match the firmware and the CAD.

Work is tracked in [Issues](https://github.com/otterbox901/tx26-delivery-bot/issues).
