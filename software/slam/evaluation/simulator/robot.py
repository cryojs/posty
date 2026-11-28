"""Simulated robot: drives along a path and reports imperfect wheel odometry.

Ground truth comes from a simple path follower. The odometry the SLAM system
sees is computed from the true wheel motion with the kinds of errors a
hoverboard-wheel robot has:
  - wheel_scale_error:   each wheel's size is a bit off (uncalibrated), e.g. +-1%
  - track_width_error:   the configured track width is a bit off, e.g. 3%
  - wheel_noise_std_m:   random error per 50 ms step (coarse Hall sensors)
  - slip_rate_per_s / slip_fraction: occasional bursts where a wheel slips
"""

import math
from dataclasses import dataclass

import numpy as np

from hotelbot_slam.geometry import wrap_angle
from hotelbot_slam.odometry.kinematics import body_motion, integrate

TRACK_WIDTH_M = 0.5


@dataclass
class OdometryErrors:
    wheel_scale_error: float = 0.01      # left wheel +1%, right wheel -1%
    track_width_error: float = 0.03
    wheel_noise_std_m: float = 0.002     # per wheel per 50 ms step
    slip_rate_per_s: float = 0.0
    slip_fraction: float = 0.5           # during a slip the wheel's travel is cut by this much
    slip_duration_s: float = 0.4


def follow_path(path, dt=0.02, speed=0.5, max_turn_rate=0.8, lookahead=0.6):
    """Pure-pursuit driving along a polyline, in steps of dt seconds.

    Yields (pose, forward_speed, turn_rate): the true pose now, and the command
    that will move the robot during the next step. The robot slows down for
    sharp turns and turns in place if the path points behind it, like a
    cautious delivery robot.
    """
    path = np.asarray(path, dtype=float)
    pose = (path[0, 0], path[0, 1], math.atan2(*(path[1] - path[0])[::-1]))
    target = 1
    while True:
        while target < len(path) - 1 and np.hypot(*(path[target] - pose[:2])) < lookahead:
            target += 1
        dx, dy = path[target] - pose[:2]
        dist = math.hypot(dx, dy)
        if target == len(path) - 1 and dist < 0.05:
            return
        heading_error = wrap_angle(math.atan2(dy, dx) - pose[2])
        turn = float(np.clip(2.0 * heading_error, -max_turn_rate, max_turn_rate))
        if abs(heading_error) > 1.0:
            forward = 0.0  # facing the wrong way: turn in place first
        else:
            forward = speed * max(0.2, math.cos(heading_error)) * min(1, dist / lookahead)
        yield pose, forward, turn
        pose = integrate(pose, forward * dt, turn * dt)


class WheelOdometry:
    """Turns true motion into what the wheel encoders would report."""

    def __init__(self, errors, rng):
        self.errors, self.rng = errors, rng
        self.pose = (0.0, 0.0, 0.0)
        self.slip_left = 0.0  # seconds of slip remaining, per wheel
        self.slip_right = 0.0

    def step(self, forward_m, turn_rad, dt):
        e = self.errors
        d_left = forward_m - turn_rad * TRACK_WIDTH_M / 2   # true wheel travel
        d_right = forward_m + turn_rad * TRACK_WIDTH_M / 2

        if self.rng.random() < e.slip_rate_per_s * dt:
            setattr(self, self.rng.choice(['slip_left', 'slip_right']), e.slip_duration_s)
        if self.slip_left > 0:
            d_left *= 1 - e.slip_fraction
        if self.slip_right > 0:
            d_right *= 1 - e.slip_fraction
        self.slip_left, self.slip_right = max(0, self.slip_left - dt), max(0, self.slip_right - dt)

        noise = self.rng.normal(0, e.wheel_noise_std_m * math.sqrt(dt / 0.05), 2)
        measured_left = d_left * (1 + e.wheel_scale_error) + noise[0]
        measured_right = d_right * (1 - e.wheel_scale_error) + noise[1]
        configured_track = TRACK_WIDTH_M * (1 + e.track_width_error)
        self.pose = integrate(self.pose, *body_motion(measured_left, measured_right, configured_track))
        return self.pose
