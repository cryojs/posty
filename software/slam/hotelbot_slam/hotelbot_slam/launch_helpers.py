"""Launch pieces shared by mapping.launch.py and localization.launch.py."""

import os

from ament_index_python.packages import get_package_share_directory
from launch.actions import DeclareLaunchArgument, LogInfo, OpaqueFunction
from launch.conditions import IfCondition
from launch.substitutions import LaunchConfiguration as Arg
from launch_ros.actions import Node


def laser_mount_args():
    """Where the lidar sits on the robot, relative to base_link (between the wheels)."""
    return [
        DeclareLaunchArgument('laser_x', default_value='0.0', description='m forward of the axle center'),
        DeclareLaunchArgument('laser_y', default_value='0.0', description='m to the left'),
        DeclareLaunchArgument('laser_yaw', default_value='0.0', description='rad; pi if mounted backwards'),
        DeclareLaunchArgument('publish_laser_tf', default_value='true'),
        DeclareLaunchArgument('laser_frame', default_value='base_laser',
                              description="the lidar driver's frame_id (the LD19 setup uses base_laser)"),
    ]


def laser_mount_tf():
    """Static transform base_link -> the lidar frame, so scans can be placed on the robot."""
    return Node(
        package='tf2_ros', executable='static_transform_publisher', name='laser_mount',
        condition=IfCondition(Arg('publish_laser_tf')),
        arguments=['--x', Arg('laser_x'), '--y', Arg('laser_y'), '--yaw', Arg('laser_yaw'),
                   '--frame-id', 'base_link', '--child-frame-id', Arg('laser_frame')])


def collision_monitor_params():
    return os.path.join(get_package_share_directory('hotelbot_slam'), 'config', 'collision_monitor.yaml')


def esp32_bridge_args():
    return [
        DeclareLaunchArgument('esp32_port', default_value='',
                              description="the drive ESP32's serial port; empty uses robot.yaml"),
        DeclareLaunchArgument('teleop_collision_check', default_value='true', choices=['true', 'false'],
                              description='false lets remote control drive without the lidar check '
                                          '(bench tests only)'),
    ]


def _esp32_bridge(context):
    if Arg('start_odometry').perform(context).lower() not in ('true', '1'):
        return []
    sim_time = {'use_sim_time': Arg('use_sim_time')}
    params = [Arg('robot_params'), sim_time]
    port = Arg('esp32_port').perform(context)
    if port:
        params.append({'serial_port': port})
    if Arg('teleop_collision_check').perform(context).lower() not in ('true', '1'):
        return [LogInfo(msg='Remote control is NOT collision-checked (teleop_collision_check:=false).'),
                Node(package='hotelbot_slam', executable='esp32_bridge', name='esp32_bridge',
                     output='screen', parameters=params)]
    # Remote control goes through the lidar check first (config/collision_monitor.yaml).
    checked = [('cmd_vel_in', 'cmd_vel_teleop'), ('cmd_vel_out', 'cmd_vel_teleop_safe'),
               ('collision_state', 'teleop_collision_state')]
    return [
        Node(package='hotelbot_slam', executable='esp32_bridge', name='esp32_bridge', output='screen',
             parameters=params, remappings=[('cmd_vel_teleop', 'cmd_vel_teleop_safe')]),
        Node(package='nav2_collision_monitor', executable='collision_monitor', name='collision_monitor_teleop',
             output='screen', parameters=[collision_monitor_params(), sim_time], remappings=checked),
        Node(package='nav2_lifecycle_manager', executable='lifecycle_manager',
             name='lifecycle_manager_teleop_safety', output='screen',
             parameters=[collision_monitor_params(), sim_time]),
    ]


def esp32_bridge():
    """The drive ESP32 link: wheel odometry and driving (skipped for recordings and simulators).

    Remote control reaches the bridge only through collision_monitor_teleop, unless
    teleop_collision_check:=false.
    """
    return OpaqueFunction(function=_esp32_bridge)
