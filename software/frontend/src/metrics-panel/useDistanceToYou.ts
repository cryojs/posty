import { useRobot } from '../robot/store';
import { fmtDistance, robotToDevice } from './geo';
import { useDeviceLocation } from './useDeviceLocation';

/**
 * Straight-line distance from the robot to this device, formatted, plus a short note
 * (how sure the location is, or why there's no number).
 */
export function useDistanceToYou(): { value: string; unit: string; note: string } | { value: null; unit?: undefined; note: string } {
  const s = useRobot((st) => st.snapshot);
  const client = useRobot((st) => st.client);
  const device = useDeviceLocation();

  if (device.kind !== 'found') {
    const note = device.kind === 'locating' ? 'finding you…' : device.kind === 'denied' ? 'location blocked' : 'location not available';
    return { value: null, note };
  }
  if (!s) return { value: null, note: 'no robot yet' };
  // once the live robot sends its SLAM map, its pose is in that map's frame
  const onPlan = client?.toFloorPlan ? client.toFloorPlan(s.pose) : s.pose;
  if (!onPlan) return { value: null, note: "robot's map isn't placed on the building" };
  return { ...fmtDistance(robotToDevice(onPlan, device.at)), note: `your location ±${Math.round(device.accuracy)} m` };
}
