"""The robot's velocity from wheel odometry, smoothed for people to read.

The /odom twist is the motion of a single 40 ms encoder sample. With 90 Hall
transitions per wheel turn, one transition more or less in a sample changes
that by about 0.14 m/s, so it flickers. Here the wheel distances of the last
`window_s` seconds are added up and divided by the time they took:

    forward speed  v = (sum of d_left + sum of d_right) / 2 / sum of dt
    turn rate      w = (sum of d_right - sum of d_left) / track_width / sum of dt

which is the average velocity over the window. 0.4 s of samples resolves about
0.015 m/s and lags the real speed by about 0.2 s.

Ten samples of zero movement still count, so a stopped robot reads 0. When the
odometry stops (a fault, a reboot, a gap, a lost link) the velocity is marked
invalid with the reason, instead of holding its last value.
"""

from collections import deque

STALE_S = 0.3  # no encoder sample for this long (the ESP32 sends one every 40 ms) -> invalid


class VelocityEstimator:
    def __init__(self, track_width_m, window_s=0.4):
        if not track_width_m > 0:
            raise ValueError('track_width_m must be positive')
        if not window_s > 0:
            raise ValueError('window_s must be positive')
        self.track_width_m = track_width_m
        self.window_s = window_s
        self.samples = deque()  # (dt, d_left, d_right)
        self.span = 0.0         # sum of dt in samples
        self.last_at = None     # Pi monotonic time of the last sample
        self.distance_m = 0.0   # how far the robot has driven, forward or back, since the bridge started
        self.reason = 'Waiting for wheel odometry.'

    def add(self, now, dt, d_left, d_right):
        """One integrated odometry step: dt seconds on the ESP32's clock, signed wheel distances in meters."""
        self.samples.append((dt, d_left, d_right))
        self.span += dt
        while len(self.samples) > 1 and self.span - self.samples[0][0] >= self.window_s:
            self.span -= self.samples.popleft()[0]
        self.distance_m += abs(d_left + d_right) / 2
        self.last_at = now
        self.reason = None

    def reset(self, reason):
        """The odometry restarted its baseline: forget the window until samples come back."""
        self.samples.clear()
        self.span = 0.0
        self.last_at = None
        self.reason = reason

    def snapshot(self, now):
        """The velocity as a dict (see messages.velocity_json for what each field means)."""
        valid = self.last_at is not None and now - self.last_at < STALE_S and self.span > 0
        if not valid:
            reason = self.reason or 'No wheel odometry from the ESP32.'
            return {'valid': False, 'reason': reason, 'linear_mps': 0.0, 'angular_radps': 0.0,
                    'left_mps': 0.0, 'right_mps': 0.0, 'distance_m': self.distance_m}
        left = sum(s[1] for s in self.samples) / self.span
        right = sum(s[2] for s in self.samples) / self.span
        return {'valid': True, 'reason': None,
                'linear_mps': (left + right) / 2, 'angular_radps': (right - left) / self.track_width_m,
                'left_mps': left, 'right_mps': right, 'distance_m': self.distance_m}
