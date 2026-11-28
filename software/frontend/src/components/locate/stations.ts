/** Where Posty can be ordered from. One for now; add more and the closest one wins. */
export interface Station {
  id: string;
  name: string;
  lat: number;
  lon: number;
  /**
   * Compass bearing (degrees clockwise from true north) of the floor map's +x axis,
   * so the globe's north lines up with the floor plan when the zoom hands off.
   */
  mapXBearing: number;
}

export const STATIONS: Station[] = [
  {
    id: 'eng-lg',
    name: 'ENG lower ground, TMU',
    // George Vari Engineering & Computing Centre, 245 Church St, Toronto
    lat: 43.6577,
    lon: -79.3773,
    // map +x runs south down Church St, and Toronto's street grid sits ~16.7° west of true north
    mapXBearing: 163.3,
  },
];

const EARTH_KM = 6371;
const rad = (d: number) => (d * Math.PI) / 180;

/** Great-circle distance in km. */
export function distanceKm(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const dLat = rad(bLat - aLat);
  const dLon = rad(bLon - aLon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function closestStation(lat: number, lon: number): { station: Station; km: number } {
  let best = STATIONS[0];
  let bestKm = Infinity;
  for (const s of STATIONS) {
    const km = distanceKm(lat, lon, s.lat, s.lon);
    if (km < bestKm) {
      best = s;
      bestKm = km;
    }
  }
  return { station: best, km: bestKm };
}
