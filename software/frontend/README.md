# Posty: front end

The robot's public name is **Posty**, a little robot mail carrier. To rename it, edit `src/brand.ts`.

The web app for the delivery robot. Its pages:

- `/` is the home page: an illustrated paper-cutout Paris (`src/components/city/`) with live traffic, people, Posty bots and the Eiffel Tower in its park, under cut-paper lettering: the logo, **log in**, "meet posty." and a big **order** button. **order** flies out of Paris to a paper globe, finds you and the nearest Posty, and zooms down onto the floor plan of the control room (`/demo`); that flight lives in `src/components/locate/`. **esc** or **skip the journey** jumps straight there.
- `/classic` is the old home page (paper town where Posty drops in).
- `/city` is the city on its own, and `/globe` the paper globe, as test benches.
- `/demo` is the public control room, running on a simulated robot. No login.
- `/control` is the team control room behind a login: the local team password (see [Team login](#team-login)).
- `/how` is how Posty works: the demo video, the voice-to-wheels route, how it drives itself (lidar mapping, AMCL, A* and Nav2), what's inside, the build timeline and the team. Its words, parts, steps, photos and team list live in `src/data/how.ts`, and its media in `public/how/`. To fill an empty photo slot, add the file and set its `src`.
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
- **Theme:** airmail post in coloured paper. A sky-blue desk, cream paper cards, navy ink, red/blue airmail stripes, stamps, postmarks and green tape.
- **Fonts:** Fredoka for headings, labels and buttons, Bricolage Grotesque for text, Bagel Fat One and Fraunces for the cut-paper titles, Caveat for handwritten notes, Courier Prime for telemetry.
- **Shared styles:** the reusable CSS bits live in `src/index.css`. Buttons are `.sticker` die-cut stickers: clickable ones peel at the corner and peel more on hover, ones you can't click lie flat, and `.sticker-sm`, `.sticker-flat`, `.sticker-red`, `.sticker-blue` and `.sticker-yellow` vary them. The control room is built from the `.cr-*` classes (`.cr-card`, `.cr-title`, `.cr-label`, `.cr-seg`, `.cr-key`, `.cr-tag`, `.cr-kbd`). Older bits: `.airmail`, `.stamp`, `.tape`, `.marker`, `.ruled`.
- **Doodles:** the hand-drawn SVGs (robot, arrows, postmark, stamp, logo) are in `src/components/doodles.tsx`.
- **Classic home intro** (`/classic`): in `src/components/home/HomeScene.tsx`. The camera starts up in the sky beside Posty, with a pile of parcels waiting on the plaza far below. It hangs for a beat, then drops while the camera swoops down after it. On landing the camera shakes and punches in, the postmark stamps the plaza, paper dust puffs out, and the pile of cardboard parcels it landed on goes flying, tumbling and bouncing before the boxes settle. Then the camera glides back to the slow orbit. Before any of that, a short "packing the parcels…" card covers the page while the fonts load and every shader and texture is warmed up, so the animation never stalls partway through. Then the UI fades in. The ground is one paper town map drawn on a canvas (`groundTexture` in `src/components/home/textures.ts`): lawns, a ring road, footpaths and a stamp-shaped plaza. Its layout lives in `GROUND`, which the trees use to stay off the road. Props stand outside the camera's orbit, so nothing ever comes between the camera and the robot.
- **Control room loading screen:** in `src/components/Launch.tsx`. It waits for the robot connection and plays once per browser session.
- Both respect `prefers-reduced-motion`.

## How it fits together

```
src/robot/RobotClient.ts      interface the UI talks to
src/robot/SimRobotClient.ts   simulator: A* routes replanned around what its lidar sees, people who step aside for it, turn-then-drive motion, Nav2-like status
src/robot/RosbridgeRobotClient.ts  the real robot over rosbridge: Nav2 goals, remote control, motors (topics listed inside)
src/robot/ros/Rosbridge.ts    small rosbridge v2 client (topics, services, ROS 2 actions, reconnects)
src/robot/ros/alignment.ts    floor plan <-> robot map transform from align_maps
src/robot/store.ts            zustand store: snapshot, logs, pending goal + route preview
src/data/maps.ts              which map: the TMU floor plan for visitors, Olive's lidar map once the team logs in; ?map= and the layers menu switch
src/data/engLg.ts             demo map: the TMU floor plan of ENG LG, with the rooms (decodes engLgGrid.ts)
src/data/engLgWorld.ts        hackathon-day furniture, seating and people on ENG LG (simulator only); fixtures also drawn on the plan
src/robot/world.ts            types for that world: furniture, people, seating areas
src/data/slamMap.ts           Olive's lidar map of ENG LG, robot frame, no rooms yet (decodes slamMapGrid.ts)
src/data/slamMapGrid.ts       GENERATED by software/map/pack_slam_map.py, don't edit
src/data/engLgGrid.ts         GENERATED by software/map/render_plan.py, don't edit
src/data/floorplan.ts         placeholder two-floor building + elevator (VITE_MAP=placeholder, and the tests)
src/lidar/LidarMap.ts         builds an occupancy map from LaserScans (log-odds), feeds the 3D lidar layers
src/components/map/*          React Three Fiber scene (walls extruded from the grid); PovWorld.tsx is what only the robot's camera sees, FloorDecor.tsx the furniture drawn on the plan
src/components/dashboard/*    status line, motors, deliver / drive tabs, camera + logbook, demo toys
src/camera-feed/*             standalone live view of the Pi's webcam, for the combined page (see its README)
tools/fake_rosbridge.py       a pretend robot on ws://localhost:9090 for working without the Pi
```

The data types follow ROS conventions: the map is a `nav_msgs/OccupancyGrid`, with row 0 at the bottom, x/y in meters, and theta counter-clockwise. This means a real Nav2 map and a rosbridge client can be dropped in without touching the UI.

| Env var | Default | Meaning |
| --- | --- | --- |
| `VITE_ROBOT_MODE` | `sim` | `ros` makes `/control` use the real robot over rosbridge |
| `VITE_ROSBRIDGE_URL` | `ws://localhost:9090` | rosbridge websocket on the Pi |
| `VITE_CAMERA_URL` | the robot's host, port 8080 | MJPEG stream for the camera tab and `src/camera-feed`. By default the control room uses `http://<rosbridge host>:8080/stream?topic=/image_raw`, where `robot.launch.py` serves the webcam |
| `VITE_MAP` | see right | Visitors (and `/demo`) start on the TMU floor plan; once the team logs in, the lidar map is the default. `?map=floorplan` or `?map=lidar` picks one either way, as does **layers ▾ → map**. Legacy `eng`/`slam` values do not change this default; `placeholder` selects the isolated test building. |
| `BASE_PATH` | `/` | build-time base path (CI sets it for GitHub Pages) |

## Team login

`/control` uses the hardcoded password **`admin`**, with no email, account, or Supabase setup. Login works the same way in development and production.

A localStorage flag keeps the session across routes, refreshes, and browser restarts. Login and logout sync across tabs. Use **log out** at the top right of the landing page or in the control room to clear it. If browser storage is disabled, the session lasts only in the current tab.

This is a client-side demo gate, not server-side access control. The password is in the frontend source; do not use this gate to protect sensitive data or a publicly reachable robot.

## The control room map

The map is the real ENG lower ground floor (134 m × 34 m, 0.121 m cells). There are two views:

- **3D**: the camera follows Posty. Left-drag pans to look anywhere, which stops following. Right-drag rotates and scroll zooms, and both keep following. A clickable 2D minimap of the whole floor sits in the corner, and **2D** opens the full map.
- **2D map**: the whole floor, flat. Scroll zooms at the cursor and dragging pans. Hovering shows the room name or x/y in meters. **fit** shows the whole floor again.

**back to posty** (or `F`) snaps either view back to following the robot. It turns yellow while you're looking elsewhere.

Both views have two layers:

- **floor plan**: the architect's drawing (`src/assets/eng_lg_floor.png`), lined up cell-for-cell with the grid.
- **lidar**: what the robot has scanned so far and its live sweep. Seen floor shows as a blue wash and walls rise as point columns colored by height. A 2D lidar sees one slice at about 25 cm, so the columns extrude that slice to read as walls. **re-map** starts over.

Driving: the **deliver to** label in the sidebar opens a list of rooms, each with its key number and its distance from the robot. You can also click a room or a spot on the map. Either way the trip shows as a dashed blue preview; press **send** to go. Double-clicking a room or a spot on the map sends right away.

The **logbook** lists what the robot did, newest first, with an icon for each kind of event: departed, delivered, stopped, rerouted, stuck, can't get there, box in the way, elevator, battery. Filter it by **trips** or **issues**. Entries with a place on them (where it got stuck, where it delivered) jump the map there when clicked. Clients tag entries with `LogEntry.kind` and `at`.

| Key | Does |
| --- | --- |
| `1`–`9`, `0` | pick a room (the numbers in the room list) |
| `Enter` | send the planned trip |
| `Space` | stop |
| `Esc` | drop the planned trip |
| `H` | go home |
| `F` | follow Posty again |
| `W` `A` `S` `D` / arrows | move the camera (Shift for faster); stops following. On the **drive** tab they drive the robot instead |

`/demo` adds simulator toys under **demo toys**: **sim speed** (1×, 3×, 10×) and dropping boxes in Posty's way. `/control` is meant for the real robot, so it leaves them out.

## The sidebar

Top to bottom: Posty's camera, the status card (what Posty is doing, where it's going, ETA, distance and speed), **motion** (speed, turning and each wheel), **voice**, the **motors** card (real robot only), a folder with two tabs, **deliver a parcel** and **drive it yourself**, then **landmarks**, **demo toys** (`/demo` only), the folded-up **logbook** and the keyboard shortcuts. The battery shows over the map, beside **back to posty**.

- **Deliver**: pick a room or click the map, then **send**. **stop** and **go home** sit below. On the real robot, **… lost? set where it is on the map** tells localization where the robot is: click where it stands, then click the way it faces (this publishes `/initialpose`, like RViz's 2D Pose Estimate).
- **Drive**: remote control. Hold a pad button, or WASD / arrows while the tab is open; the pad button the keys match lights up, corners included. Speeds are slow, normal (the default) and fast (the robot's remote-control limit); hold Shift to go fast. Commands go out 10 times a second and stop when you let go, switch tabs or leave the window; the robot also stops by itself half a second after the last command. Driving takes over from a delivery and calls it off. The simulator drives too, so `/demo` shows it.
- **Motors** (real robot): the drive ESP32 starts with the motors off, and someone has to press **turn on**. A stop, a fault, stale wheel feedback or a lost USB link turns them off again, and the card says why. Deliveries and remote control need them on.

## Connect to the real robot

Start the robot (`ros2 launch hotelbot_slam robot.launch.py …`, see [docs/system.md](../../docs/system.md)), then open `/control?robot=ws://<pi>:9090` from `npm run dev` on a laptop on the same network. `?robot=` switches `/control` to the live robot without a rebuild. The camera tab finds the robot's webcam stream on the same host by itself; `?camera=<url>` overrides it and `?camera=off` turns it off. Until the stream answers it shows the map-drawn view and keeps retrying. The GitHub Pages site is served over https, and browsers block it from opening a plain `ws://` connection, so use the dev server (or `npm run preview`) for the real robot.

To work on the live-robot screens without the Pi, run the pretend robot and point the control room at it:

```sh
pip install websockets pillow
npm run fake-robot            # ws://localhost:9090, plus a test-card webcam on :8080
# then open http://localhost:5173/control?robot=ws://localhost:9090
```

In the sim, the simulator raycasts a 720-ray, 12 m lidar against the map plus any boxes at 10 Hz. It plans on the map with walls grown by the robot's 0.2 m radius.

On the TMU floor plan the simulator also has the building as it was on hackathon day (`src/data/engLgWorld.ts`): classes in session, talks in both lecture halls, a team mid-sprint in room E, a makerspace in room F, a café, a library, a computer lab, a robotics lab, ping-pong in the lounge, offices, and the hacking floor, with about 180 people sitting, standing and walking about. The room fixtures (tables, desks, sofas, shelves, whiteboards) are drawn on the floor plan; chairs, bins, signs and people are not.

Like Nav2, the robot keeps an obstacle layer built from its lidar at 10 Hz: a hit off the map marks that cell, and every ray clears the cells it passes through, so people (seen as two legs) and furniture appear as they're seen and fade once they're gone. Five times a second it checks the route ahead against that layer and replans the moment something blocks it ("spotted a bench, going around"), waits short of a block with no way round, and after a detour keeps looking for a shorter way back. A collision check slows it for someone ahead and stops it when they're close. The Posty cam shows all of it in 3D, with people typing, presenting, writing on whiteboards and playing ping-pong. `engLgWorld.test.ts` checks every piece is on open floor and the robot can still deliver to every room with everyone moving about.

On the real robot, `web_bridge` publishes each lidar scan with the lidar's pose on the map already attached (`/web/scan`), so `LidarMap` and the 3D layers work the same as in the sim.

The poster version of the map opens from **floor plan** in the header. To regenerate it, the floor texture and `engLgGrid.ts`, run `python3 software/map/render_plan.py` after `build_map.py`.

## Not done yet

- Multi-floor trips on the real robot. The rosbridge client drives one floor; the elevator flow runs in the simulator only.
- A real robot model and photos for the landing page. `RobotModel.tsx` is a stand-in.
- The ENG map has one floor and no elevator, so the elevator flow only shows with `VITE_MAP=placeholder`.
