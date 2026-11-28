"""Deliveries: localize on a saved map (AMCL) and drive to goals with Nav2.

    ros2 launch hotelbot_slam navigation.launch.py map:=$HOME/hotelbot_maps/floor_1/map.yaml
Then set the start pose (the web app's "set position", RViz "2D Pose Estimate"
or switch_floor) and send goals (the web app, or RViz "Nav2 Goal").
Most people start this through robot.launch.py, which adds the lidar and rosbridge.
"""

import os

from ament_index_python.packages import get_package_share_directory
from launch import LaunchDescription
from launch.actions import DeclareLaunchArgument, IncludeLaunchDescription
from launch.launch_description_sources import PythonLaunchDescriptionSource
from launch.substitutions import LaunchConfiguration as Arg
from launch_ros.actions import Node

from hotelbot_slam.launch_helpers import collision_monitor_params

# Nav2's controller and recovery behaviours publish cmd_vel_nav. The velocity
# smoother limits acceleration and publishes cmd_vel_smoothed. The collision
# monitor checks that against the lidar and publishes cmd_vel for esp32_bridge.
TO_SMOOTHER = [('cmd_vel', 'cmd_vel_nav')]
CHECKED = [('cmd_vel_in', 'cmd_vel_smoothed'), ('cmd_vel_out', 'cmd_vel'),
           ('collision_state', 'nav_collision_state')]


def generate_launch_description():
    share = get_package_share_directory('hotelbot_slam')
    params = Arg('nav2_params')
    sim_time = {'use_sim_time': Arg('use_sim_time')}

    def nav2(package, executable, remappings=()):
        return Node(package=package, executable=executable, name=executable, output='screen',
                    parameters=[params, sim_time], remappings=list(remappings))

    localization = IncludeLaunchDescription(
        PythonLaunchDescriptionSource(os.path.join(share, 'launch', 'localization.launch.py')),
        launch_arguments={name: Arg(name) for name in (
            'map', 'use_sim_time', 'robot_params', 'start_odometry',
            'laser_x', 'laser_y', 'laser_yaw', 'publish_laser_tf', 'laser_frame', 'esp32_port',
            'teleop_collision_check')}.items())

    return LaunchDescription([
        DeclareLaunchArgument('map', description='full path to the floor map.yaml'),
        DeclareLaunchArgument('use_sim_time', default_value='false'),
        DeclareLaunchArgument('nav2_params', default_value=os.path.join(share, 'config', 'nav2.yaml')),
        DeclareLaunchArgument('robot_params', default_value=os.path.join(share, 'config', 'robot.yaml')),
        DeclareLaunchArgument('start_odometry', default_value='true'),
        DeclareLaunchArgument('laser_x', default_value='0.0'),
        DeclareLaunchArgument('laser_y', default_value='0.0'),
        DeclareLaunchArgument('laser_yaw', default_value='0.0'),
        DeclareLaunchArgument('publish_laser_tf', default_value='true'),
        DeclareLaunchArgument('laser_frame', default_value='base_laser'),
        DeclareLaunchArgument('esp32_port', default_value=''),
        DeclareLaunchArgument('teleop_collision_check', default_value='true'),
        localization,
        nav2('nav2_controller', 'controller_server', TO_SMOOTHER),
        nav2('nav2_smoother', 'smoother_server'),
        nav2('nav2_planner', 'planner_server'),
        nav2('nav2_behaviors', 'behavior_server', TO_SMOOTHER),
        nav2('nav2_bt_navigator', 'bt_navigator'),
        nav2('nav2_velocity_smoother', 'velocity_smoother', [('cmd_vel', 'cmd_vel_nav')]),
        Node(package='nav2_collision_monitor', executable='collision_monitor', name='collision_monitor_nav',
             output='screen', parameters=[collision_monitor_params(), sim_time], remappings=CHECKED),
        Node(package='nav2_lifecycle_manager', executable='lifecycle_manager',
             name='lifecycle_manager_navigation', output='screen', parameters=[params, sim_time]),
    ])
