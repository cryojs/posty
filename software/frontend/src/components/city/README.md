# Paper city

A living paper model of Paris around a crossroads, on an evening sky. Buildings are folded from coloured card: Haussmann blocks in honey stone with zinc-blue mansard roofs and terracotta chimneys, plus pastel gables and shops with café awnings in the airmail colours. The Eiffel Tower, folded from kraft card with a tricolore on top, stands on the skyline. There are zebra crossings, traffic lights, street lamps with pools of light, market stalls, green paper trees, and coloured paper cars, buses, people and birds. Three Postys (red, blue and yellow) do their rounds on the pavement. It's the home page's background (`src/pages/Home.tsx`).

The model never shows an edge: paper ground runs to the horizon, the roads carry on, and rows of low Haussmann blocks (`Surroundings`, instanced) fade into haze that matches the sky dome (`SkyDome`) at the horizon. The camera is a low postcard view (`CAM_FOV`, `CAM_R`, `CAM_EL`), and the ring keeps clear of wherever it orbits on the current screen size.

It's alive:
- The traffic lights run a cycle: east–west green, amber, north–south green, amber, then a walk phase.
- Cars and buses stop at the line on red, queue behind each other and drive off on green. They only enter the crossroads when it's empty of cross traffic and nobody is on a zebra, and brake for anyone in front of them. A car that drives off the end comes back on at the far end only when its lane is clear.
- 5 to 7 passers-by at a time. Each walks in from the end of one pavement, crosses the zebras their trip needs (in single file, on the walk signal), and walks out at the end of another road, where they disappear. A new one sets off from a road end once there's room.
- People keep right, queue behind whoever is in front, and step round anyone coming the other way. The Posty Bots all go round the same way, so they never meet head-on.
- Paper birds fly down the street canyons above the roads, so they never hit a building.
- The camera drifts slowly round the model and leans with the mouse.

Visitors whose system asks for reduced motion get a still scene.

**See it:** `npm run dev`, then open <http://localhost:5173/city>.

## Use it

```tsx
import { PaperCityScene } from '../components/city/PaperCity';

<div className="relative h-dvh overflow-hidden">
  <PaperCityScene className="absolute inset-0" />
  {/* logo, log in, buttons… */}
</div>
```

## Files

- `PaperCity.tsx`: the scene (ground, buildings, street furniture, vehicles, people, Posty Bot, birds, camera).
- `traffic.ts`: the rules, with no React or three: the signal cycle, vehicles (`stepVehicles`), walkers (`stepWalkers`) and the coming-and-going crowd (`makeCrowd`, `stepCrowd`). Tested in `traffic.test.ts`, including a five-minute run of six random cities that checks no vehicle ever touches a person, vehicles never overlap or share the crossroads with cross traffic, traffic never gridlocks, and the crowd stays at 5 to 7. An occasional brush of shoulders at a busy corner is allowed.
- `cityTextures.ts`: canvas-drawn paper: building faces (colour + emissive maps for lit windows), road, bus sides, lamp glow.

To change the skyline, edit `cityPlan()` in `PaperCity.tsx`. Hand-placed buildings near the crossroads come first, then a filler ring further out. The corner nearest the camera is kept low so it doesn't hide the crossroads.
