"""Differential-drive kinematics: turn wheel motion into robot motion.

The robot has two driven wheels a fixed distance apart (the track width).
If the left wheel rolls distance dl and the right wheel rolls dr, then:
  the robot moves forward  d      = (dl + dr) / 2
  and turns by             dtheta = (dr - dl) / track_width

Adding these small steps up over time is called dead reckoning. It drifts
(wheels slip, the wheel size is never exactly right), which is why SLAM
corrects it with the lidar. It is still the best short-term motion guess we
have, and slam_toolbox needs it as a starting point for every scan match.
"""

import math
from dataclasses import dataclass

from ..geometry import compose


@dataclass(frozen=True)
class WheelGeometry:
    wheel_diameter_m: float
    track_width_m: float

    @property
    def wheel_circumference_m(self):
        return math.pi * self.wheel_diameter_m


def rpm_to_distance(rpm, dt_s, geometry):
    """Distance a wheel rolls in dt seconds at a given signed RPM."""
    return rpm / 60.0 * dt_s * geometry.wheel_circumference_m


def body_motion(d_left, d_right, track_width_m):
    """Wheel distances -> (forward distance, heading change) of the robot."""
    return (d_left + d_right) / 2.0, (d_right - d_left) / track_width_m


def integrate(pose, d_forward, d_theta):
    """Advance a pose by one small step of forward motion and turning.

    We assume the robot drove along a circular arc during the step (constant
    speed and turn rate), which is exact for a differential drive. For a
    straight step this reduces to moving d_forward along the current heading.
    """
    if abs(d_theta) < 1e-9:
        step = (d_forward, 0.0, 0.0)
    else:
        radius = d_forward / d_theta
        step = (radius * math.sin(d_theta), radius * (1 - math.cos(d_theta)), d_theta)
    return compose(pose, step)
