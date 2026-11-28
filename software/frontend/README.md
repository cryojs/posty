# Pidge Post: front end

The robot's public name is **Pidge**, a little robot carrier pigeon. To rename it, edit `src/brand.ts`.

The web app for the delivery robot (issue #9). Its pages:

- `/` is the home page: a 3D scene where Pidge drops in, and three buttons (control room, how it works, the build).
- `/demo` is the public control room, running on a simulated robot. No login.
- `/control` is the team control room behind a login. Auth is a stub for now.
- `/how` is how it works: a draft architecture diagram. Update the statuses in `src/pages/HowItWorks.tsx` as parts get built.
- `/build` holds the build photos. Put images in `public/build/` and list them in `src/data/build.ts`.

Outside links (GitHub, Devpost) live in `src/brand.ts`.

## Run it

```sh
cd software/frontend
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests (A*, grid math, simulator)
npm run build      # typecheck + production build
```

## Look and feel

The site is meant to look hand-made, not corporate:
- **Theme:** airmail post. Cream paper, navy ink, red/blue airmail stripes, stamps and postmarks.
- **Fonts:** Bricolage Grotesque for text, Caveat for handwritten notes, Courier Prime for telemetry.
- **Shared styles:** the reusable CSS bits live in `src/index.css`: `.sketch`, `.airmail`, `.stamp`, `.tape`, `.marker`, `.ruled`, `.btn-stamp` and `.btn-paper`.
- **Doodles:** the hand-drawn SVGs (robot, arrows, postmark, stamp, logo) are in `src/components/doodles.tsx`.
- **Home intro:** in `src/components/home/HomeScene.tsx`. Pidge falls into the scene, lands on a giant postmark and sets off a burst of airmail envelopes. Then the UI fades in.
- **Control room loading screen:** in `src/components/Launch.tsx`. It waits for the robot connection and plays once per browser session.
- Both respect `prefers-reduced-motion`.

## How it fits together

```
src/robot/RobotClient.ts      interface the UI talks to
src/robot/SimRobotClient.ts   simulator: A* routes, turn-then-drive motion, Nav2-like status
src/robot/RosbridgeRobotClient.ts  stub for the real ROS 2 + Nav2 robot (topic mapping documented inside)
src/robot/store.ts            zustand store: snapshot, logs, pending goal + route preview
src/data/floorplan.ts         placeholder two-floor building + elevator (replace with the real maps from #2)
src/components/map/*          React Three Fiber scene (walls extruded from the grid)
src/components/dashboard/*    camera, stats, mission controls, event log
```

The data types follow ROS conventions: the map is a `nav_msgs/OccupancyGrid`, with row 0 at the bottom, x/y in meters, and theta counter-clockwise. This means a real Nav2 map and a rosbridge client can be dropped in without touching the UI.

| Env var | Default | Meaning |
| --- | --- | --- |
| `VITE_ROBOT_MODE` | `sim` | `ros` makes `/control` use the rosbridge client (not implemented yet) |
| `VITE_ROSBRIDGE_URL` | `ws://localhost:9090` | rosbridge websocket |
| `BASE_PATH` | `/` | build-time base path (CI sets it for GitHub Pages) |

## Not done yet

- A real robot connection. This needs the hardware and ROS stack from #1–#3.
- The real floor plan from #2. Swap it into `floorplan.ts`, or load the PGM/YAML.
- A real robot model and photos for the landing page. `RobotModel.tsx` is a stand-in.
- Real auth. It needs a backend.
