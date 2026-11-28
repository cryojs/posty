"""What the person is looking at in the control room, so "Posty, go there" means something.

VoiceOS hears the words but can't see the screen. The control room fills that
gap: while it's open it publishes on /web/context (std_msgs/String, JSON) where
the mouse is on the map, the trip picked by clicking, and which tab is open
(src/robot/context.ts). Everything is in floor-plan meters, like destinations.json:

    {"page": "control", "panel": "deliver", "floor": 0, "sent_s": 1764300000.0,
     "cursor": {"x": 19.2, "y": 21.0, "place": "Room B", "idle_s": 1.4},
     "picked": {"x": 19.0, "y": 21.1, "label": "Room B"}}

`cursor.idle_s` is how long the mouse has been still, measured by the browser
when it sent the message, so the browser's and robot's clocks never need to agree.
The control room sends at least once a second while it's open.
"""

import json
import math
import re
import time

from places import spoken

CONTEXT_TOPIC = '/web/context'
#: no message for this long: the control room isn't open
STALE_S = 10.0
#: the mouse is "pointing" at something for this long after it last moved
POINTING_S = 45.0
#: a point this close to a named place counts as that place
SNAP_M = 2.5

# words around a destination that don't change where it is
FILLER = {'the', 'to', 'please', 'posty', 'over', 'right', 'go', 'take', 'send', 'deliver', 'drive', 'bring',
          'head', 'just', 'now', 'ok', 'okay', 'can', 'you', 'up', 'on', 'map'}
# what's left when someone means "the place I'm pointing at" rather than a place's name
DEICTIC = {'there', 'here', 'this', 'that', 'it', 'it there', 'this there', 'it here', 'this here',
           'this one', 'that one', 'this room', 'that room', 'this spot', 'that spot', 'this place', 'that place',
           'cursor', 'my cursor', 'pointer', 'my pointer', 'mouse', 'my mouse', 'selection', 'selected', 'spot',
           'where i m pointing', 'where im pointing', 'where i am pointing', 'where i m hovering',
           'where i am hovering', 'where i m looking', 'where my cursor is', 'where my mouse is',
           'where the cursor is', 'where the mouse is', 'spot i picked', 'spot i clicked', 'room i picked',
           'room i clicked', 'place i picked', 'what i m pointing at', 'what i picked', 'what i clicked'}


# any of these, in a sentence that names no place, means "where I'm pointing" ("come here", "move there")
POINTER_WORDS = re.compile(r'\b(?:there|here|this|that|cursor|mouse|pointer|pointing|pointed|hovering|highlighted'
                           r'|selected|picked|clicked)\b')


def mentions_pointer(said):
    return bool(POINTER_WORDS.search((said or '').lower()))


def is_deictic(said):
    """True for "there", "this room", "where I'm pointing"... (not "room B")."""
    words = re.sub(r'[^a-z ]+', ' ', (said or '').lower()).split()
    return ' '.join(w for w in words if w not in FILLER) in DEICTIC


class Target:
    """A spot on the floor plan someone pointed at, and the named place it is (or is near)."""

    def __init__(self, x, y, how, place_key=None, off_m=None, label=None):
        self.x, self.y, self.how = x, y, how  # how: 'pointer' or 'picked'
        self.place_key, self.off_m, self.label = place_key, off_m, label

    @property
    def name(self):
        if self.place_key and self.off_m is not None and self.off_m <= SNAP_M:
            return spoken(self.place_key)
        if self.label and not self.label.startswith('('):
            return self.label
        near = f' near {spoken(self.place_key)}' if self.place_key else ''
        return f'the spot you {"picked" if self.how == "picked" else "pointed at"}{near}'

    @property
    def is_place(self):
        return bool(self.place_key) and self.off_m is not None and self.off_m <= SNAP_M


class ScreenContext:
    """The latest /web/context, plus when it arrived (robot clock)."""

    def __init__(self, data=None, received=None):
        self.data = data or {}
        self.received = received

    @classmethod
    def from_message(cls, msg, received):
        try:
            data = json.loads(msg['data']) if msg else None
        except (TypeError, ValueError, KeyError):
            data = None
        return cls(data if isinstance(data, dict) else None, received if data else None)

    @property
    def age_s(self):
        return math.inf if self.received is None else max(0.0, time.time() - self.received)

    @property
    def open(self):
        """The control room is open somewhere and talking to the robot."""
        return self.age_s < STALE_S

    def _point(self, key):
        p = self.data.get(key)
        if isinstance(p, dict) and isinstance(p.get('x'), (int, float)) and isinstance(p.get('y'), (int, float)):
            return p
        return None

    def cursor(self):
        """The mouse on the map, if it moved recently; else None."""
        c = self._point('cursor')
        if not c or not self.open:
            return None
        idle = c.get('idle_s') if isinstance(c.get('idle_s'), (int, float)) else 0.0
        return c if idle + self.age_s < POINTING_S else None

    def picked(self):
        return self._point('picked') if self.open else None

    def target(self, places, prefer='pointer'):
        """Where "there" is: the mouse, else the trip picked on the map (or the other way round).

        Raises ValueError, said back to the person, when there's nothing to go on.
        """
        if not self.open:
            raise ValueError("I can't see the control room, so I don't know where 'there' is. Open the "
                             'control room, point at a spot on the map, then ask again. Or name a room.')
        order = ['picked', 'pointer'] if prefer == 'picked' else ['pointer', 'picked']
        for how in order:
            p = self.cursor() if how == 'pointer' else self.picked()
            if p:
                key, off = places.nearest(p['x'], p['y'])
                named = p.get('place') or p.get('label')
                if named:
                    try:
                        key, off = places.find(named), 0.0
                    except ValueError:
                        pass
                return Target(p['x'], p['y'], how, key, off, p.get('label'))
        raise ValueError('Point at a spot on the map in the control room (or click a room), then ask again.')

    def describe(self, places):
        """One or two sentences about what's on screen, for people and for VoiceOS's agent."""
        if not self.open:
            return 'The control room is not open, so there is nothing on screen to point at.'
        parts = []
        cur = self.cursor()
        if cur:
            key, off = places.nearest(cur['x'], cur['y'])
            what = cur.get('place') or (spoken(key) if off <= SNAP_M else f'an open spot {off:.0f} m from {spoken(key)}')
            parts.append(f"The mouse is pointing at {what} on the map.")
        else:
            parts.append('The mouse is not on the map.')
        pick = self.picked()
        if pick:
            label = pick.get('label')
            if not label:
                key, off = places.nearest(pick['x'], pick['y'])
                label = spoken(key) if off <= SNAP_M else f'a spot near {spoken(key)}'
            parts.append(f'A trip to {label} is picked but not sent yet ("send it" sends it).')
        if self.data.get('panel') == 'drive':
            parts.append('The remote-control tab is open.')
        return ' '.join(parts)

    def summary(self, places):
        """Short machine-readable version for tool results."""
        out = {'control_room_open': self.open}
        if not self.open:
            return out
        cur = self.cursor()
        if cur:
            key, off = places.nearest(cur['x'], cur['y'])
            out['pointing_at'] = cur.get('place') or (spoken(key) if off <= SNAP_M else f'near {spoken(key)}')
        pick = self.picked()
        if pick:
            out['picked_trip'] = pick.get('label') or 'a spot on the map'
        return out
