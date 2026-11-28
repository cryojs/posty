"""Play a recorded (or simulated) drive through our real mapping setup and record the result.

This runs exactly what the robot runs, `ros2 launch hotelbot_slam mapping.launch.py`,
except that odometry and scans come from a bag instead of the hardware. While the
bag plays we record:
  poses.csv        slam_toolbox's pose estimate for every scan it added to the graph
                   (the "online" trajectory: what the robot believed at that moment)
  graph_final.csv  positions of all graph nodes after the last optimization
                   (the "final" trajectory, corrected by every loop closure)
  maps/floor_1/    the finished map, saved with our own save_floor_map tool
  stats.json       CPU time slam_toolbox used, number of nodes, run time

    python run_slam.py ~/hotelslam_runs/bags/baseline --out ~/hotelslam_runs/slam/baseline
"""

import argparse
import csv
import json
import math
import os
import signal
import subprocess
import tempfile
import time

import rclpy
import yaml
from geometry_msgs.msg import PoseWithCovarianceStamped
from lifecycle_msgs.msg import State
from lifecycle_msgs.srv import GetState
from visualization_msgs.msg import MarkerArray

HERE = os.path.dirname(os.path.abspath(__file__))
MAPPING_PARAMS = os.path.join(HERE, '..', 'hotelbot_slam', 'config', 'mapping.yaml')
IDLE_AFTER_BAG_S = 5.0  # stop once slam_toolbox has produced nothing new for this long


def yaw_of(q):
    return math.atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.y * q.y + q.z * q.z))


def wait_until_active(node, lifecycle_node, timeout_s=60.0):
    """Block until a lifecycle node (slam_toolbox, amcl, ...) reports itself active.

    Starting the recording earlier would lose the first scans, exactly like
    driving off before SLAM is ready on the real robot.
    """
    client = node.create_client(GetState, f'/{lifecycle_node}/get_state')
    end = time.monotonic() + timeout_s
    while time.monotonic() < end:
        if client.wait_for_service(timeout_sec=1.0):
            future = client.call_async(GetState.Request())
            rclpy.spin_until_future_complete(node, future, timeout_sec=2.0)
            if future.result() and future.result().current_state.id == State.PRIMARY_STATE_ACTIVE:
                return
        time.sleep(0.5)
    raise RuntimeError(f'{lifecycle_node} did not become active within {timeout_s}s')


class Recorder:
    """Listens to slam_toolbox while the bag plays."""

    def __init__(self):
        self.node = rclpy.create_node('slam_recorder')
        self.poses, self.graph, self.last_update = [], {}, time.monotonic()
        self.node.create_subscription(PoseWithCovarianceStamped, '/pose', self.on_pose, 100)
        self.node.create_subscription(MarkerArray, '/slam_toolbox/graph_visualization', self.on_graph, 10)

    def on_pose(self, msg):
        p = msg.pose.pose
        t = msg.header.stamp.sec + msg.header.stamp.nanosec * 1e-9
        self.poses.append((t, p.position.x, p.position.y, yaw_of(p.orientation)))
        self.last_update = time.monotonic()

    def on_graph(self, msg):
        nodes = {m.id: (m.pose.position.x, m.pose.position.y) for m in msg.markers if m.ns == 'slam_toolbox'}
        if nodes:
            self.graph = nodes

    def spin_for(self, seconds):
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            rclpy.spin_once(self.node, timeout_sec=0.05)


def params_file(overrides):
    """mapping.yaml with some values replaced (used for dataset-specific lidar ranges)."""
    if not overrides:
        return os.path.abspath(MAPPING_PARAMS)
    with open(MAPPING_PARAMS) as f:
        params = yaml.safe_load(f)
    params['slam_toolbox']['ros__parameters'].update(overrides)
    path = tempfile.NamedTemporaryFile('w', suffix='.yaml', delete=False).name
    with open(path, 'w') as f:
        yaml.safe_dump(params, f)
    return path


def cpu_seconds(name, group):
    """CPU time (user + system) used so far by the process with this name in our launch's group.

    Looking only inside our own process group keeps parallel runs from measuring each other.
    """
    pid = subprocess.run(['pgrep', '-g', str(group), '-f', name], capture_output=True, text=True).stdout.split()
    if not pid:
        return None
    with open(f'/proc/{pid[0]}/stat') as f:
        fields = f.read().rsplit(')', 1)[1].split()
    return (int(fields[11]) + int(fields[12])) / os.sysconf('SC_CLK_TCK')


