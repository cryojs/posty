# Map view

The live map on its own page, without the control room's sidebar: the 3D overhead view, the 2D floor plan, the lidar layer and the minimap.

- Open it at `/map` (for example http://localhost:5173/map after `npm run dev`).
- It shows the pretend robot by default. Add `?robot=ws://<pi>:9090` to show the real robot, e.g. `/map?robot=ws://localhost:9090` with `npm run fake-robot` running.

`MapView.tsx` is only the page. The map itself is drawn by the components in `src/components/map/` (start at `MapScene.tsx`), and its live data comes from the robot store in `src/robot/store.ts`, the same one the control room uses. Changes to the map there show up on both pages.
