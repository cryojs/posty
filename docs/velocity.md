# Robot velocity for the web app: `/web/velocity`

How fast Posty Bot is driving and turning, worked out from its wheel odometry on the Pi and sent to the browser over Wi-Fi. This page is the contract for anyone building UI on it, including Claude Code sessions working on `software/frontend`.

## TL;DR for the frontend

| | |
| --- | --- |
| Topic | `/web/velocity` |
| ROS type | `std_msgs/msg/String`, whose `data` is a JSON string, like `/web/pose` |
| How it reaches the browser | rosbridge websocket `ws://<pi>:9090` over the Pi's Wi-Fi, the same connection as every other topic (`RosbridgeRobotClient`) |
| Rate | 10 Hz, always, including while stopped or faulted |
| Published by | `esp32_bridge` on the Pi (`software/slam/hotelbot_slam/hotelbot_slam/drive/esp32_bridge_node.py`) |
| Without the robot | `npm run fake-robot` publishes it too (`software/frontend/tools/fake_rosbridge.py`) |

```ts
/** One /web/velocity message, after JSON.parse(msg.data). */
export interface WebVelocity {
  /** false while the numbers can't be trusted; then every speed is 0 and `reason` says why */
  valid: boolean;
  /** human-readable, e.g. "The ESP32 reported an encoder fault."; null when valid */
  reason: string | null;
  /** forward speed of the robot, m/s. + forward, − reversing */
  linear_mps: number;
  /** turn rate, rad/s. + counter-clockwise (turning left), − clockwise. Seen from above */
  angular_radps: number;
  /** left / right wheel ground speed, m/s. + rolling forward */
  left_mps: number;
  right_mps: number;
  /** total distance driven since esp32_bridge started, meters, forward and back both count up. Keeps counting across faults */
  distance_m: number;
  /** seconds of odometry averaged into the speeds (0.4 by default) */
  window_s: number;
  /** when the Pi sent it, Unix seconds (the Pi's clock) */
  stamp: number;
}
```

Example message (`msg.data` parsed):

```json
{"valid": true, "reason": null, "linear_mps": 0.3, "angular_radps": 0.5,
 "left_mps": 0.185, "right_mps": 0.415, "distance_m": 0.48, "window_s": 0.4, "stamp": 1795884681.61}
```

## Reading it in the control room

This is built. The **Motion** panel under the stats (`src/components/dashboard/MotionPanel.tsx`) shows the forward speed in m/s and km/h, which way it's heading, the turn rate in °/s, and each wheel's speed. It says **measured** on the robot, **simulated** in `/demo`, and **speed unknown** with the reason when there's no good reading.

| Piece | Where |
| --- | --- |
| Parsing, the stale check, wheel speeds for the simulator | `src/robot/velocity.ts` (`parseWebVelocity`, `currentVelocity`, `VELOCITY_STALE_MS`) |
| The snapshot field | `RobotSnapshot.velocity`, type `Velocity` in `src/robot/types.ts`: `{ valid, reason, linear, angular, left, right, at }` in m/s and rad/s |
| Real robot | `RosbridgeRobotClient` subscribes to `/web/velocity` (`onVelocity`) and also sets `snapshot.speed` from it. It falls back to the `/odom` twist only when no `/web/velocity` has arrived for 1 s, for older robot software. Losing the connection makes it invalid |
| Simulator | `SimRobotClient.measureVelocity()` works it out from how the pose moved between snapshots, like odometry would |
| Tests | `src/robot/velocity.test.ts`, the `velocity` block in `RosbridgeRobotClient.test.ts`, and "measures its velocity" in `SimRobotClient.test.ts` |

To use it in another component, read `useRobot((s) => s.snapshot?.velocity)` and pass it through `currentVelocity()` on the real robot. That function turns a reading older than 1 s into "unknown" instead of a frozen number.

Rules the panel follows, for anything else that shows speed:

- **Use `/web/velocity`, not `/odom`, for speed.** The `/odom` twist is a single 40 ms encoder sample, and with 90 Hall pulses per wheel turn it jumps in steps of about 0.14 m/s. `/web/velocity` is averaged over 0.4 s and resolves about 0.015 m/s. `/odom` still feeds `snapshot.odometer`.
- **When `valid` is false,** show the speed as unknown, with `reason`, not as 0 m/s. The robot may still be rolling.
- **When messages stop** for more than about 1 s, the Pi or rosbridge is gone. Treat it like `valid: false`. Messages come every 100 ms even while parked, so silence always means a problem.
- **Units:** convert at display time only. km/h = m/s × 3.6. Degrees per second = rad/s × 180 / π.
- `distance_m` restarts at 0 when `esp32_bridge` restarts. For a per-trip distance, remember the value when the trip starts and subtract it.

Raw rosbridge, if you're not using the repo's `Rosbridge` class:

```json
→ {"op": "subscribe", "topic": "/web/velocity", "type": "std_msgs/msg/String"}
← {"op": "publish", "topic": "/web/velocity", "msg": {"data": "{\"valid\": true, \"linear_mps\": 0.3, ...}"}}
```

## How it's worked out

`esp32_bridge` turns the ESP32's Hall counts into wheel distances every 40 ms (`odometry/encoder_odometry.py`). `odometry/velocity.py` adds up the distances from the last `window_s` seconds and divides by the time they took:

```
left_mps  = Σ d_left  / Σ dt          right_mps = Σ d_right / Σ dt
linear    = (left_mps + right_mps) / 2
angular   = (right_mps − left_mps) / track_width_m
```

That's the average velocity over the window, so it lags the true speed by about half the window (0.2 s). Change `velocity_window_s` in `software/slam/hotelbot_slam/config/robot.yaml` to trade steadiness for reaction time.

It reads `valid: false` when:

| `reason` | When |
| --- | --- |
| `Waiting for wheel odometry.` / `Waiting for a second encoder sample…` | just started, or the ESP32 just rebooted or started a new session |
| `The ESP32 reported an encoder fault.` | Hall sensor fault, or the ESP32 isn't calibrated |
| `Encoder sample gap…` / `Implausible encoder count change…` | samples arrived late or the counts jumped |
| `The ESP32 USB link was lost.` | USB unplugged |
| `No wheel odometry from the ESP32.` | no sample for 0.3 s |

Accuracy depends on the wheel radius and track width in `robot.yaml`. They are still the CAD values, so expect a few percent of error until they're measured on the robot (see `docs/system.md`, Gaps).

## Checking it

```sh
# without the robot: the fake robot, then watch the topic in the browser or with any websocket client
cd software/frontend && npm run fake-robot

# on the Pi, with robot.launch.py running
ros2 topic echo /web/velocity

# tests
cd software/slam/hotelbot_slam && python -m pytest test/test_velocity.py
```
