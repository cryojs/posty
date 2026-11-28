import { describe, expect, it } from 'vitest';
import { buildPaperEarth, isLand, latLonToVector, terrainAt, vectorToLatLon } from './earth';

describe('land mask', () => {
  it.each([
    ['Toronto', 43.7, -79.4],
    ['London', 51.5, -0.1],
    ['Sahara', 23, 10],
    ['Beijing', 39.9, 116.4],
    ['Sao Paulo', -23.5, -46.6],
    ['Sydney outback', -25, 134],
  ])('%s is land', (_, lat, lon) => expect(isLand(lat, lon)).toBe(true));

  it.each([
    ['mid Atlantic', 30, -40],
    ['mid Pacific', 0, -150],
    ['Indian Ocean', -20, 80],
    ['Southern Ocean', -55, 0],
  ])('%s is sea', (_, lat, lon) => expect(isLand(lat, lon)).toBe(false));

  it('wraps longitude', () => {
    expect(isLand(51.5, -0.1 + 360)).toBe(isLand(51.5, -0.1));
  });
});

describe('terrain', () => {
  it('colours deserts, ice and the rest', () => {
    expect(terrainAt(23, 10)).toBe('sand');
    expect(terrainAt(72, -40)).toBe('ice'); // Greenland
    expect(terrainAt(-80, 0)).toBe('ice'); // Antarctica
    expect(terrainAt(48, 10)).toBe('green');
    expect(terrainAt(0, -150)).toBe('ocean');
  });
});

describe('coordinates', () => {
  it('round-trips lat/lon through a vector', () => {
    const { lat, lon } = vectorToLatLon(latLonToVector(43.7, -79.4));
    expect(lat).toBeCloseTo(43.7, 6);
    expect(lon).toBeCloseTo(-79.4, 6);
  });
  it('puts longitude 0 towards +z and 90E towards +x', () => {
    expect(latLonToVector(0, 0).z).toBeCloseTo(1);
    expect(latLonToVector(0, 90).x).toBeCloseTo(1);
  });
});

describe('buildPaperEarth', () => {
  const geo = buildPaperEarth({ detail: 6 });
  const pos = geo.getAttribute('position');

  it('folds every icosphere face into three triangles', () => {
    expect(pos.count).toBe(20 * 7 * 7 * 3 * 3);
    expect(geo.getAttribute('color').count).toBe(pos.count);
  });

  it('stays close to the unit sphere', () => {
    for (let i = 0; i < pos.count; i++) {
      const r = Math.hypot(pos.getX(i), pos.getY(i), pos.getZ(i));
      expect(r).toBeGreaterThan(0.95);
      expect(r).toBeLessThan(1.06);
    }
  });
});
