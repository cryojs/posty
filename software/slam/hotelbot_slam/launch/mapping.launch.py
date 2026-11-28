"""Build a map of one floor: wheel odometry + lidar placement + slam_toolbox.

Start the lidar driver separately (it must publish /scan in the `laser` frame), then:
    ros2 launch hotelbot_slam mapping.launch.py
Drive the robot slowly around the floor, return to places you have already
been so loops can close, then save with:
    ros2 run hotelbot_slam save_floor_map --floor 1
"""

import os

from ament_index_python.packages import get_package_share_directory
from launch import LaunchDescription
from launch.actions import DeclareLaunchArgument, IncludeLaunchDescription
from launch.launch_description_sources import PythonLaunchDescriptionSource
from launch.substitutions import LaunchConfiguration as Arg

from hotelbot_slam.launch_helpers import laser_mount_args, laser_mount_tf, wheel_odometry


def generate_launch_description():
    share = get_package_share_directory('hotelbot_slam')
    slam_launch = os.path.join(get_package_share_directory('slam_toolbox'), 'launch', 'online_async_launch.py')
    return LaunchDescription([
        DeclareLaunchArgument('use_sim_time', default_value='false'),
        DeclareLaunchArgument('slam_params', default_value=os.path.join(share, 'config', 'mapping.yaml')),
        DeclareLaunchArgument('robot_params', default_value=os.path.join(share, 'config', 'robot.yaml')),
        DeclareLaunchArgument('start_odometry', default_value='true',
                              description='false when odometry comes from a recording or simulator'),
        *laser_mount_args(),
        wheel_odometry(),
        laser_mount_tf(),
        IncludeLaunchDescription(PythonLaunchDescriptionSource(slam_launch), launch_arguments={
            'slam_params_file': Arg('slam_params'), 'use_sim_time': Arg('use_sim_time')}.items()),
    ])
