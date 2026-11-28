"""Wheel odometry from the drive ESP32's signed cumulative Hall counts.

Each `state` message from the ESP32 (protocol_v1) carries left_count and
right_count, the signed Hall transitions since boot (forward positive), and
sample_ms on the ESP32's clock. The change in counts between two samples is how
far each wheel rolled; kinematics.integrate turns that into robot motion.

Same rules as hardware/firmware/raspberry-pi/wheel_odometry.py: start a fresh
count baseline instead of integrating across a reboot, a new session, an
encoder fault, a sample gap or an implausible jump. The pose stays where it was.
"""

import math
from dataclasses import dataclass

from .kinematics import body_motion, integrate

ENCODER_FAULTS = frozenset({'uncalibrated', 'left_hall', 'right_hall'})
MAX_GAP_S = 0.15  # FEEDBACK_TIMEOUT in the Pi bench tool; the ESP32 sends a state every 40 ms


@dataclass(frozen=True)
class DriveGeometry:
    """The robot's wheels. Defaults: hardware/models/motor-mount CAD and the DevKit calibration."""
    left_wheel_radius_m: float = 0.0825
    right_wheel_radius_m: float = 0.0825
    track_width_m: float = 0.46
    left_ticks_per_rev: int = 90
    right_ticks_per_rev: int = 90
    left_encoder_sign: int = 1
    right_encoder_sign: int = 1
    max_plausible_wheel_rps: float = 4.0

    def __post_init__(self):
        for side in ('left', 'right'):
            if not getattr(self, f'{side}_wheel_radius_m') > 0:
                raise ValueError(f'{side}_wheel_radius_m must be positive')
            if not 6 <= getattr(self, f'{side}_ticks_per_rev') <= 10000:
                raise ValueError(f'{side}_ticks_per_rev must be 6..10000')
            if getattr(self, f'{side}_encoder_sign') not in (-1, 1):
                raise ValueError(f'{side}_encoder_sign must be 1 or -1')
        if not self.track_width_m > 0:
            raise ValueError('track_width_m must be positive')

    def meters_per_tick(self, side):
        radius = getattr(self, f'{side}_wheel_radius_m')
        return getattr(self, f'{side}_encoder_sign') * math.tau * radius / getattr(self, f'{side}_ticks_per_rev')

    def ticks_per_second_limit(self, side):
        return getattr(self, f'{side}_ticks_per_rev') * self.max_plausible_wheel_rps


class EncoderOdometry:
    def __init__(self, geometry):
        self.geometry = geometry
        self.pose = (0.0, 0.0, 0.0)
        self.previous = None
        self.unavailable = 'Waiting for a second encoder sample.'
        self.step = None  # (dt s, d_left m, d_right m) of the last integrated sample, for velocity.py

    def rebaseline(self, reason):
        self.previous = None
        self.unavailable = reason

    def update(self, state):
        """Feed a valid state message. Returns (v m/s, w rad/s) when the pose moved on, else None."""
        if ENCODER_FAULTS.intersection(state['faults']):
            self.rebaseline('The ESP32 reported an encoder fault.')
            return None
        previous = self.previous
        if previous is None or state['boot'] != previous['boot'] or state['session'] != previous['session']:
            self.previous = state
            self.unavailable = 'Waiting for a second encoder sample in this ESP32 session.'
            return None
        dt = (state['sample_ms'] - previous['sample_ms']) / 1000
        if dt == 0:
            return None
        self.previous = state
        if not 0 < dt < MAX_GAP_S:
            self.unavailable = 'Encoder sample gap. Starting a new count baseline.'
            return None
        deltas = {side: state[f'{side}_count'] - previous[f'{side}_count'] for side in ('left', 'right')}
        if any(abs(deltas[s]) > math.ceil(self.geometry.ticks_per_second_limit(s) * dt) + 1 for s in deltas):
            self.unavailable = 'Implausible encoder count change. Starting a new count baseline.'
            return None
        d_left, d_right = (deltas[s] * self.geometry.meters_per_tick(s) for s in ('left', 'right'))
        d_forward, d_theta = body_motion(d_left, d_right, self.geometry.track_width_m)
        x, y, yaw = integrate(self.pose, d_forward, d_theta)
        self.pose = (x, y, math.remainder(yaw, math.tau))
        self.unavailable = None
        self.step = (dt, d_left, d_right)
        return d_forward / dt, d_theta / dt
