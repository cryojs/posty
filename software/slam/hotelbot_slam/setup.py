from glob import glob

from setuptools import find_packages, setup

setup(
    name='hotelbot_slam',
    version='0.1.0',
    packages=find_packages(exclude=['test']),
    data_files=[
        ('share/ament_index/resource_index/packages', ['resource/hotelbot_slam']),
        ('share/hotelbot_slam', ['package.xml']),
        ('share/hotelbot_slam/config', glob('config/*.yaml') + glob('config/*.rviz')),
        ('share/hotelbot_slam/launch', glob('launch/*.launch.py')),
    ],
    install_requires=['setuptools'],
    entry_points={'console_scripts': [
        'esp32_bridge = hotelbot_slam.drive.esp32_bridge_node:main',
        'mock_esp32 = hotelbot_slam.drive.mock_esp32:main',
        'save_floor_map = hotelbot_slam.mapping.save_floor_map:main',
        'switch_floor = hotelbot_slam.localization.floor_switcher:main',
        'align_maps = hotelbot_slam.alignment.align_maps:main',
        'web_bridge = hotelbot_slam.web.web_bridge:main',
    ]},
)
