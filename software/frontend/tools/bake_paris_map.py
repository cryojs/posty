"""Bake the Paris zoom's map layers (country, city, street) into src/components/locate/parisMap.json.

The home page's paper city is Paris, and Order zooms out from it level by level:
the streets round the Eiffel Tower -> Paris -> France -> the globe. All coordinates are
local meters (x east, y north) around the Eiffel Tower at 48.8584, 2.2945.

Inputs (download once into two folders):
  ne/   Natural Earth GeoJSON (public domain) from github.com/nvkelso/natural-earth-vector/geojson:
        ne_10m_land, ne_10m_lakes, ne_50m_admin_0_boundary_lines_land, ne_10m_rivers_lake_centerlines,
        ne_10m_admin_1_states_provinces_lines
  osm/  OpenStreetMap (ODbL, credit "© OpenStreetMap contributors") from the Overpass API:
        street.json     (way["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|living_street|pedestrian|footway)$"](48.8494,2.2808,48.8674,2.3082);
                         way["building"](48.8514,2.2838,48.8654,2.3052); way["leisure"="park"](48.8494,2.2808,48.8674,2.3082);
                         way["waterway"="river"](48.84,2.26,48.88,2.33); way["man_made"="tower"]["name"="Tour Eiffel"]; out geom;)
        city_hwy.json   (way["highway"~"^(motorway|trunk)$"](48.72,2.08,49.00,2.58); out geom;)
        city_main.json  (way["highway"="primary"](48.80,2.22,48.92,2.44); out geom;)
        city_river.json (way["waterway"="river"]["name"~"^(La Seine|La Marne)$"](48.68,2.00,49.04,2.65); out geom;)

Run:  python3 tools/bake_paris_map.py ne osm src/components/locate/parisMap.json
"""
import json, math, sys

ne, osm, out = sys.argv[1:4]
LAT0, LON0 = 48.8584, 2.2945
KX = math.cos(math.radians(LAT0)) * 111320.0
KY = 110540.0


def loc(lon, lat):
    return ((lon - LON0) * KX, (lat - LAT0) * KY)


def dp(pts, tol):
    """Douglas-Peucker."""
    if len(pts) < 3:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        ax, ay = pts[a]
        bx, by = pts[b]
        dx, dy = bx - ax, by - ay
        L = math.hypot(dx, dy) or 1e-9
        best, bi = -1, -1
        for i in range(a + 1, b):
            px, py = pts[i]
            # a closed ring starts and ends on the same point: measure from that point instead
            d = abs(dy * (px - ax) - dx * (py - ay)) / L if (dx or dy) else math.hypot(px - ax, py - ay)
            if d > best:
                best, bi = d, i
        if best > tol:
            keep[bi] = True
            stack += [(a, bi), (bi, b)]
    return [p for p, k in zip(pts, keep) if k]


def pack(pts, q, minpts=2):
    flat, last = [], None
    for x, y in pts:
        c = (round(x / q), round(y / q))
        if c == last:
            continue
        flat += c
        last = c
    return flat if len(flat) >= minpts * 2 else None


def features(path):
    res = []
    for f in json.load(open(path))['features']:
        g = f['geometry']
        if not g:
            continue
        if g['type'] == 'Polygon':
            res += g['coordinates']
        elif g['type'] == 'MultiPolygon':
            res += [r for p in g['coordinates'] for r in p]
        elif g['type'] == 'LineString':
            res.append(g['coordinates'])
        elif g['type'] == 'MultiLineString':
            res += g['coordinates']
    return res


# ---------- country: France and its neighbours, lon -8..12, lat 40..54
BOX = (-8, 40, 12, 54)
box = (*loc(BOX[0], BOX[1]), *loc(BOX[2], BOX[3]))
Q1, T1 = 500, 1500


def near(r):
    return any(BOX[0] - 2 <= c[0] <= BOX[2] + 2 and BOX[1] - 2 <= c[1] <= BOX[3] + 2 for c in r)


def clamp(r):
    x0, y0, x1, y1 = box
    return [(min(x1 + 4e5, max(x0 - 4e5, x)), min(y1 + 4e5, max(y0 - 4e5, y))) for x, y in r]


def polys(path, minpts=4):
    res = []
    for r in features(path):
        if not near(r):
            continue
        p = pack(dp(clamp([loc(*c[:2]) for c in r]), T1), Q1, minpts=minpts)
        if p:
            res.append(p)
    return res


def lines(path):
    res = []
    for l in features(path):
        pts = [loc(*c[:2]) for c in l if BOX[0] - 2 <= c[0] <= BOX[2] + 2 and BOX[1] - 2 <= c[1] <= BOX[3] + 2]
        p = pack(dp(pts, T1), Q1)
        if p:
            res.append(p)
    return res


