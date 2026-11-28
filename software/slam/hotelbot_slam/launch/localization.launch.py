"""Deliveries: localize in a saved floor map with AMCL (no map building).

    ros2 launch hotelbot_slam localization.launch.py map:=$HOME/hotelbot_maps/floor_1/map.yaml
Then give AMCL the starting pose: RViz "2D Pose Estimate", or
    ros2 run hotelbot_slam switch_floor --floor 1 --building <building.yaml>
"""

import os

from ament_index_python.packages import get_package_share_directory
from launch import LaunchDescription
from launch.actions import DeclareLaunchArgument
from launch.substitutions import LaunchConfiguration as Arg
from launch_ros.actions import Node

from hotelbot_slam.launch_helpers import esp32_bridge, esp32_bridge_args, laser_mount_args, laser_mount_tf


def generate_launch_description():
    share = get_package_share_directory('hotelbot_slam')
    params = Arg('localization_params')
    sim_time = {'use_sim_time': Arg('use_sim_time')}
    return LaunchDescription([
        DeclareLaunchArgument('map', description='full path to the floor map.yaml'),
        DeclareLaunchArgument('use_sim_time', default_value='false'),
        DeclareLaunchArgument('localization_params',
                              default_value=os.path.join(share, 'config', 'localization.yaml')),
        DeclareLaunchArgument('robot_params', default_value=os.path.join(share, 'config', 'robot.yaml')),
        DeclareLaunchArgument('start_odometry', default_value='true'),
        *laser_mount_args(),
        *esp32_bridge_args(),
        esp32_bridge(),
        laser_mount_tf(),
        Node(package='nav2_map_server', executable='map_server', name='map_server',
             parameters=[params, sim_time, {'yaml_filename': Arg('map')}]),
        Node(package='nav2_amcl', executable='amcl', name='amcl', parameters=[params, sim_time]),
        Node(package='nav2_lifecycle_manager', executable='lifecycle_manager',
             name='lifecycle_manager_localization', parameters=[params, sim_time]),
    ])
