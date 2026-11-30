import { describe, expect, it } from 'vitest';
import { keysToDir, padKeyFor } from './drivePad';

const D = Math.SQRT1_2;

describe('drive pad keys', () => {
  it('lights up the button the keys drive like', () => {
    expect(padKeyFor(keysToDir(0, 1))).toBe('f');
    expect(padKeyFor(keysToDir(0, -1))).toBe('b');
    expect(padKeyFor(keysToDir(-1, 0))).toBe('l');
    expect(padKeyFor(keysToDir(1, 0))).toBe('r');
  });

  it('two keys together light the corner button', () => {
    expect(padKeyFor(keysToDir(D, D))).toBe('fr');
    expect(padKeyFor(keysToDir(-D, D))).toBe('fl');
    expect(padKeyFor(keysToDir(-D, -D))).toBe('bl');
    expect(padKeyFor(keysToDir(D, -D))).toBe('br');
  });

  it('drives the same way as the button it lights', () => {
    // down + left backs away to the left, like the ↙ button: reversing while turning clockwise
    expect(keysToDir(-D, -D)).toEqual([-D, -D]);
    expect(keysToDir(-D, D)).toEqual([D, D]);
  });

  it('lights nothing with no keys held', () => {
    expect(keysToDir(0, 0)).toBeNull();
    expect(padKeyFor(null)).toBeNull();
  });
});