country = {
    'q': Q1,
    'land': polys(f'{ne}/ne_10m_land.geojson'),
    'lakes': [r for r in polys(f'{ne}/ne_10m_lakes.geojson') if len(r) >= 12],
    'borders': lines(f'{ne}/ne_50m_admin_0_boundary_lines_land.geojson'),
    'rivers': lines(f'{ne}/ne_10m_rivers_lake_centerlines.geojson'),
}

# ---------- city: motorways (the Périphérique), main roads and the Seine
Q2, T2 = 10, 12


def ways(path, keep=lambda t: True):
    res = []
    for e in json.load(open(path))['elements']:
        if e.get('type') != 'way' or not keep(e.get('tags', {})):
            continue
        p = pack(dp([loc(p['lon'], p['lat']) for p in e['geometry']], T2), Q2)
        if p:
            res.append(p)
    return res


city = {
    'q': Q2,
    'hwy': ways(f'{osm}/city_hwy.json'),
    'main': ways(f'{osm}/city_main.json'),
    'river': ways(f'{osm}/city_river.json'),
}

# ---------- street: roads by class, buildings, parks, the Seine and the tower
street_raw = [e for e in json.load(open(f'{osm}/street.json'))['elements'] if e.get('type') == 'way']
Q3, T3 = 1, 0.6
major, minor, ped, buildings, parks, river, tower = [], [], [], [], [], [], None
for e in street_raw:
    t = e.get('tags', {})
    g = [loc(p['lon'], p['lat']) for p in e['geometry']]
    if t.get('man_made') == 'tower':
        tower = pack(dp(g, T3), Q3, minpts=3)
        continue
    if t.get('waterway') == 'river':
        p = pack(dp(g, 2), Q3)
        if p:
            river.append(p)
        continue
    if t.get('leisure') == 'park':
        p = pack(dp(g, T3), Q3, minpts=3)
        if p:
            parks.append(p)
        continue
    if 'building' in t:
        p = pack(dp(g, T3), Q3, minpts=3)
        if p:
            buildings.append(p)
        continue
    hw = t.get('highway')
    p = pack(dp(g, T3), Q3)
    if not p:
        continue
    if hw in ('primary', 'secondary', 'tertiary', 'motorway', 'trunk'):
        major.append(p)
    elif hw in ('pedestrian', 'footway'):
        ped.append(p)
    else:
        minor.append(p)

LABELS = {'Avenue Gustave Eiffel': 'av. gustave eiffel', 'Quai Branly': 'quai branly', 'Avenue de la Bourdonnais': 'av. de la bourdonnais',
          'Avenue de Suffren': 'av. de suffren', 'Pont d’Iéna': "pont d'iéna", "Pont d'Iéna": "pont d'iéna", 'Avenue Rapp': 'av. rapp',
          'Quai Jacques Chirac': 'quai jacques chirac'}
labels, seen = [], set()
for full, short in LABELS.items():
    if short in seen:
        continue
    best = None
    for e in street_raw:
        if e.get('tags', {}).get('name') != full or 'highway' not in e.get('tags', {}):
            continue
        g = [loc(p['lon'], p['lat']) for p in e['geometry']]
        for (x0, y0), (x1, y1) in zip(g, g[1:]):
            mx, my = (x0 + x1) / 2, (y0 + y1) / 2
            L = math.hypot(x1 - x0, y1 - y0)
            score = L - 0.15 * math.hypot(mx, my)
            if L > 25 and (best is None or score > best[0]):
                best = (score, mx, my, math.atan2(y1 - y0, x1 - x0))
    if best:
        a = best[3]
        if a > math.pi / 2:
            a -= math.pi
        if a < -math.pi / 2:
            a += math.pi
        labels.append({'t': short, 'x': round(best[1]), 'y': round(best[2]), 'a': round(a, 3)})
        seen.add(short)

data = {
    'center': [LAT0, LON0],
    'country': country,
    'city': city,
    'street': {'q': Q3, 'major': major, 'minor': minor, 'ped': ped, 'buildings': buildings, 'parks': parks,
               'river': river, 'tower': tower, 'labels': labels},
}
json.dump(data, open(out, 'w'), separators=(',', ':'))
print('country', {k: len(v) for k, v in country.items() if isinstance(v, list)})
print('city', {k: len(v) for k, v in city.items() if isinstance(v, list)})
print('street', {k: (len(v) if isinstance(v, list) else bool(v)) for k, v in data['street'].items() if k != 'q'}, 'labels', [l['t'] for l in labels])
