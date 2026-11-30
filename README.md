# Posty

A delivery robot you can talk to. Say "Posty, take this to room B" through [VoiceOS](https://www.voiceos.com). Posty drives there, and the web control room shows what it heard and where it's going.

**See how it works:** the `/how` page of the web app.
**Try it without a robot:** the `/demo` page.

## What's in here

| Folder | What it is |
| --- | --- |
| [`software/frontend`](software/frontend) | The web app: control room, demo, landing page |
| [`software/voice`](software/voice) | The VoiceOS integration |
| [`software/slam`](software/slam) | The ROS 2 code on the robot's Raspberry Pi: mapping, localization, navigation |
| [`software/map`](software/map) | The floor map and named rooms |
| [`hardware`](hardware) | Motor firmware for the ESP32, wiring and CAD |
| [`docs`](docs) | [How everything connects](docs/system.md) and [how to bring up the robot](docs/bringup.md) |

## Run it

```sh
cd software/frontend
npm ci
npm run dev        # http://localhost:5173
```

Each folder's README has the details for that part.

## Safety

The motors start off. Only a person can turn them on, and any stop, fault or lost connection turns them off again. Voice can send Posty and stop it, but it can never turn the motors on.
