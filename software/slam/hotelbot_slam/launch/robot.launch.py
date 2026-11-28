"""Everything on the robot in one command: ESP32 bridge, LD19 lidar, mapping or navigation, rosbridge.

Map a floor (drive it by remote control from the control room):
    ros2 launch hotelbot_slam robot.launch.py mode:=mapping \\
        esp32_port:=$ESP32_PORT lidar_port:=$LIDAR_PORT
Deliveries on the saved map:
    ros2 launch hotelbot_slam robot.launch.py map:=$HOME/hotelbot_maps/floor_1/map.yaml \\
        alignment:=$HOME/hotelbot_maps/floor_1/alignment.json esp32_port:=$ESP32_PORT lidar_port:=$LIDAR_PORT
Or navigate on the floor-plan map itself (no SLAM map or alignment needed):
    ros2 launch hotelbot_slam robot.launch.py map:=<repo>/software/map/eng_lg.yaml ...

Ports: the DevKit ESP32 and the LD19 adapter are both CP2102s and can share a
serial number, so /dev/serial/by-id/ may point at the wrong one. Use the
physical paths under /dev/serial/by-path/ (see hardware/firmware/raspberry-pi/README.md).
Only one program may open the ESP32 port: stop the HotelBot bench dashboard first
(sudo systemctl stop hotelbot-wheel-bench).

Then open the control room at /control?robot=ws://<pi>:9090. A USB webcam on the Pi
shows up in its camera tab by itself (camera:=auto).
"""

import os
import sys

from ament_index_python.packages import PackageNotFoundError, get_package_share_directory
from launch import LaunchDescription
from launch.actions import DeclareLaunchArgument, ExecuteProcess, IncludeLaunchDescription, LogInfo, OpaqueFunction
from launch.conditions import IfCondition
from launch.launch_description_sources import PythonLaunchDescriptionSource
from launch.substitutions import EqualsSubstitution, EnvironmentVariable, LaunchConfiguration as Arg, PathJoinSubstitution
from launch_ros.actions import Node

CAMERA_PACKAGES = ('v4l2_camera', 'web_video_server')


def installed(package):
    try:
        get_package_share_directory(package)
        return True
    except PackageNotFoundError:
        return False


def camera(context):
    """USB webcam -> /image_raw -> MJPEG on http://<pi>:<camera_port>/stream?topic=/image_raw.

    camera:=auto (the default) starts it only when the webcam and both packages
    are there, so a robot without a camera still launches. The control room finds
    the stream on the same host as rosbridge by itself.
    """
    mode = Arg('camera').perform(context)
    device = Arg('camera_device').perform(context)
    if mode == 'false':
        return []
    missing = [p for p in CAMERA_PACKAGES if not installed(p)]
    if missing:
        hint = 'sudo apt install ' + ' '.join('ros-jazzy-' + p.replace('_', '-') for p in missing)
        return [LogInfo(msg=f'Camera off: {", ".join(missing)} not installed ({hint}).')]
    if not os.path.exists(device):
        return [LogInfo(msg=f'Camera off: no webcam at {device}. Plug one in or set camera_device:=.')]
    return [
        LogInfo(msg=f'Camera on: {device} -> http://<this pi>:{Arg("camera_port").perform(context)}'
                    '/stream?topic=/image_raw'),
        Node(package='v4l2_camera', executable='v4l2_camera_node', name='camera', output='screen',
             parameters=[{'video_device': device, 'image_size': [640, 480], 'time_per_frame': [1, 15],
                          'camera_frame_id': 'camera'}]),
        Node(package='web_video_server', executable='web_video_server', name='web_video_server',
             output='screen', parameters=[{'port': int(Arg('camera_port').perform(context))}]),
    ]


def landmarks_file(landmarks, mode, map_yaml):
    """Where the control room's landmarks for this map live: next to the map they belong to.

    Mapping writes them into floor_1, where `save_floor_map --floor 1` puts the map,
    so the same landmarks come back when you navigate on that saved map.
    """
    if landmarks:
        return os.path.expanduser(landmarks)
    maps = os.path.expanduser('~/hotelbot_maps')
    if mode == 'mapping' or not map_yaml:
        return os.path.join(maps, 'floor_1', 'landmarks.json')
    map_yaml = os.path.expanduser(map_yaml)
    if os.path.basename(map_yaml) == 'map.yaml':
        return os.path.join(os.path.dirname(map_yaml), 'landmarks.json')
    stem = os.path.splitext(os.path.basename(map_yaml))[0]  # e.g. the floor-plan map in the repo
    return os.path.join(maps, f'{stem}_landmarks.json')


def web_bridge(context):
    path = landmarks_file(Arg('landmarks').perform(context), Arg('mode').perform(context),
                          Arg('map').perform(context))
    return [Node(package='hotelbot_slam', executable='web_bridge', name='web_bridge', output='screen',
                 parameters=[{'alignment_file': Arg('alignment'), 'landmarks_file': path}])]


