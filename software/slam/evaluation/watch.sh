#!/usr/bin/env bash
# Watch SLAM build a map live in RViz, from a recording (simulated drive or real robot bag).
#
#   bash watch.sh ~/hotelslam_runs/bags/baseline        # simulated ENG drive
#   bash watch.sh ~/hotelslam_runs/bags/wheel_slip 4    # 4x speed
#   bash watch.sh path/to/robot_recording               # a `ros2 bag record /scan /odom /tf /tf_static` folder
#
# Same mapping.launch.py as the robot; only the sensors come from the recording.
# What you see: grey/black = map drawn so far, red = current lidar scan,
# pose graph = saved robot poses (lines between far-apart poses are loop closures).
# Ctrl+C to stop.
set -euo pipefail

bag=${1:?usage: watch.sh <bag folder> [speed]}
rate=${2:-1}
[ -d "$bag/bag" ] && bag="$bag/bag"   # simulator output keeps the bag in a bag/ subfolder

# The simulator writes the lidar mount and uses the frame `laser`; real recordings
# already contain base_link -> base_laser, so the launch must not publish another.
meta="$(dirname "$bag")/meta.json"
if [ -f "$meta" ]; then
  read -r laser_x laser_yaw < <(python3 -c "import json,sys; s=json.load(open(sys.argv[1]))['settings']; \
print(s.get('laser_x', 0.0), s.get('laser_yaw', 0.0))" "$meta")
  mount=(laser_frame:=laser laser_x:="$laser_x" laser_yaw:="$laser_yaw")
else
  mount=(publish_laser_tf:=false)
fi

ros2 launch hotelbot_slam mapping.launch.py use_sim_time:=true start_odometry:=false "${mount[@]}" &
launch=$!
rviz2 -d "$(ros2 pkg prefix hotelbot_slam)/share/hotelbot_slam/config/slam.rviz" \
  --ros-args -p use_sim_time:=true &
viewer=$!
trap 'kill -INT $launch $viewer 2>/dev/null; wait 2>/dev/null' EXIT

sleep 5   # let slam_toolbox activate, or the first scans are lost
ros2 bag play "$bag" --clock 100 --rate "$rate"
echo "Recording finished. The map stays up in RViz; close it or Ctrl+C to stop."
wait $viewer
