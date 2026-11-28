"""Launch pieces shared by mapping.launch.py and localization.launch.py."""

from launch.actions import DeclareLaunchArgument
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
    ]


def laser_mount_tf():
    """Static transform base_link -> laser, so scans can be placed on the robot."""
    return Node(
        package='tf2_ros', executable='static_transform_publisher', name='laser_mount',
        condition=IfCondition(Arg('publish_laser_tf')),
        arguments=['--x', Arg('laser_x'), '--y', Arg('laser_y'), '--yaw', Arg('laser_yaw'),
                   '--frame-id', 'base_link', '--child-frame-id', 'laser'])


def wheel_odometry():
    """Wheel odometry node (skipped when odometry comes from a recording or simulator)."""
    return Node(
        package='hotelbot_slam', executable='wheel_odometry', name='wheel_odometry',
        condition=IfCondition(Arg('start_odometry')),
        parameters=[Arg('robot_params'), {'use_sim_time': Arg('use_sim_time')}])