PASS_THROUGH = ('robot_params', 'laser_x', 'laser_y', 'laser_yaw', 'laser_frame', 'esp32_port',
                'teleop_collision_check')


def when(name, value):
    return IfCondition(EqualsSubstitution(Arg(name), value))


def generate_launch_description():
    share = get_package_share_directory('hotelbot_slam')
    launch_dir = os.path.join(share, 'launch')
    common = {name: Arg(name) for name in PASS_THROUGH}

    mapping = IncludeLaunchDescription(
        PythonLaunchDescriptionSource(os.path.join(launch_dir, 'mapping.launch.py')),
        launch_arguments=common.items(), condition=when('mode', 'mapping'))
    navigation = IncludeLaunchDescription(
        PythonLaunchDescriptionSource(os.path.join(launch_dir, 'navigation.launch.py')),
        launch_arguments={**common, 'map': Arg('map')}.items(), condition=when('mode', 'navigate'))

    # The LD19 setup from hardware/firmware/raspberry-pi/slam: the vendor driver publishes
    # /scan_raw, and the HotelBot normalizer rebins every sweep to 450 fixed angles on /scan.
    ld19 = Node(package='ldlidar_stl_ros2', executable='ldlidar_stl_ros2_node', name='ld19',
                condition=when('lidar', 'ld19'), output='screen',
                parameters=[{'product_name': 'LDLiDAR_LD19', 'topic_name': 'scan_raw',
                             'frame_id': Arg('laser_frame'), 'port_name': Arg('lidar_port'),
                             'port_baudrate': 230400, 'laser_scan_dir': True,
                             'enable_angle_crop_func': False}])
    normalizer = ExecuteProcess(
        cmd=[sys.executable, PathJoinSubstitution([Arg('hardware_dir'), 'firmware', 'raspberry-pi', 'slam',
                                                   'scan_normalizer.py'])],
        name='scan_normalizer', output='screen', condition=when('lidar', 'ld19'))
    rplidar = Node(package='rplidar_ros', executable='rplidar_node', name='rplidar',
                   condition=when('lidar', 'rplidar'), output='screen',
                   parameters=[{'serial_port': Arg('lidar_port'), 'serial_baudrate': 460800,
                                'frame_id': Arg('laser_frame'), 'angle_compensate': True}])

    return LaunchDescription([
        DeclareLaunchArgument('mode', default_value='navigate', choices=['navigate', 'mapping']),
        DeclareLaunchArgument('map', default_value='', description='map.yaml to navigate on (mode:=navigate)'),
        DeclareLaunchArgument('alignment', default_value='',
                              description='align_maps output; leave empty when the map is the floor plan'),
        DeclareLaunchArgument('landmarks', default_value='',
                              description="the control room's saved spots; empty keeps them next to the map"),
        DeclareLaunchArgument('robot_params', default_value=os.path.join(share, 'config', 'robot.yaml')),
        DeclareLaunchArgument('esp32_port', default_value='', description='empty uses robot.yaml'),
        DeclareLaunchArgument('teleop_collision_check', default_value='true', choices=['true', 'false'],
                              description='false lets remote control drive without the lidar check '
                                          '(bench tests only); Nav2 is always checked'),
        DeclareLaunchArgument('lidar', default_value='ld19', choices=['ld19', 'rplidar', 'none'],
                              description='none if you start a lidar driver yourself (it must publish /scan)'),
        DeclareLaunchArgument('lidar_port', default_value='/dev/ttyUSB1'),
        DeclareLaunchArgument('hardware_dir',
                              default_value=EnvironmentVariable('POSTY_HARDWARE_DIR',
                                                                default_value=os.path.expanduser('~/tx26-delivery-bot/hardware')),
                              description="this repo's hardware/ folder, for the LD19 scan normalizer"),
        DeclareLaunchArgument('laser_frame', default_value='base_laser'),
        DeclareLaunchArgument('laser_x', default_value='0.0', description='m forward of the axle'),
        DeclareLaunchArgument('laser_y', default_value='0.0', description='m to the left'),
        DeclareLaunchArgument('laser_yaw', default_value='0.0', description='rad; pi if mounted backwards'),
        DeclareLaunchArgument('rosbridge', default_value='true'),
        DeclareLaunchArgument('rosbridge_port', default_value='9090'),
        DeclareLaunchArgument('camera', default_value='auto', choices=['auto', 'true', 'false'],
                              description='USB webcam stream for the control room; auto starts it when one is plugged in'),
        DeclareLaunchArgument('camera_device', default_value='/dev/video0'),
        DeclareLaunchArgument('camera_port', default_value='8080',
                              description='web_video_server port; the control room expects 8080'),

        mapping,
        navigation,
        ld19,
        normalizer,
        rplidar,

        OpaqueFunction(function=web_bridge),
        Node(package='rosbridge_server', executable='rosbridge_websocket', name='rosbridge',
             condition=IfCondition(Arg('rosbridge')), parameters=[{'port': Arg('rosbridge_port')}]),

        OpaqueFunction(function=camera),
    ])
