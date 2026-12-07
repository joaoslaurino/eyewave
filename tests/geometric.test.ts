import { describe, it, expect } from 'vitest';
import { cartesianBasis, createRayGrid, geometricPsf, toCartesian } from '../src/core/geometric';
import { createCoefficientSet, withCoefficient, withRefraction } from '../src/core/wavefront';
import { modeCount, osaIndex, zernikeByIndex } from '../src/core/zernike';
import { createPsfEngine, createPsfSampling, computePsf } from '../src/core/psf';
import { perceivedPsf } from '../src/core/convolution';
import { arcmin, arcminToRad, deg, diopters, mm, rad, radToArcmin, um } from '../src/core/units';

const sum = (values: Float64Array) => values.reduce((a, b) => a + b, 0);

function centroid(kernel: Float64Array, size: number): [number, number] {
  let total = 0;
  let cx = 0;
  let cy = 0;
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      const v = kernel[row * size + column]!;
      total += v;
      cx += v * (column - size / 2);
      cy += v * (row - size / 2);
    }
  }
  return [cx / total, cy / total];
}

describe('Zernike modes as Cartesian polynomials', () => {
  it('reproduces every mode up to sixth order exactly', () => {
    const basis = cartesianBasis(6);
    expect(basis.exponents).toHaveLength(28);
    for (let j = 0; j < modeCount(6); j++) {
      for (const [x, y] of [[0.3, -0.7], [-0.9, 0.1], [0, 0], [0.5, 0.5]] as const) {
        let value = 0;
        basis.exponents.forEach(([p, q], k) => (value += basis.coefficients[j]![k]! * x ** p * y ** q));
        expect(value).toBeCloseTo(zernikeByIndex(j, Math.hypot(x, y), Math.atan2(y, x)), 10);
      }
    }
  });

  it('turns defocus into its textbook form, √3 (2x² + 2y² − 1)', () => {
    const set = withCoefficient(createCoefficientSet(4, mm(2)), osaIndex(2, 0), um(1));
    const weights = toCartesian(set);
    const exponents = cartesianBasis(4).exponents;
    const at = (p: number, q: number) => weights[exponents.findIndex(([a, b]) => a === p && b === q)]!;
    expect(at(0, 0)).toBeCloseTo(-Math.sqrt(3), 10);
    expect(at(2, 0)).toBeCloseTo(2 * Math.sqrt(3), 10);
    expect(at(0, 2)).toBeCloseTo(2 * Math.sqrt(3), 10);
    expect(at(1, 1)).toBeCloseTo(0, 10);
  });
});

describe('geometric PSF', () => {
  const size = 128;
  const angle = arcmin(0.1);
  const rays = createRayGrid(200);

  it('sends every ray of a perfect eye to the centre', () => {
    const { kernel, captured } = geometricPsf(rays, createCoefficientSet(4, mm(2)), angle, size);
    expect(captured).toBeCloseTo(1, 12);
    expect(kernel[(size / 2) * size + size / 2]!).toBeCloseTo(1, 12);
  });

  it('moves a point up by exactly the tilt, as the wave PSF does', () => {
    // A vertical tilt whose slope is 3 samples: c = s dθ R / 2 (in mm and mrad).
    const s = 3;
    const c = (s * arcminToRad(angle) * 1000 * 2) / 2;
    const set = withCoefficient(createCoefficientSet(4, mm(2)), osaIndex(1, -1), um(c));
    const { kernel } = geometricPsf(rays, set, angle, size);
    expect(kernel[(size / 2 - s) * size + size / 2]!).toBeCloseTo(1, 9);
  });

  it('spreads defocus into a uniform disc of diameter |M| × D', () => {
    // A 1 D myope at 4 mm: rays at the pupil edge leave at 2 mm × 1 D = 2 mrad,
    // so the disc has a radius of 2 mrad = 6.875′ = 68.75 samples at 0.1′.
    const set = withRefraction(createCoefficientSet(4, mm(2)), {
      sphere: diopters(-1),
      cylinder: diopters(0),
      axis: deg(180),
    });
    const fine = geometricPsf(createRayGrid(400), set, angle, 256).kernel;
    const radius = radToArcmin(rad(2e-3)) / 0.1;

    let outside = 0;
    for (let row = 0; row < 256; row++) {
      for (let column = 0; column < 256; column++) {
        const r = Math.hypot(column - 128, row - 128);
        if (r > radius + 1.5) outside += fine[row * 256 + column]!;
      }
    }
    expect(outside).toBeLessThan(1e-12);
    // Uniform: equal light in equal areas, compared well inside the edge.
    const ring = (r0: number, r1: number) => {
      let total = 0;
      for (let row = 0; row < 256; row++) {
        for (let column = 0; column < 256; column++) {
          const r = Math.hypot(column - 128, row - 128);
          if (r >= r0 && r < r1) total += fine[row * 256 + column]!;
        }
      }
      return total / (Math.PI * (r1 * r1 - r0 * r0));
    };
    expect(ring(10, 30) / ring(30, 50)).toBeCloseTo(1, 1);
  });

  it('dims rays from the rim by the Stiles-Crawford effect', () => {
    // With 1 D of defocus a ray from r mm lands r mrad away, so the mean square
    // spread is the mean square pupil radius the light came from.
    const set = withRefraction(createCoefficientSet(4, mm(3)), { sphere: diopters(-1), cylinder: diopters(0), axis: deg(180) });
    const spread = (b: number) => {
      const { kernel } = geometricPsf(rays, set, arcmin(0.25), 256, undefined, b);
      expect(sum(kernel)).toBeCloseTo(1, 9);
      return kernel.reduce((t, v, i) => t + v * (((i % 256) - 128) ** 2 + (Math.floor(i / 256) - 128) ** 2), 0);
    };
    const k = 0.05 * Math.LN10 * 9;
    const expected = (1 / k - 1 / (Math.exp(k) - 1)) / 0.5; // mean r² against a uniform pupil's
    expect(spread(0.05) / spread(0)).toBeCloseTo(expected, 2);
  });

  it('drops the rays that miss the grid instead of wrapping them round', () => {
    const set = withRefraction(createCoefficientSet(4, mm(3)), {
      sphere: diopters(-6),
      cylinder: diopters(0),
      axis: deg(180),
    });
    const { kernel, captured } = geometricPsf(rays, set, angle, size);
    expect(captured).toBeLessThan(0.5);
    expect(sum(kernel)).toBeCloseTo(captured, 12);
  });

  it('agrees with theory and with the wave PSF on where coma centres the light', () => {
    // A theorem of Fourier optics: the centroid of the PSF is the mean ray
    // direction, -mean(grad W). For Z(3,-1) the mean y-slope over the disc is
    // exactly √8 per unit radius, so c = 0.15 µm over 2 mm moves the light by
    // √8 · 0.15 / 2 = 0.212 mrad. Perceived, that is upwards.
    const lambda = um(0.555);
    const n = 256;
    const sampling = createPsfSampling(n, radToArcmin(rad(lambda / (4 * 4000))), lambda, mm(4));
    const set = withCoefficient(createCoefficientSet(4, mm(2)), osaIndex(3, -1), um(0.15));
    const expected = -(Math.sqrt(8) * 0.15 * 1e-3) / 2 / arcminToRad(arcmin(sampling.sampleAngle));

    const rayPsf = geometricPsf(createRayGrid(300), set, arcmin(sampling.sampleAngle), n).kernel;
    const [rx, ry] = centroid(rayPsf, n);
    expect(rx).toBeCloseTo(0, 6);
    expect(ry).toBeCloseTo(expected, 2);

    // The wave PSF agrees in direction and, within the bias of its periodic
    // grid — the comet's tail wraps round and pulls the centroid in — in size.
    const wave = perceivedPsf(computePsf(createPsfEngine(sampling, 4), set).intensity, n);
    const [wx, wy] = centroid(wave, n);
    expect(wx).toBeCloseTo(0, 6);
    expect(wy / expected).toBeGreaterThan(0.9);
    expect(wy / expected).toBeLessThan(1.02);
  });
});