def start(cmd, log_path):
    return subprocess.Popen(cmd, stdout=open(log_path, 'w'), stderr=subprocess.STDOUT, start_new_session=True)


def stop(proc):
    if proc.poll() is None:
        os.killpg(proc.pid, signal.SIGINT)
        try:
            proc.wait(timeout=15)
        except subprocess.TimeoutExpired:
            os.killpg(proc.pid, signal.SIGKILL)


def run(bag_dir, out_dir, rate, laser_x, laser_yaw, overrides):
    os.makedirs(out_dir, exist_ok=True)
    launch = start(['ros2', 'launch', 'hotelbot_slam', 'mapping.launch.py', 'use_sim_time:=true',
                    'start_odometry:=false', 'laser_frame:=laser', f'laser_x:={laser_x}', f'laser_yaw:={laser_yaw}',
                    f'slam_params:={params_file(overrides)}'], os.path.join(out_dir, 'slam.log'))
    rclpy.init()
    recorder = Recorder()
    try:
        wait_until_active(recorder.node, 'slam_toolbox')
        recorder.spin_for(1.0)  # let subscriptions connect
        cpu_start = cpu_seconds('async_slam_toolbox_node', launch.pid)
        wall_start = time.monotonic()
        # --delay: give ROS discovery time to connect the player to slam_toolbox, or the first scans are lost.
        player = start(['ros2', 'bag', 'play', os.path.join(bag_dir, 'bag'), '--clock', '100', '--delay', '3',
                        '--rate', str(rate)], os.path.join(out_dir, 'play.log'))
        while player.poll() is None:
            recorder.spin_for(0.5)
        while time.monotonic() - recorder.last_update < IDLE_AFTER_BAG_S:
            recorder.spin_for(0.5)
        recorder.spin_for(3.0)  # one more map/graph publication after the last scan
        cpu = cpu_seconds('async_slam_toolbox_node', launch.pid)

        saved = subprocess.run(['ros2', 'run', 'hotelbot_slam', 'save_floor_map', '--floor', '1',
                                '--maps-dir', os.path.join(out_dir, 'maps')], capture_output=True, text=True)
        stats = {'rate': rate, 'nodes': len(recorder.poses), 'graph_nodes': len(recorder.graph),
                 'cpu_s': None if cpu is None or cpu_start is None else round(cpu - cpu_start, 2),
                 'wall_s': round(time.monotonic() - wall_start, 1),
                 'map_saved': saved.returncode == 0, 'save_output': (saved.stdout + saved.stderr).strip()[-500:]}
    finally:
        stop(launch)
        recorder.node.destroy_node()
        rclpy.try_shutdown()

    with open(os.path.join(out_dir, 'poses.csv'), 'w', newline='') as f:
        csv.writer(f).writerows([('t', 'x', 'y', 'theta'), *recorder.poses])
    with open(os.path.join(out_dir, 'graph_final.csv'), 'w', newline='') as f:
        csv.writer(f).writerows([('id', 'x', 'y'), *[(i, *xy) for i, xy in sorted(recorder.graph.items())]])
    with open(os.path.join(out_dir, 'stats.json'), 'w') as f:
        json.dump(stats, f, indent=2)
    return stats


def main():
    parser = argparse.ArgumentParser(description='Run slam_toolbox (our mapping.launch.py) on a bag.')
    parser.add_argument('bag_dir', help='folder containing bag/ (from simulator or dataset converter)')
    parser.add_argument('--out', required=True)
    parser.add_argument('--rate', type=float, default=1.0, help='bag playback speed')
    parser.add_argument('--param', action='append', default=[], metavar='KEY=VALUE',
                        help='override a mapping.yaml value, e.g. max_laser_range=25.0')
    args = parser.parse_args()

    meta_path = os.path.join(args.bag_dir, 'meta.json')
    settings = json.load(open(meta_path)).get('settings', {}) if os.path.exists(meta_path) else {}
    overrides = {k: yaml.safe_load(v) for k, v in (p.split('=', 1) for p in args.param)}
    stats = run(args.bag_dir, args.out, args.rate, settings.get('laser_x', 0.0),
                settings.get('laser_yaw', 0.0), overrides)
    print(json.dumps(stats, indent=2))


if __name__ == '__main__':
    main()
