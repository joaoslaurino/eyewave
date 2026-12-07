import { describe, it, expect } from 'vitest';
import { perfectMtf, radialMtf } from '../src/core/mtf';
import { computePsf, createPsfEngine, createPsfSampling } from '../src/core/psf';
import { createCoefficientSet, withCoefficient, type CoefficientSet } from '../src/core/wavefront';
import { arcmin, mm, um } from '../src/core/units';

const WAVELENGTH = um(0.555);

function measure(size: number, pupil: number, set: CoefficientSet) {
  const engine = createPsfEngine(createPsfSampling(size, arcmin(0.1), WAVELENGTH, mm(pupil)), 4);
  const { intensity, aliased } = computePsf(engine, set);
  return { aliased, ...radialMtf(intensity, size, arcmin(0.1)) };
}

describe('MTF', () => {
  it('matches the closed form for a perfect eye at every pupil', () => {
    for (const pupil of [3, 5, 8]) {
      const { step, contrast } = measure(512, pupil, createCoefficientSet(4, mm(pupil / 2)));
      expect(contrast[0]).toBeCloseTo(1, 12);
      contrast.forEach((c, k) => expect(Math.abs(c - perfectMtf(k * step, mm(pupil), WAVELENGTH))).toBeLessThan(0.01));
    }
  });

  it('stays right when the blur is too wide for its PSF to fit the grid', () => {
    // The same eye on a grid twice as wide, which does hold the PSF.
    const eye = withCoefficient(withCoefficient(createCoefficientSet(4, mm(3)), 12, um(0.5)), 7, um(0.5));
    const small = measure(512, 6, eye);
    const large = measure(1024, 6, eye);
    expect([small.aliased, large.aliased]).toEqual([true, false]);
    small.contrast.forEach((c, k) => {
      if (k > 2) expect(Math.abs(c - large.contrast[2 * k]!)).toBeLessThan(0.03);
    });
  });
});
