import type { RobotClient } from './RobotClient';

/**
 * Placeholder for the real robot once the ROS 2 + Nav2 stack exists (issues #1–#3).
 *
 * Plan: connect to rosbridge_server over a websocket (roslibjs) and map:
 *   /map                 nav_msgs/OccupancyGrid       → getFloorPlan().grid
 *   /amcl_pose (or tf)   PoseWithCovarianceStamped    → snapshot.pose
 *   /plan                nav_msgs/Path                → snapshot.path
 *   /navigate_to_pose    nav2_msgs/action/NavigateToPose → sendGoal / cancel
 *   /battery_state       sensor_msgs/BatteryState     → snapshot.battery
 *   camera               web_video_server MJPEG URL   → CameraFeed
 * planPath() can call Nav2's ComputePathToPose action for the preview line.
 */
export function createRosbridgeClient(url: string): RobotClient {
  throw new Error(
    `Live robot connection (${url}) is not implemented yet. Run with VITE_ROBOT_MODE=sim.`,
  );
}
