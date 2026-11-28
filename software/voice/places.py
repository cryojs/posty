"""Named places on the floor (software/map/destinations.json) and how to match what people say.

Landmarks saved in the control room on the robot's own SLAM map (web_bridge,
/web/landmarks) join them, and win when a name matches both.

Speech comes out as "Room B.", "the north lobby", "room bee"... This turns it
into one of the destination keys, and converts between floor-plan coordinates
(what destinations.json and the control room use) and the robot's map, using
the alignment the robot publishes on /web/alignment.
"""

import difflib
import json
import math
import re
from pathlib import Path

DESTINATIONS = Path(__file__).resolve().parents[1] / 'map' / 'destinations.json'
HOME = 'north_lobby'  # where Posty docks (the control room's "home")

ALIASES = {'home': HOME, 'dock': HOME, 'base': HOME, 'lobby': HOME, 'front desk': HOME}
LETTERS = {'ay': 'a', 'bee': 'b', 'be': 'b', 'see': 'c', 'sea': 'c', 'dee': 'd', 'ee': 'e',
           'eff': 'f', 'gee': 'g', 'aitch': 'h'}  # letters as speech-to-text sometimes spells them
FILLER = {'the', 'to', 'please', 'posty'}


LANDMARK = 'landmark_'  # key prefix for landmarks, so they never clash with a room's key
_LABELS = {}  # landmark key -> its name as typed in the control room ("Whiteboard")


def spoken(key):
    """'room_b' -> 'Room B', how a place is said back to people."""
    if key in _LABELS:
        return _LABELS[key]
    return ' '.join(w.upper() if len(w) == 1 else w.capitalize() for w in key.split('_'))


def normalize(text):
    words = re.sub(r'[^a-z0-9 ]+', ' ', text.lower()).split()
    return ' '.join(LETTERS.get(w, w) for w in words if w not in FILLER)


class Places:
    def __init__(self, path=DESTINATIONS):
        data = json.loads(Path(path).read_text())
        self.rooms = {key: (d['x_m'], d['y_m']) for key, d in data['destinations'].items()}
        self.points = dict(self.rooms)
        self.landmark_json = None

    def set_landmarks(self, landmarks, alignment):
        """Landmarks from /web/landmarks (robot map meters) -> places on the floor plan, listed first."""
        points = {}
        for item in landmarks:
            try:
                key = LANDMARK + str(item['id'])
                points[key] = alignment.to_plan(float(item['x']), float(item['y']))
                _LABELS[key] = str(item['name'])
            except (KeyError, TypeError, ValueError):
                continue  # one bad entry shouldn't hide the rest
        # the floor-plan rooms only mean something on this map when align_maps has placed the plan on it;
        # on a bare SLAM map with landmarks (like the control room shows it) they'd be out in the void
        rooms = self.rooms if alignment.aligned or not points else {}
        self.points = {**points, **rooms}

    def landmarks(self):
        return [key for key in self.points if key.startswith(LANDMARK)]

    def names(self):
        return [spoken(key) for key in self.points]

    def _by_words(self):
        """normalized name -> key; landmarks win over rooms with the same name."""
        words = {}
        for key in self.points:
            words.setdefault(normalize(spoken(key)) or key.replace('_', ' '), key)
        return words

    def find(self, said):
        """What someone said -> a destination key. Raises ValueError with the options."""
        text = normalize(said)
        by_words = self._by_words()
        key = by_words.get(text) or (ALIASES.get(text) if ALIASES.get(text) in self.points else None)
        if not key:
            close = difflib.get_close_matches(text, list(by_words), n=1, cutoff=0.6)
            key = by_words[close[0]] if close else None
        if not key:
            raise ValueError(f"I don't know a place called '{said}'. Posty can go to: "
                             + ', '.join(self.names()) + '.')
        return key

    def named_in(self, said):
        """The place named somewhere in a sentence ("move to room b now"), or None. No guessing."""
        text = f' {normalize(said)} '
        by_words = sorted(self._by_words().items(), key=lambda w: -len(w[0]))
        for words, key in by_words:
            if f' {words} ' in text:
                return key
        for alias, key in ALIASES.items():
            if f' {alias} ' in text and key in self.points:
                return key
        return None

    def nearest(self, x, y):
        """(key, distance in m) of the named place closest to a floor-plan point."""
        key = min(self.points, key=lambda k: math.dist(self.points[k], (x, y)))
        return key, math.dist(self.points[key], (x, y))


class Alignment:
    """Floor plan -> robot map:  map = scale * R(theta) * plan + t  (same as src/robot/ros/alignment.ts)."""

    def __init__(self, scale=1.0, theta_rad=0.0, tx_m=0.0, ty_m=0.0, aligned=False, **_):
        self.scale, self.theta, self.tx, self.ty = scale, theta_rad, tx_m, ty_m
        self.aligned = bool(aligned)

    def to_map(self, x, y):
        c, s = math.cos(self.theta), math.sin(self.theta)
        return self.scale * (c * x - s * y) + self.tx, self.scale * (s * x + c * y) + self.ty

    def to_plan(self, x, y):
        c, s = math.cos(self.theta), math.sin(self.theta)
        x, y = (x - self.tx) / self.scale, (y - self.ty) / self.scale
        return c * x + s * y, -s * x + c * y
