"""USB protocol v1 of the drive ESP32 (hardware/firmware/pi-drive-controller).

One flat JSON object per LF-terminated line, 115200 baud. The full contract is in
hardware/firmware/pi-drive-controller/README.md ("Serial v1"); in short:

    Pi  -> ESP32: hello, arm, set_wheel_speeds, stop (and bench-only move_wheels, keepalive)
    ESP32 -> Pi:  hello_ack, state (every 40 ms), error

Every command after hello carries the session ID and an increasing `seq`. The
ESP32 cuts throttle 250 ms after the last accepted command, and after that
timeout it needs a fresh session. These checks mirror the Pi bench tool
(hardware/firmware/raspberry-pi/bench.py) so both treat the board the same way.
test_hardware_contract.py checks the names against the firmware source.
"""

import json
import math
import re
from uuid import uuid4

VERSION = 1
BAUD = 115200
COMMAND_LIMIT = 240    # kMaxFrame in protocol.h
REPLY_LIMIT = 639      # the ESP32 formats replies in a 640-byte buffer
WATCHDOG_S = 0.250     # kWatchdogMs
STATE_PERIOD_S = 0.040  # kStatePeriodMs
LEGACY_MAX_WHEEL_DEG_S = 240.0
MODES = ('idle', 'speed', 'position')
MOVE_STATES = ('accepted', 'moving', 'done', 'canceled', 'fault')
FAULTS = ('uncalibrated', 'left_hall', 'right_hall', 'left_stall', 'right_stall', 'pwm',
          'link_timeout', 'move_timeout', 'left_direction', 'right_direction')
ID = re.compile(r'[A-Za-z0-9_-]{1,48}')


def new_session():
    return uuid4().hex


def identifier(value):
    return isinstance(value, str) and ID.fullmatch(value) is not None


def unsigned(value, bits):
    return type(value) is int and 0 <= value < 2 ** bits


def finite(value):
    return type(value) in (int, float) and abs(value) <= 1_000_000 and math.isfinite(value)


def encode(message):
    data = json.dumps(message, separators=(',', ':'), allow_nan=False).encode('ascii')
    if len(data) > COMMAND_LIMIT:
        raise ValueError('command exceeds the firmware frame limit')
    return data + b'\n'


def _unique(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError('duplicate JSON field')
    return result


def decode(line):
    """One received line (bytes, without LF) -> dict, or None for noise and boot messages."""
    if not 0 < len(line) <= REPLY_LIMIT:
        return None
    try:
        message = json.loads(line.decode('ascii'), object_pairs_hook=_unique)
    except (ValueError, UnicodeDecodeError, RecursionError):
        return None
    return message if isinstance(message, dict) else None


def valid_state(state):
    counts = (state.get('left_count'), state.get('right_count'))
    sequence, move_id, move_status = state.get('last_seq'), state.get('move_id'), state.get('move_status')
    faults = state.get('faults')
    return (
        all(key in state for key in ('last_seq', 'move_id', 'move_status'))
        and identifier(state.get('boot'))
        and unsigned(state.get('sample_ms'), 64)
        and all(type(c) is int and -(2 ** 63) <= c < 2 ** 63 for c in counts)
        and all(finite(state.get(key)) for key in ('left_deg_s', 'right_deg_s'))
        and type(state.get('armed')) is bool
        and type(state.get('ready')) is bool
        and state.get('mode') in MODES
        and (sequence is None or (unsigned(sequence, 32) and sequence > 0))
        and ((move_id is None and move_status is None)
             or (identifier(move_id) and move_status in MOVE_STATES))
        and isinstance(faults, list)
        and all(identifier(f) for f in faults)
    )


def hello_ack_limit(message):
    """max_wheel_deg_s from a valid hello_ack, or None if the message is not one."""
    if message.get('v') != VERSION or not identifier(message.get('boot')):
        return None
    capabilities = message.get('capabilities')
    if not isinstance(capabilities, list) or not all(identifier(c) for c in capabilities):
        return None
    if 'set_wheel_speeds' not in capabilities:
        return None
    limit = message.get('max_wheel_deg_s', LEGACY_MAX_WHEEL_DEG_S)
    return float(limit) if finite(limit) and limit > 0 else None


class LineSplitter:
    """Bytes from the port -> complete lines; drops lines that overflow the reply limit."""

    def __init__(self):
        self.fragment, self.discard = b'', False

    def feed(self, data):
        lines = (self.fragment + data).split(b'\n')
        self.fragment = lines.pop()
        for line in lines:
            discard, self.discard = self.discard, False
            if not discard:
                yield line.rstrip(b'\r')
        if len(self.fragment) > REPLY_LIMIT:
            self.fragment, self.discard = b'', True