describe('starbursts', () => {
  const size = 512;
  const angle = arcmin(0.25);
  const rays = createRayGrid(500);
  const lines = 16;

  /** In focus at its centre, with a post-LASIK amount of spherical aberration: 0.5 µm over 6 mm. */
  function eye(pupil: number, spherical = 0.5) {
    const c = spherical * (pupil / 6) ** 4;
    // Z(4,0) carries -6√5 ρ²; √15 of Z(2,0) = √3 (2ρ² - 1) cancels it, leaving pure r⁴.
    return withCoefficient(withCoefficient(createCoefficientSet(4, mm(pupil / 2)), osaIndex(4, 0), um(c)), osaIndex(2, 0), um(Math.sqrt(15) * c));
  }
  /** Ripple that focuses the lines: 4 / lines² of the spherical error at the rim. */
  const ripple = { amplitude: (4 * 6 * Math.sqrt(5) * 0.5) / lines ** 2, lines };
  const psf = (pupil: number, spherical?: number) =>
    geometricPsf(rays, eye(pupil, spherical), angle, size, undefined, 0, ripple).kernel;

  /** Light by direction, in a ring between two radii in arcminutes. */
  function ring(kernel: Float64Array, from: number, to: number) {
    const bins = new Array<number>(lines * 8).fill(0);
    kernel.forEach((v, i) => {
      const x = (i % size) - size / 2;
      const y = Math.floor(i / size) - size / 2;
      const r = Math.hypot(x, y) * angle;
      if (r < from || r > to) return;
      const turn = Math.atan2(y, x) / (2 * Math.PI) + 1;
      bins[Math.round(turn * bins.length) % bins.length]! += v;
    });
    return bins;
  }

  it('gathers spherical aberration into as many separate lines as the lens has ripples', () => {
    const bins = ring(psf(6), 10, 18);
    const peak = Math.max(...bins);
    const starts = bins.filter((v, i) => v > peak / 2 && bins.at(i - 1)! <= peak / 2);
    expect(starts).toHaveLength(lines);
    expect(Math.min(...bins)).toBeLessThan(peak / 5); // darker between them
  });

  it('needs the spherical aberration, and a wide pupil', () => {
    const beyond = (kernel: Float64Array, radius: number) => sum(Float64Array.from(ring(kernel, radius, 1000)));
    expect(beyond(psf(6), 5)).toBeGreaterThan(0.3);
    expect(beyond(psf(6, 0), 5)).toBeLessThan(0.01);
    // Xu et al. (2018, 2019): none below 3 mm, about 1.5 degrees across at 7 mm after LASIK.
    expect(beyond(psf(3), 5)).toBe(0);
    expect(beyond(psf(7), 40)).toBeGreaterThan(0);
    expect(beyond(psf(7), 50)).toBe(0);
  });
});
