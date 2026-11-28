"""The drive link exactly as mapping.launch.py starts it, minus slam_toolbox. Used by test_collision_monitor.py."""

import os

from ament_index_python.packages import get_package_share_directory
from launch import LaunchDescription
from launch.actions import DeclareLaunchArgument

from hotelbot_slam.launch_helpers import esp32_bridge, esp32_bridge_args, laser_mount_args, laser_mount_tf


def generate_launch_description():
    share = get_package_share_directory('hotelbot_slam')
    return LaunchDescription([
        DeclareLaunchArgument('use_sim_time', default_value='false'),
        DeclareLaunchArgument('robot_params', default_value=os.path.join(share, 'config', 'robot.yaml')),
        DeclareLaunchArgument('start_odometry', default_value='true'),
        *laser_mount_args(),
        *esp32_bridge_args(),
        esp32_bridge(),
        laser_mount_tf(),
    ])
