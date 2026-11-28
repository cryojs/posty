"""Bake the TMU zoom's map layers (province, city, street) into src/components/locate/tmuMap.json.

All coordinates are local meters (x east, y north) around the ENG building at 43.6577, -79.3773.

Inputs (download once into two folders):
  ne/   Natural Earth GeoJSON (public domain) from github.com/nvkelso/natural-earth-vector/geojson:
        ne_10m_land, ne_10m_lakes, ne_50m_admin_0_boundary_lines_land, ne_50m_admin_1_states_provinces_lines
  osm/  OpenStreetMap (ODbL, credit "© OpenStreetMap contributors") from the Overpass API:
        street.json  (way["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|living_street|pedestrian)$"](43.6497,-79.3893,43.6657,-79.3653);
                      way["building"](43.6517,-79.3853,43.6637,-79.3693); out geom;)
        city.json    (way["highway"~"^(motorway|trunk|primary)$"](43.58,-79.64,43.86,-79.12); out geom;)
        lake.json    (rel["natural"="water"]["name"="Lake Ontario"]; way(r)(43.55,-79.70,43.90,-79.05); out geom;)

Run:  python3 tools/bake_tmu_map.py ne osm src/components/locate/tmuMap.json
"""
import json, math, sys
ne, osm, out = sys.argv[1:4]
LAT0, LON0 = 43.6577, -79.3773
KX = math.cos(math.radians(LAT0)) * 111320.0
KY = 110540.0
def loc(lon, lat): return ((lon - LON0) * KX, (lat - LAT0) * KY)

def dp(pts, tol):
    if len(pts) < 3: return pts
    keep = [False]*len(pts); keep[0] = keep[-1] = True
    stack = [(0, len(pts)-1)]
    while stack:
        a, b = stack.pop()
        ax, ay = pts[a]; bx, by = pts[b]; dx, dy = bx-ax, by-ay; L = math.hypot(dx, dy) or 1e-9
        best, bi = -1, -1
        for i in range(a+1, b):
            px, py = pts[i]
            d = abs(dy*(px-ax) - dx*(py-ay)) / L if (dx or dy) else math.hypot(px-ax, py-ay)
            if d > best: best, bi = d, i
        if best > tol:
            keep[bi] = True; stack += [(a, bi), (bi, b)]
    return [p for p, k in zip(pts, keep) if k]

def pack(pts, q, closed=False, minpts=2):
    flat = []; last = None
    for x, y in pts:
        c = (round(x/q), round(y/q))
        if c == last: continue
        flat += c; last = c
    return flat if len(flat) >= minpts*2 else None

def rings(path):
    out_ = []
    for f in json.load(open(path))['features']:
        g = f['geometry']
        if not g: continue
        if g['type'] == 'Polygon': out_ += [(f['properties'], r) for r in g['coordinates']]
        elif g['type'] == 'MultiPolygon': out_ += [(f['properties'], r) for p in g['coordinates'] for r in p]
        elif g['type'] == 'LineString': out_.append((f['properties'], g['coordinates']))
        elif g['type'] == 'MultiLineString': out_ += [(f['properties'], l) for l in g['coordinates']]
    return out_

def clamp_ring(r, box):
    x0, y0, x1, y1 = box
    return [(min(x1, max(x0, x)), min(y1, max(y0, y))) for x, y in r]

def inbox(r, box):
    x0, y0, x1, y1 = box
    return any(x0 <= x <= x1 and y0 <= y <= y1 for x, y in r)

# ---------- province: lon -98..-64, lat 36..58
PBOX_LL = (-98, 36, -64, 58)
pbox = (*loc(PBOX_LL[0], PBOX_LL[1]), *loc(PBOX_LL[2], PBOX_LL[3]))
Q1, T1 = 500, 1500
def poly_layer(path, minpts=4):
    res = []
    for _, r in rings(path):
        if not inbox(r, PBOX_LL): continue
        p = pack(dp(clamp_ring([loc(*c[:2]) for c in r], pbox), T1), Q1, minpts=minpts)
        if p: res.append(p)
    return res
def line_layer(path):
    res = []
    for _, l in rings(path):
        pts = [loc(*c[:2]) for c in l if PBOX_LL[0]-2 <= c[0] <= PBOX_LL[2]+2 and PBOX_LL[1]-2 <= c[1] <= PBOX_LL[3]+2]
        p = pack(dp(pts, T1), Q1)
        if p: res.append(p)
    return res
province = {
    'q': Q1,
    'land': poly_layer(f'{ne}/ne_10m_land.geojson'),
    'lakes': [r for r in poly_layer(f'{ne}/ne_10m_lakes.geojson') if len(r) >= 12],
    'borders': line_layer(f'{ne}/ne_50m_admin_0_boundary_lines_land.geojson'),
    'provinces': line_layer(f'{ne}/ne_50m_admin_1_states_provinces_lines.geojson'),
}

# ---------- city: highways + assembled shoreline
city_raw = json.load(open(f'{osm}/city.json'))['elements']
Q2, T2 = 10, 12
hwy, main, coast = [], [], []
for e in city_raw:
    t = e.get('tags', {}); g = [loc(p['lon'], p['lat']) for p in e['geometry']]
    if t.get('natural') == 'coastline': coast.append(g)
    elif t.get('highway') in ('motorway', 'trunk'):
        p = pack(dp(g, T2), Q2)
        if p: hwy.append(p)
    elif t.get('highway') == 'primary':
        p = pack(dp(g, T2), Q2)
        if p: main.append(p)
