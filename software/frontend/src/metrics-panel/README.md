# Metrics panel

Four numbers about the delivery, as a standalone component for the combined page. It isn't added to any page yet.

| Metric | Where it comes from |
| --- | --- |
| **Distance to you** | Straight-line distance from the robot to the device you ordered from. The browser gives the device's location (it asks first, and the location never leaves the browser). The robot's floor-plan position is converted to real-world coordinates with the building's OpenStreetMap placement (`geo.ts`), and the two are compared. Shows how accurate the device's location is underneath |
| **ETA** | Nav2's estimated time remaining on the real robot (the simulator's estimate on `/demo`). Only while delivering |
| **Velocity** | The robot's current speed from odometry, in m/s |
| **Battery** | **Hard-coded 78% for now.** Nothing on the robot measures the battery yet. Once something publishes `/battery_state`, switch `BATTERY_PERCENT` in `MetricsPanel.tsx` to `snapshot.battery`, which the robot store already reads |

## Use it

```tsx
import { MetricsPanel } from './metrics-panel';

<MetricsPanel className="w-full max-w-2xl" />
```

It reads the robot from the shared store (`src/robot/store.ts`), so the page has to connect a robot first, as the control room and `/map` do:

```tsx
useEffect(() => useRobot.getState().attach('sim'), []); // or 'ros' for the real robot (?robot=ws://<pi>:9090)
```

Four columns on wide screens, a 2 × 2 grid on phones. `layout="grid"` keeps it 2 × 2 everywhere, for a narrow side column (as on `/map`).

## Good to know

- **Location only works on https or localhost.** Browsers refuse it on a plain `http://<ip>` address. The panel then says "location not available".
- **Indoor accuracy is rough.** A laptop's location comes from nearby Wi-Fi and is often off by 20–100 m inside a building, which the note under the distance shows. Phones do better near windows.
- **The building placement** (`LAT0`, `LON0`, origin and bearing in `geo.ts`) matches `tools/bake_tmu_map.py` from the order-zoom work (PR #38). If one changes, change the other.
