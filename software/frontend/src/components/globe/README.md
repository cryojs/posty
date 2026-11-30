# Paper earth

A 3D origami-style earth: folded paper facets in the site's palette (airmail blue sea, lawn green and kraft land, cream ice), tissue-paper clouds and a blue rim glow. The Order flight (`src/components/locate/LandingGlobe.tsx`) folds it more gently (`crumple`) and gives it a white die-cut paper edge. It spins west to east in an ambient sky: a slowly churning nebula, three layers of twinkling stars that drift at different speeds and shift with the mouse (parallax), shooting stars every few seconds, and Posty floating across on a random path, sometimes close in front of the globe and sometimes small and far behind it.

Visitors whose system asks for reduced motion get a still picture: no spin, drift, twinkle, shooting stars or robot.

**See it:** run `npm run dev` and open <http://localhost:5173/globe> (`?layout=full` for the whole globe). The page has buttons to switch between the two layouts and a spin-speed slider.

## Use it

The easy way is the ready-made scene. It fills its container with a space background and the globe, and you put your UI on top:

```tsx
import { PaperEarthScene } from '../components/globe/PaperEarth';

<div className="relative h-dvh overflow-hidden">
  <PaperEarthScene className="absolute inset-0" layout="peek" />
  {/* logo, log in, buttons… */}
</div>
```

| prop | default | what it does |
|---|---|---|
| `layout` | `'peek'` | `'peek'`: rising from the bottom edge, wider than the screen. `'full'`: the whole globe in the middle. Changing it eases between the two. |
| `peek` | `0.4` | In `peek`, the fraction of the screen height the globe fills. |
| `speed` | `0.05` | Spin in radians per second. `0` stops it. |
| `startLongitude` | `-40` | Longitude facing you at the start (−40 = mid-Atlantic, with the Americas, Europe and Africa visible). |
| `lean` | `0.55` | Tips the north pole away from you so a peeking globe shows land, not just Arctic ice. |
| `tilt` | `0.12` | Sideways tilt of the spin axis. |
| `clouds`, `atmosphere`, `stars` | `true` | Turn the layers off. |
| `crumple` | `1` | How deeply the paper is folded: 1 is the full origami crumple, lower is smoother paper. |
| `ambient` | `true` | Nebula haze and shooting stars. |
| `robot` | `true` | Posty floating by now and then. |
| `detail` | `18` | Facet density; lower it for slow phones. |

Building your own R3F scene instead? Use `<PaperEarth />` (radius 1, centred on the origin) with `<EarthLights />`. The sky pieces in `Space.tsx` (`Nebula`, `TwinklingStars`, `ShootingStars`, `FloatingRobot`) expect the orthographic, 1-unit-per-pixel camera `PaperEarthScene` uses. `SPACE_BACKGROUND` is the CSS background, and `globePlacement()` gives the peek/full size and position in pixels for an orthographic camera.

## Files

- `PaperEarth.tsx`: the globe, clouds, glow and the ready-made scene.
- `Space.tsx`: the sky (nebula, twinkling star layers with parallax, shooting stars, floating robot) and the reduced-motion hook. Shader uniforms are written through `material.uniforms` in `useFrame`, because the material keeps its own copies of the uniform entries and a reassigned `.value` on the original object never reaches it.
- `earth.ts`: the geometry. `isLand(lat, lon)`, `terrainAt()`, `latLonToVector()` and `buildPaperEarth()`. Longitude 0 faces +z, 90°E faces +x, y is up.
- `landMask.ts`: **generated**, don't edit. A 1° land/sea grid from Natural Earth (public domain). Rebuild with `py -3 tools/build_land_mask.py`.
- `earth.test.ts`: checks that real places land on land or sea, the coordinates round-trip, and the geometry stays a sphere.
