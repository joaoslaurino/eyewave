import { describe, it, expect } from 'vitest';
import { fromSizeAndAngle, withTypicalLens } from '../src/app/state/exam';
import { osaIndex, zernikeByIndex } from '../src/core/zernike';

describe('size @ angle', () => {
  it('keeps the size and dips lowest at the rim at the printed angle', () => {
    for (const [n, m, angle] of [[3, 1, 250], [3, 3, 40], [4, 2, 100], [6, 4, 70]] as const) {
      const terms = Object.entries(fromSizeAndAngle(n, m, 0.5, angle));
      expect(Math.hypot(...terms.map(([, c]) => c))).toBeCloseTo(0.5, 12);
      const rim = (degrees: number) =>
        terms.reduce((sum, [j, c]) => sum + c * zernikeByIndex(Number(j), 1, (degrees * Math.PI) / 180), 0);
      for (let d = 0; d < 360; d += 5) expect(rim(d)).toBeGreaterThanOrEqual(rim(angle) - 1e-12);
    }
    expect(fromSizeAndAngle(4, 0, 0.3, 0)).toEqual({ [osaIndex(4, 0)]: 0.3 });
  });
});

describe('a report of the cornea alone', () => {
  it('gains a typical lens, scaled to the exam pupil, in spherical aberration only', () => {
    const spherical = osaIndex(4, 0);
    const eye = withTypicalLens({ [spherical]: 0.27, 7: 0.2 }, 6);
    expect(eye[spherical]).toBeCloseTo(0.13, 12);
    expect(eye[7]).toBe(0.2);
    expect(withTypicalLens({}, 3)[spherical]).toBeCloseTo(-0.14 / 16, 12);
  });
});
