# Paper city

A living, illustrated paper Paris around a crossroads under a light blue sky. Buildings are upright 2D facades with ink outlines, white die-cut edges, pastel walls, zinc-blue or terracotta roofs, dormer windows, balconies, and striped café awnings. Cars and buses are side-view cutouts, and the trees reuse the original Posty landscape illustrations. The Eiffel Tower, birds, pedestrians, and market stands are flat illustrations with matching die-cut edges. A small plaza keeps the tower visible to the left of the crossroads. The scene is the home page background (`src/pages/Home.tsx`).

`cityCutouts.ts` draws the facades, vehicles, tower, birds, pedestrians, and market stalls, using the original landscape's `makeCutout` renderer for paper borders and shadows. Standees face the camera around their vertical axis; vehicle artwork flips so its nose points in its direction of travel on screen. The traffic simulation and collision footprints are independent of the artwork.

The model never shows an edge: paper ground and roads continue to the horizon, and instanced illustrated facades form distant layers that fade into the daylight haze. The camera stays low enough to show the skyline and steps back on narrow screens; the foreground outside the city stays open so it does not obscure the crossroads.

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
- `cityCutouts.ts`: illustrated building and vehicle silhouettes, windows, balconies, and shopfronts.
- `cityTextures.ts`: paper grain, road texture, and lamp glow.
- `../home/cutouts.ts`: shared die-cut paper renderer and tree illustrations.

To change the skyline, edit `cityPlan()` in `PaperCity.tsx`. Hand-placed buildings near the crossroads come first, then a filler ring further out. The corner nearest the camera is kept low so it doesn't hide the crossroads.
