"""Named spots on the robot's own SLAM map ("landmarks"), saved next to that map.

The control room drops one where the robot stands ("save this spot"), and Nav2
can then drive back to it. They are kept in map-frame meters, so they belong to
one saved map: robot.launch.py keeps them in landmarks.json beside map.yaml
(~/hotelbot_maps/floor_<n>/landmarks.json).

web_bridge serves them over rosbridge:
    web/landmarks      {"landmarks": [{"id", "name", "x", "y", "theta"}]}   latched
    web/landmark_edit  {"op": "add", "name", "x", "y", "theta"}  or  {"op": "remove", "id"}
"""

import json
import math
import os
import re

MAX_NAME = 40
MAX_LANDMARKS = 100


def slug(name):
    return re.sub(r'[^a-z0-9]+', '_', name.lower()).strip('_')


class Landmarks:
    def __init__(self, path):
        self.path = os.path.expanduser(path) if path else ''
        self.items = []
        self.problem = None  # why the saved file could not be read, if it couldn't
        if self.path and os.path.exists(self.path):
            try:
                with open(self.path) as f:
                    for item in json.load(f).get('landmarks', []):
                        try:
                            self.items.append(clean(item))
                        except (ValueError, AttributeError):
                            pass  # skip one bad entry, keep the rest
            except (OSError, ValueError, AttributeError) as e:
                self.problem = f'could not read {self.path}: {e}'

    def json(self):
        return json.dumps({'landmarks': self.items})

    def edit(self, text):
        """Apply one web/landmark_edit message. Returns a short result for the log; raises ValueError."""
        try:
            message = json.loads(text)
        except ValueError:
            raise ValueError('not JSON') from None
        if not isinstance(message, dict):
            raise ValueError('expected an object')
        op = message.get('op')
        if op == 'add':
            item = clean(message)
            others = [i for i in self.items if i['id'] != item['id']]  # same name: move it
            if len(others) >= MAX_LANDMARKS:
                raise ValueError(f'at most {MAX_LANDMARKS} landmarks')
            self.items = others + [item]
            result = f"saved {item['name']} at ({item['x']:.2f}, {item['y']:.2f})"
        elif op == 'remove':
            before = len(self.items)
            self.items = [i for i in self.items if i['id'] != message.get('id')]
            if len(self.items) == before:
                raise ValueError(f"no landmark {message.get('id')!r}")
            result = f"removed {message.get('id')}"
        else:
            raise ValueError(f'unknown op {op!r}')
        self.save()
        return result

    def save(self):
        if not self.path:
            return
        os.makedirs(os.path.dirname(self.path) or '.', exist_ok=True)
        tmp = self.path + '.tmp'
        with open(tmp, 'w') as f:
            json.dump({'frame': 'map', 'landmarks': self.items}, f, indent=2)
        os.replace(tmp, self.path)  # never leave a half-written file


def clean(item):
    name = str(item.get('name', '')).strip()[:MAX_NAME]
    if not slug(name):
        raise ValueError('a landmark needs a name')
    values = [item.get(k, 0.0) for k in ('x', 'y', 'theta')]
    if not all(isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) for v in values):
        raise ValueError('x, y and theta must be numbers')
    x, y, theta = values
    return {'id': slug(name), 'name': name, 'x': round(x, 3), 'y': round(y, 3), 'theta': round(theta, 4)}
