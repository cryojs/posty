# Paper city

A living white-paper model city around a crossroads, modelled on an origami-city photo. It has folded-card towers with spires, stepped tops, gable roofs and cut-out window grids (some lit warm), zebra crossings, traffic lights, street lamps with pools of light, market stalls, paper trees, and paper cars, buses, people and birds. Posty Bot does its rounds on the pavement.

It's alive:
- The traffic lights run a cycle: east–west green, amber, north–south green, amber, then a walk phase.
- Cars and buses stop at the line on red, queue behind each other and drive off on green.
- People stroll the pavements, wait at the kerb, and cross on the zebra crossings during the walk phase. Posty Bot does the same.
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
- `traffic.ts`: the rules, with no React or three: the signal cycle, cars stopping and queueing (`stepVehicles`), and walkers waiting for the walk signal (`stepWalker`). Tested in `traffic.test.ts`.
- `cityTextures.ts`: canvas-drawn paper: building faces (colour + emissive maps for lit windows), road, bus sides, lamp glow.

To change the skyline, edit `cityPlan()` in `PaperCity.tsx`. Hand-placed buildings near the crossroads come first, then a filler ring further out. The corner nearest the camera is kept low so it doesn't hide the crossroads.
