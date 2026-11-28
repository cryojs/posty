"""The JSON the web app reads on the web/* topics (std_msgs/String).

Plain JSON strings keep the browser side simple: it needs no ROS message
definitions, and the scan arrives already placed on the map with the
infinities removed (JSON has no Infinity, and rosbridge would send it raw).

    web/pose       {"x", "y", "theta", "stamp"}               the robot on the map, 10 Hz
    web/scan       {"x", "y", "theta", "angle_min", "angle_increment",
                    "range_max", "ranges": [m or null]}       lidar pose + ranges, 5 Hz
    web/alignment  {"scale", "theta_rad", "tx_m", "ty_m", "aligned"}
                   floor plan -> map transform (latched), from align_maps
"""

import json
import math

IDENTITY = {'scale': 1.0, 'theta_rad': 0.0, 'tx_m': 0.0, 'ty_m': 0.0}


def yaw_from_quaternion(x, y, z, w):
    return math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z))


def pose_json(x, y, theta, stamp):
    return json.dumps({'x': round(x, 3), 'y': round(y, 3), 'theta': round(theta, 4), 'stamp': stamp})


def scan_json(x, y, theta, angle_min, angle_increment, range_max, ranges):
    def clean(r):
        return round(r, 3) if math.isfinite(r) and 0 < r <= range_max else None
    return json.dumps({'x': round(x, 3), 'y': round(y, 3), 'theta': round(theta, 4),
                       'angle_min': angle_min, 'angle_increment': angle_increment,
                       'range_max': range_max, 'ranges': [clean(r) for r in ranges]},
                      allow_nan=False)


def alignment_json(path):
    """The plan -> map transform from an align_maps output file, or identity when there is none.

    Identity is right when the robot localizes on the floor-plan map itself
    (software/map/eng_lg.yaml) instead of a SLAM map.
    """
    if not path:
        return json.dumps(dict(IDENTITY, aligned=False))
    with open(path) as f:
        transform = json.load(f)['plan_to_slam']
    return json.dumps({**{k: float(transform[k]) for k in IDENTITY}, 'aligned': True})