# Lake Ontario's member ways near Toronto: chain them (either direction) into lines and rings
coast = [[loc(p['lon'], p['lat']) for p in e['geometry']] for e in json.load(open(f'{osm}/lake.json'))['elements']]
key = lambda p: (round(p[0], 1), round(p[1], 1))
chains = [list(w) for w in coast]
merged = True
while merged:
    merged = False
    for i in range(len(chains)):
        c = chains[i]
        if key(c[0]) == key(c[-1]): continue
        for j in range(len(chains)):
            if j == i: continue
            d = chains[j]
            if key(d[0]) == key(d[-1]): continue
            if key(c[-1]) == key(d[0]): chains[i] = c + d[1:]
            elif key(c[-1]) == key(d[-1]): chains[i] = c + d[::-1][1:]
            elif key(c[0]) == key(d[-1]): chains[i] = d + c[1:]
            elif key(c[0]) == key(d[0]): chains[i] = d[::-1] + c[1:]
            else: continue
            chains.pop(j); merged = True; break
        if merged: break
islands = [c for c in chains if key(c[0]) == key(c[-1])]
# open pieces of the mainland shore, each run west to east, ordered west to east
shore = [c if c[0][0] <= c[-1][0] else c[::-1] for c in chains if key(c[0]) != key(c[-1])]
shore.sort(key=lambda c: c[0][0])
print('coast chains', len(chains), 'islands', len(islands), 'open', len(shore), [ (round(c[0][0]),round(c[-1][0])) for c in shore])
# mainland: west-to-east shore, then close along the top (land is north of the lake)
top = 60000
main_line = [p for c in shore for p in c]
mainland = main_line + [(main_line[-1][0], top), (main_line[0][0], top)]
city = {
    'q': Q2,
    'land': [pack(dp(mainland, T2), Q2, minpts=3)],
    'islands': [p for p in (pack(dp(c, T2), Q2, minpts=3) for c in islands) if p],
    'hwy': hwy,
    'main': main,
}

# ---------- street: roads by class + buildings
street_raw = json.load(open(f'{osm}/street.json'))['elements']
Q3, T3 = 1, 0.6
major, minor, ped, buildings = [], [], [], []
names = {}
eng = None
for e in street_raw:
    t = e.get('tags', {}); g = [loc(p['lon'], p['lat']) for p in e['geometry']]
    hw = t.get('highway')
    if 'building' in t:
        p = pack(dp(g, T3), Q3, minpts=3)
        if p:
            if e['id'] == 23447525: eng = g
            buildings.append(p)
        continue
    p = pack(dp(g, T3), Q3)
    if not p: continue
    if hw in ('primary', 'secondary', 'tertiary', 'motorway', 'trunk'): major.append(p)
    elif hw == 'pedestrian': ped.append(p)
    else: minor.append(p)
    n = t.get('name')
    if n: names.setdefault(n, []).append(p)

# ENG footprint: oriented box -> floor-plan origin (north end, Church St side) and bearing of map +x
best = None
for k in range(1500, 1750):
    a = math.radians(k / 10); u = (math.sin(a), math.cos(a)); v = (u[1], -u[0])
    s = [x*u[0] + y*u[1] for x, y in eng]; tt = [x*v[0] + y*v[1] for x, y in eng]
    area = (max(s)-min(s)) * (max(tt)-min(tt))
    if best is None or area < best[0]: best = (area, k/10, min(s), max(s), min(tt), max(tt), u, v)
_, bearing, s0, s1, t0, t1, u, v = best
origin = (s0*u[0] + t1*v[0], s0*u[1] + t1*v[1])  # v points west, so the Church St (west) side is max t
print('ENG box', round(s1-s0, 1), 'x', round(t1-t0, 1), 'bearing', bearing, 'origin', [round(c, 1) for c in origin])

# street-name labels: midpoint and angle of each named street's longest stretch near ENG
LABELS = {'Church Street': 'Church St', 'Gould Street': 'Gould St', 'Yonge Street': 'Yonge St', 'Dundas Street East': 'Dundas St E',
          'Gerrard Street East': 'Gerrard St E', 'Jarvis Street': 'Jarvis St', 'Bond Street': 'Bond St', 'Mutual Street': 'Mutual St',
          'Victoria Street': 'Victoria St', 'Carlton Street': 'Carlton St', 'Shuter Street': 'Shuter St'}
labels = []
for full, short in LABELS.items():
    best = None
    for e in street_raw:
        if e.get('tags', {}).get('name') != full or 'highway' not in e.get('tags', {}): continue
        g = [loc(p['lon'], p['lat']) for p in e['geometry']]
        for (x0, y0), (x1, y1) in zip(g, g[1:]):
            mx, my = (x0+x1)/2, (y0+y1)/2
            L = math.hypot(x1-x0, y1-y0)
            score = L - 0.15 * math.hypot(mx, my)
            if L > 25 and (best is None or score > best[0]): best = (score, mx, my, math.atan2(y1-y0, x1-x0))
    if best:
        a = best[3]
        if a > math.pi/2: a -= math.pi
        if a < -math.pi/2: a += math.pi
        labels.append({'t': short, 'x': round(best[1]), 'y': round(best[2]), 'a': round(a, 3)})
print('labels', [l['t'] for l in labels])

data = {
    'center': [LAT0, LON0],
    'province': province, 'city': city,
    'street': {'q': Q3, 'major': major, 'minor': minor, 'ped': ped, 'buildings': buildings,
               'eng': pack(eng, Q3, minpts=3), 'labels': labels},
    'eng': {'origin': [round(origin[0], 2), round(origin[1], 2)], 'bearing': bearing},
}
json.dump(data, open(out, 'w'), separators=(',', ':'))
for k in ('province', 'city', 'street'): print(k, len(json.dumps(data[k], separators=(',', ':'))))
print('street names', sorted(n for n in names if len(names[n]) > 0)[:60])
