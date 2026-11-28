# Research notes: choosing the SLAM approach

About 10 minutes of research (timed) before building, plus reading the hardware
repo ([OlivierA-Y/delivery-bot](https://github.com/OlivierA-Y/delivery-bot)).

## The hardware decides most of it

- **Compute:** Raspberry Pi 4B.
- **Sensors:** a USB 360° 2D lidar (model not chosen yet), hoverboard hub motors
  whose Hall sensors give wheel speed through an ESP32, an optional barometric
  altimeter (useful for "which floor am I on"), an optional camera with a Coral accelerator.
- **No IMU.**
- The hardware team's system diagram already plans "SLAM Toolbox creates a
  separate map for each floor; AMCL uses the saved floor map during deliveries."

## Visual vs lidar SLAM

- VI-SLAM (ORB-SLAM3 inertial mode, VINS-Mono) needs an IMU, which we don't have.
  VINS-Mono's authors call a camera plus an IMU the minimum for metric estimates
  ([VINS-Mono](https://arxiv.org/pdf/1708.03852)).
- Monocular VSLAM can't measure scale. ORB-SLAM can be built on a Pi 4 but has no
  published real-time numbers there. Visual SLAM also produces sparse maps that
  don't suit 2D indoor navigation ([thesis summary](https://thesis.unipd.it/handle/20.500.12608/68387)).
- A 2D lidar gives an occupancy grid directly, the format Nav2/AMCL use.

## Which lidar SLAM package

| Package | Notes |
|---|---|
| **slam_toolbox** | Nav2's default. Karto scan matcher + Ceres pose graph + loop closure. Supports serialized maps, localization mode and lifelong mapping. In a ROS 2 Jazzy comparison of Cartographer, slam_toolbox, RTAB-Map and GMapping, slam_toolbox and GMapping localized best and Cartographer was least accurate with the highest RAM use ([preprint](https://www.researchgate.net/publication/396652310)). The TurtleBot 4 runs it on a Pi 4 with Jazzy and recommends async mode there ([TurtleBot 4 docs](https://turtlebot.github.io/turtlebot4-user-manual/tutorials/generate_map.html)). |
| Cartographer | Still released for Jazzy, strong loop closure, but heavier and harder to tune. |
| GMapping | Unmaintained, no real loop closure. |
| Hector | No odometry use, weak on long corridors. |
| LaMa (iris_lama) | Very light, but ROS 1 only. |

## Risks we designed for

- **Long featureless corridors.** In a straight corridor every position gives the
  same scan, so scan matching can't tell how far along you are. Wheel odometry
  carries you through ([corridor degeneracy](https://fixtherobot.dev/slam/theory/scan-matching/)).
  The ENG floor is 134 m long, so this matters; the simulator tests it.
- **AMCL in corridors** can drift along the corridor axis
  ([Sensors 2019](https://pmc.ncbi.nlm.nih.gov/articles/PMC6695785)).
- **Hall-sensor odometry is coarse** on hoverboard motors ([ODrive forum](https://discourse.odriverobotics.com/t/hoverboard-ros-odrive-possible/8719)), so we test with bad and slipping odometry.
- **"Message filter dropping message"** warnings from slam_toolbox almost always
  mean a broken TF chain or bad timestamps ([ROS answers](https://answers.ros.org/question/389383/)).
  Our odometry stamps with the Pi's clock, the same clock the lidar driver uses.
- **Lidar mounted backwards** once broke loop closure in slam_toolbox (fixed in
  [PR #326](https://github.com/SteveMacenski/slam_toolbox/pull/326)); we test it anyway.

## How SLAM is evaluated

- **ATE/RPE** (absolute and relative trajectory error) are the standard metrics
  ([TUM benchmark](https://cvg.cit.tum.de/_media/spezial/bib/sturm12iros.pdf), [evo](https://github.com/MichaelGrupp/evo)).
  They need ground truth, which we get from simulation.
- **Kümmerle relations** are the standard for real 2D datasets without ground
  truth: experts matched pairs of scans by hand, and an algorithm is scored on
  how well it reproduces those relative motions
  ([Kümmerle et al. 2009](http://ais.informatik.uni-freiburg.de/publications/papers/kuemmerle09auro.pdf),
  [datasets](http://ais.informatik.uni-freiburg.de/slamevaluation/)).
  We run slam_toolbox on four of those datasets and compare with the paper's tables.
- **Map accuracy:** precision/recall of the drawn walls against true walls
  ([example](https://arxiv.org/pdf/2502.06292)).
- **Robustness:** inject noise, dropouts and odometry errors at controlled levels
  ([perturbation taxonomy](https://arxiv.org/abs/2402.08125)).

## Multi-floor

One saved map per floor. After an elevator ride, load the new floor's map with
the map server's `load_map` service and give AMCL the elevator-door pose
([Nav2 multi-floor example](https://automaticaddison.com/how-to-load-a-new-map-for-multi-floor-navigation-using-ros-2/)).
AMCL needs `first_map_only: false` to accept the new map.
