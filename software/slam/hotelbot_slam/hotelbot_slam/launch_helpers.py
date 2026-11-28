"""Launch pieces shared by mapping.launch.py and localization.launch.py."""

from launch.actions import DeclareLaunchArgument, OpaqueFunction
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


def esp32_bridge_args():
    return [DeclareLaunchArgument('esp32_port', default_value='',
                                  description="the drive ESP32's serial port; empty uses robot.yaml")]


def _esp32_bridge(context):
    params = [Arg('robot_params'), {'use_sim_time': Arg('use_sim_time')}]
    port = Arg('esp32_port').perform(context)
    if port:
        params.append({'serial_port': port})
    return [Node(package='hotelbot_slam', executable='esp32_bridge', name='esp32_bridge',
                 output='screen', condition=IfCondition(Arg('start_odometry')), parameters=params)]


def esp32_bridge():
    """The drive ESP32 link: wheel odometry and driving (skipped for recordings and simulators)."""
    return OpaqueFunction(function=_esp32_bridge)
