# Map view

The live page at `/map`, built from the standalone parts:

- **the map** (`src/components/map/`, starting at `MapScene.tsx`) fills the page as the background, with its own controls in the top-left corner and the minimap at the bottom right
- **down the right-hand side:** the robot's name and status (pretend / live / reconnecting), the Pi's **camera** (`src/camera-feed/`) in the top-right corner, and the **metrics** (`src/metrics-panel/`, in its 2 × 2 layout) under it
- **bring it to me**, centered at the bottom. It's a placeholder and does nothing yet

Open it at `/map`, for example http://localhost:5173/map after `npm run dev`. It shows the pretend robot by default. Add `?robot=ws://<pi>:9090` to show the real robot, e.g. `/map?robot=ws://localhost:9090` with `npm run fake-robot` running. The camera then comes from the same host on port 8080.

`MapView.tsx` only arranges the parts. Each part keeps its own README, and all of them read the robot from the same store (`src/robot/store.ts`) as the control room.

Note: the map's battery chip (top left) shows the robot's own reading when it has one (the simulator starts at 92% and drains), while the metrics panel shows a fixed 78% for now.
