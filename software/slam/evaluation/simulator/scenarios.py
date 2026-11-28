"""The simulated test drives. Each one changes one thing from the baseline so we
can see what SLAM is sensitive to; `worst_case` stacks everything at once."""

from dataclasses import dataclass, field, replace

from .robot import OdometryErrors

# A delivery-style tour of the whole floor: out along the 134 m building and back,
# which forces SLAM to recognise the corridors on the way home (loop closure).
FULL_TOUR = ['north_lobby', 'room_a', 'room_b', 'room_g', 'room_h', 'hall_c', 'atrium',
             'hall_d', 'room_e', 'room_f', 'south_corridor', 'atrium', 'room_g', 'north_lobby']

# A different drive used to test localization in the map built from FULL_TOUR.
DELIVERY_RUN = ['north_lobby', 'hall_d', 'room_h', 'south_corridor', 'atrium', 'room_b', 'north_lobby']


@dataclass
class Scenario:
    description: str
    stops: list = field(default_factory=lambda: list(FULL_TOUR))
    speed: float = 0.5                 # m/s
    odometry: OdometryErrors = field(default_factory=OdometryErrors)
    lidar_noise_std: float = 0.02      # m
    beam_dropout: float = 0.01         # fraction of beams with no return
    scan_drop_rate: float = 0.0        # fraction of whole scans lost
    people: int = 0
    laser_x: float = 0.15              # lidar mounted 15 cm ahead of the wheel axle
    laser_yaw: float = 0.0
    seed: int = 0


BASE = Scenario('Typical conditions: calibrated-ish wheels, cheap lidar, empty building.')
BAD_ODOM = OdometryErrors(wheel_scale_error=0.03, track_width_error=0.08, wheel_noise_std_m=0.006)

SCENARIOS = {
    'baseline': BASE,
    'baseline_seed1': replace(BASE, seed=1),
    'baseline_seed2': replace(BASE, seed=2),
    'people': replace(BASE, description='25 people walking around the floor.', people=25),
    'bad_odometry': replace(BASE, description='Uncalibrated wheels: 3% size error, 8% track width error, 3x noise.',
                            odometry=BAD_ODOM),
    'wheel_slip': replace(BASE, description='A wheel slips (loses half its travel) ~every 5 s.',
                          odometry=replace(BASE.odometry, slip_rate_per_s=0.2)),
    'noisy_lidar': replace(BASE, description='5 cm range noise, 20% beams missing, 10% scans lost.',
                           lidar_noise_std=0.05, beam_dropout=0.2, scan_drop_rate=0.1),
    'fast': replace(BASE, description='Driving at 1.0 m/s instead of 0.5 m/s.', speed=1.0),
    'lidar_backwards': replace(BASE, description='Lidar mounted facing backwards (yaw = pi).', laser_yaw=3.14159265),
    'worst_case': replace(BASE, description='Bad odometry + slip + people + noisy lidar together.',
                          odometry=replace(BAD_ODOM, slip_rate_per_s=0.2), people=25,
                          lidar_noise_std=0.05, beam_dropout=0.2, scan_drop_rate=0.1),
    'delivery_run': replace(BASE, description='A second drive, used to test AMCL on the saved map.',
                            stops=list(DELIVERY_RUN), seed=7),
}
