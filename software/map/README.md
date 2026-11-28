# ENG lower ground floor map (issue #2)

Occupancy grid and named destinations for the hackathon venue:
George Vari Engineering and Computing Centre (ENG), 245 Church St, lower ground floor.

| File | For | What it is |
|---|---|---|
| `eng_lg.pgm` + `eng_lg.yaml` | robot | Occupancy grid, ROS `map_server` format. 0 = blocked, 254 = free, 0.121 m per cell |
| `destinations.json` | robot | Named goals in meters (map frame) and source pixels |
| `eng_lg_labelled.png` | humans | Same map with rooms, destinations, a 5 m grid, a scale bar and a north arrow |
| `eng_lg_source.png` | input | The original floor plan image (1200×408) |
| `build_map.py` | | Regenerates every output above from the source image |
| `check_map.py` | | Checks that every destination can be reached from `north_lobby` |
| `render_plan.py` | | Renders `eng_lg_plan.png` (poster for slides / Devpost) and the web app's floor texture and packed grid |
| `hotelbot_slam.pgm` + `.yaml` | web app | The robot's lidar map (Olivier's slam_toolbox run, 0.05 m per cell, robot map frame) |
| `pack_slam_map.py` | | Packs it into `../frontend/src/data/slamMapGrid.ts` (the web app's lidar map: **layers ▾ → map** in the control room, or `?map=lidar`) |
| `eng_lg_plan.png` | humans | Presentable floor plan: rooms tinted, walls dark, seating light, destinations labelled |

```bash
python3 build_map.py            # needs numpy + Pillow
python3 check_map.py 0.20       # pass the robot radius in meters
python3 render_plan.py          # poster + frontend assets (run after build_map.py)
```

## Map frame

- Origin `(0, 0)`: the outer corner of the building at the north end, on the Church St side.
- `+x` runs south along the building, left to right on the plan. The building is about 134 m long.
- `+y` runs east from Church St toward Mutual St, bottom to top on the plan. The building is about 34 m wide.
- Each cell is one pixel of the source plan: `METERS_PER_PIXEL = 0.121`.

## Where the data came from

### Floor plan
The plan is from a TMU Facilities notice about ceiling work on the ENG lower ground floor:
- Page: https://www.torontomu.ca/facilities-management-development/facilities-help-desk/alerts/2025/12/eng-ceiling-replacement/
- Image: https://www.torontomu.ca/content/dam/facilities-management-development/facilities-services/service-alerts/eng-lg-ceiling.jpg (1200×408)

`eng_lg_source.png` is that image at its original size. On the plan, north points left, Mutual St is along the top and Church St is along the bottom.

The red areas on the plan mark the ceiling work zones. The notice says they cover classrooms ENG-LG-21 and ENG-LG-24 and parts of the north and south corridors. `build_map.py` treats red as open floor.

### Scale (meters per pixel)
The plan has no scale bar, so the scale comes from the building's real outline in OpenStreetMap.

1. Look up the building's outline through OpenStreetMap's Nominatim search (it returns the footprint polygon as lat/lon points):
   https://nominatim.openstreetmap.org/search?q=245+Church+Street,+Toronto&format=json&polygon_geojson=1
   The result is OSM way 23447525, "George Vari Engineering and Computing Centre": https://www.openstreetmap.org/way/23447525
2. Convert the lat/lon corners to meters with an equirectangular projection (R = 6,371,000 m). Use the straight Mutual St wall as the long axis:
   - length along the building: 135.6 m
   - width from Church St to Mutual St: 33.6 m
3. Measure the building's outer frame on the plan image in pixels: x from 42 to 1152 (1111 px), y from 65 to 344 (280 px).
4. Divide:
   - length: 135.6 m / 1111 px = 0.1221 m/px
   - width: 33.6 m / 280 px = 0.1200 m/px

   The two estimates agree within about 1.5%. The map uses **0.121 m/px**.

**Check on site.** The OSM outline is the building's footprint at street level. Measure one long corridor on the day, then update `METERS_PER_PIXEL` in `build_map.py` and rerun the script.

## How the grid is made

1. Any dark pixel on the plan is marked as blocked. That includes walls, columns, seating and stairs.
2. Red overlay pixels are marked as free floor.
3. **Doors are cut open by hand.** The plan draws walls straight across most doorways and draws the door leaves inside the rooms, so no door shows up as a gap. Each door is a rectangle in the `DOORS` list in `build_map.py`. These rectangles show in green on the labelled map.
4. The image is cropped to the building frame. The final grid is 1111 × 280 cells.

`check_map.py` grows every wall by the robot's radius and then runs a flood fill from `north_lobby`. With a 0.20 m radius, every destination is reachable.

## Destinations

| Name | x (m) | y (m) | Notes |
|---|---|---|---|
| north_lobby | 6.47 | 16.88 | North end, by the stairs |
| room_a | 8.53 | 21.36 | Classroom, Mutual St side |
| room_b | 19.54 | 21.36 | Classroom, Mutual St side |
| room_g | 16.76 | 12.40 | Classroom, Church St side |
| room_h | 29.22 | 12.40 | Classroom, Church St side |
| hall_c | 42.17 | 21.11 | Tiered lecture hall, at the front |
| hall_d | 60.32 | 21.11 | Tiered lecture hall, at the front |
| atrium | 53.06 | 14.46 | Open area in the middle of the floor |
| room_e | 85.12 | 21.72 | ENG-LG-21 or LG-24 |
| room_f | 96.01 | 21.72 | ENG-LG-21 or LG-24 (the other one) |
| south_corridor | 111.14 | 18.21 | South end of the main corridor |

Only rooms E and F have known room numbers. The other letters are placeholders, so rename them to the real room numbers once you're on site.

## Known limitations

- **Door positions are inferred from the drawing.** Check each one on site, and add or move entries in `DOORS` as needed.
- **Some areas have no doors cut.** The open area at the top right, the strong-floor lab (the dot grid is my guess at what it is) and the rooms along Church St in the middle are still sealed off.
- **The plan is a few years old.** It shows permanent features only, so furniture, event tables and crowds are not on the map.
- **Detail is limited.** At 0.12 m per cell, thin features are only 1–2 cells wide. The lidar should still handle avoiding local obstacles.
