import { useEffect, useState } from 'react';
import type { LatLon } from './geo';

export type DeviceLocation =
  | { kind: 'locating' }
  | { kind: 'found'; at: LatLon; /** meters, how sure the browser is */ accuracy: number }
  | { kind: 'denied' }
  | { kind: 'unavailable' };

/**
 * Where this device is, kept up to date while the page is open. The location stays in
 * the browser; nothing is sent anywhere. Browsers only allow it on https or localhost,
 * and ask the person first.
 */
export function useDeviceLocation(): DeviceLocation {
  const [loc, setLoc] = useState<DeviceLocation>(() =>
    typeof navigator !== 'undefined' && navigator.geolocation && window.isSecureContext ? { kind: 'locating' } : { kind: 'unavailable' },
  );

  useEffect(() => {
    if (loc.kind === 'unavailable') return;
    const id = navigator.geolocation.watchPosition(
      (p) => setLoc({ kind: 'found', at: { lat: p.coords.latitude, lon: p.coords.longitude }, accuracy: p.coords.accuracy }),
      (e) => setLoc(e.code === e.PERMISSION_DENIED ? { kind: 'denied' } : { kind: 'unavailable' }),
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, []);

  return loc;
}
