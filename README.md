# Posty

A little delivery robot you can talk to. Say "Posty, take this to room B" through [VoiceOS](https://www.voiceos.com), and Posty drives there while the web control room shows what it heard and where it's going.

First place at [Terminal X26](https://events.cantutor.ai/), a one-day hackathon at Toronto Metropolitan University on November 28, 2026 ([results](https://events.cantutor.ai/results)).

![The Posty landing page: a paper-cutout Paris with the Eiffel Tower and Posty robots at a crossroads](docs/images/landing.jpg)

<p>
  <img src="docs/images/control-room.jpg" width="62%" alt="The control room: a 3D map with live lidar, the robot's route, its camera and the delivery controls" />
  <img src="software/frontend/public/how/robot.jpg" width="36%" alt="The real Posty: a wooden deck on two hoverboard wheels, wiring under green tape, and a tray of cans" />
</p>

## Try it

```sh
cd software/frontend
npm ci
npm run dev        # http://localhost:5173
```

Open `/demo` to send a pretend Posty around a pretend building, no robot needed. The `/how` page walks through how it all works.

## What's in here

| Folder | What it is |
| --- | --- |
| [`software/frontend`](software/frontend) | The web app: landing page, control room, demo |
| [`software/voice`](software/voice) | The VoiceOS integration |
| [`software/slam`](software/slam) | ROS 2 on the robot's Raspberry Pi: mapping, localization, navigation |
| [`software/map`](software/map) | The floor map and named rooms |
| [`hardware`](hardware) | ESP32 motor firmware, wiring and CAD |
| [`docs`](docs) | [How everything connects](docs/system.md) and [bringing up the robot](docs/bringup.md) |

The motors always start off. Only a person can turn them on, and any stop, fault or lost connection turns them off again.
