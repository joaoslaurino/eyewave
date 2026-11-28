import { describe, it, expect } from 'vitest';
import {
  createPsfSampling,
  createPsfEngine,
  computePsf,
  psfAngleAt,
  type PsfSampling,
} from '../src/core/psf';
import {
  createCoefficientSet,
  withCoefficient,
  withRefraction,
  type CoefficientSet,
} from '../src/core/wavefront';
import { osaIndex } from '../src/core/zernike';
import { arcmin, deg, diopters, mm, radToArcmin, rad, um, type Micrometers } from '../src/core/units';
import { airy, besselJ1 } from './helpers/bessel';

const LAMBDA = um(0.555);
const MAX_ORDER = 4;

/** Sampling with an exact padding factor Q for a given pupil and wavelength. */
function samplingWithPadding(
  size: number,
  padding: number,
  diameter = 6,
  wavelength: Micrometers = LAMBDA,
): PsfSampling {
  // Q = lambda / (D * delta theta), so delta theta = lambda / (Q * D).
  const angle = radToArcmin(rad(wavelength / (padding * diameter * 1000)));
  return createPsfSampling(size, angle, wavelength, mm(diameter));
}

function perfectEye(sampling: PsfSampling): CoefficientSet {
  return createCoefficientSet(MAX_ORDER, mm(sampling.pupilDiameter / 2));
}

function argmax(values: Float64Array): number {
  let best = 0;
  for (let i = 1; i < values.length; i++) if (values[i]! > values[best]!) best = i;
  return best;
}

function sum(values: Float64Array): number {
  let total = 0;
  for (let i = 0; i < values.length; i++) total += values[i]!;
  return total;
}

describe('sampling', () => {
  it('fits the pupil to the angular sampling', () => {
    // M = N * delta theta * D / lambda
    const s = createPsfSampling(256, arcmin(0.1), LAMBDA, mm(6));
    const expected = (256 * (0.1 * Math.PI) / (180 * 60) * 6000) / 0.555;
    expect(s.pupilSamples).toBeCloseTo(expected, 10);
    expect(s.paddingFactor).toBeCloseTo(256 / expected, 10);
    expect(s.field).toBeCloseTo(25.6, 12);
  });

  it('keeps the angular sampling fixed while the pupil changes', () => {
    // The point of the fixed-angle design: only the pupil footprint moves.
    const small = createPsfSampling(256, arcmin(0.1), LAMBDA, mm(3));
    const large = createPsfSampling(256, arcmin(0.1), LAMBDA, mm(6));
    expect(large.sampleAngle).toBe(small.sampleAngle);
    expect(large.pupilSamples / small.pupilSamples).toBeCloseTo(2, 12);
  });

  it('refuses a pupil larger than the grid or too small to sample', () => {
    expect(() => createPsfSampling(64, arcmin(1), LAMBDA, mm(8))).toThrow(RangeError);
    expect(() => createPsfSampling(256, arcmin(0.001), LAMBDA, mm(2))).toThrow(RangeError);
  });

  it('refuses a grid that is not a power of two', () => {
    expect(() => createPsfSampling(200, arcmin(0.1), LAMBDA, mm(6))).toThrow(RangeError);
  });

  it('maps pixels to visual angle with y upwards', () => {
    const s = createPsfSampling(64, arcmin(0.5), LAMBDA, mm(3));
    expect(psfAngleAt(s, 32, 32)).toEqual({ x: 0, y: 0 });
    expect(psfAngleAt(s, 34, 32).x).toBeCloseTo(1, 12);
    expect(psfAngleAt(s, 32, 30).y).toBeCloseTo(1, 12);
  });
});

describe('aberration-free eye', () => {
  const sampling = samplingWithPadding(512, 4);
  const engine = createPsfEngine(sampling, MAX_ORDER);
  const { intensity, strehl } = computePsf(engine, perfectEye(sampling));
  const n = sampling.size;
  const centre = (n / 2) * n + n / 2;

  it('peaks at exactly 1 in the centre', () => {
    expect(strehl).toBeCloseTo(1, 12);
    expect(intensity[centre]!).toBeCloseTo(1, 12);
    expect(argmax(intensity)).toBe(centre);
  });

  it('matches the Airy pattern [2 J1(v)/v]^2', () => {
    // Along a row through the centre, sample k sits at v = pi k / Q. The
    // residual comes from the pupil edge being a staircase of pixels.
    expect(besselJ1(3.8317)).toBeCloseTo(0, 4); // the helper itself
    const q = sampling.paddingFactor;
    for (let k = 0; k <= 24; k++) {
      const v = (Math.PI * k) / q;
      expect(Math.abs(intensity[centre + k]! - airy(v))).toBeLessThan(2e-3);
    }
  });

  it('puts the first dark ring at 1.22 Q samples', () => {
    // At Q = 4 the ring falls between samples 4 and 5, too far apart for any
    // local interpolation: even the exact Airy curve, sampled that coarsely,
    // misleads a parabola by a quarter of a sample. So locate the zero with
    // heavy padding, where the intensity near it really is a parabola.
    const fine = samplingWithPadding(512, 16);
    const psf = computePsf(createPsfEngine(fine, MAX_ORDER), perfectEye(fine)).intensity;
    const row = psf.subarray((n / 2) * n, (n / 2 + 1) * n);

    let k = n / 2 + 1;
    while (row[k + 1]! < row[k]!) k++;
    const [a, b, c] = [row[k - 1]!, row[k]!, row[k + 1]!];
    const zero = k - n / 2 + (0.5 * (a - c)) / (a - 2 * b + c);

    // Within 0.5 %: the residual is the pixel staircase of a 32-sample pupil.
    expect(zero / (1.2197 * fine.paddingFactor)).toBeCloseTo(1, 2);
  });

  it('is symmetric under reflection and under swapping the axes', () => {
    for (let dy = 1; dy < 12; dy++) {
      for (let dx = 0; dx < 12; dx++) {
        const at = (x: number, y: number) => intensity[(n / 2 + y) * n + n / 2 + x]!;
        expect(at(-dx, dy)).toBeCloseTo(at(dx, dy), 12);
        expect(at(dx, -dy)).toBeCloseTo(at(dx, dy), 12);
        expect(at(dy, dx)).toBeCloseTo(at(dx, dy), 12);
      }
    }
  });

  it('depends on wavelength and pupil only through Q', () => {
    // Same padding factor, different eye: identical pattern in samples.
    const other = samplingWithPadding(512, 4, 3, um(0.45));
    const otherPsf = computePsf(createPsfEngine(other, MAX_ORDER), perfectEye(other));
    for (let k = 0; k < 20; k++) {
      expect(otherPsf.intensity[centre + k]!).toBeCloseTo(intensity[centre + k]!, 9);
    }
  });
});

describe('aberrated eye', () => {
  const sampling = samplingWithPadding(128, 4);
  const engine = createPsfEngine(sampling, MAX_ORDER);
  const n = sampling.size;
  const radius = mm(sampling.pupilDiameter / 2);

  function eye(entries: readonly (readonly [number, number])[]): CoefficientSet {
    let set = createCoefficientSet(MAX_ORDER, radius);
    for (const [j, value] of entries) set = withCoefficient(set, j, um(value));
    return set;
  }

  it('conserves energy whatever the aberration', () => {
    // Parseval: aberrations redistribute light, they never remove it.
    const expected = (n * n) / engine.grid.insideCount;
    for (const set of [eye([]), eye([[7, 0.3]]), eye([[4, 0.5], [12, -0.2]])]) {
      const { intensity } = computePsf(engine, set);
      expect(sum(intensity) / expected).toBeCloseTo(1, 10);
    }
  });

  it('lowers the Strehl ratio as RMS grows', () => {
    let previous = 1;
    for (const c of [0.02, 0.05, 0.1]) {
      const { strehl } = computePsf(engine, eye([[12, c]]));
      expect(strehl).toBeLessThan(previous);
      previous = strehl;
    }
  });

  it('agrees with the Marechal approximation for small aberrations', () => {
    // S ~ exp(-(2 pi sigma / lambda)^2) for an RMS sigma well below lambda / 14.
    const sigma = 0.02;
    const { strehl } = computePsf(engine, eye([[12, sigma]]));
    const marechal = Math.exp(-(((2 * Math.PI * sigma) / LAMBDA) ** 2));
    expect(strehl).toBeCloseTo(marechal, 2);
  });

  it('moves the PSF against the slope of a horizontal tilt', () => {
    // W = c * 2x/R. A coefficient of s * lambda / (4Q) is a ramp of exactly s
    // samples, and the ray leaves along -grad W: to the left for positive c.
    const shift = 3;
    const c = (shift * LAMBDA) / (4 * sampling.paddingFactor);
    const result = computePsf(engine, eye([[osaIndex(1, 1), c]]));

    expect(argmax(result.intensity)).toBe((n / 2) * n + n / 2 - shift);
    expect(result.strehl).toBeCloseTo(1, 9);
    expect(result.maxPhaseStep).toBeCloseTo(shift / n, 9);
  });

  it('moves the PSF against the slope of a vertical tilt', () => {
    // Positive vertical tilt raises W towards +y, so the PSF goes down: a
    // larger row index, because row 0 is the top.
    const shift = 2;
    const c = (shift * LAMBDA) / (4 * sampling.paddingFactor);
    const result = computePsf(engine, eye([[osaIndex(1, -1), c]]));

    expect(argmax(result.intensity)).toBe((n / 2 + shift) * n + n / 2);
  });

  it('rotates the PSF by 180 degrees when the wavefront changes sign', () => {
    // P(-W) is the complex conjugate of P(W), whose transform is reflected
    // through the origin. So coma pointing one way becomes coma pointing the other.
    const terms = [[7, 0.25], [5, 0.1], [9, -0.15]] as const;
    const positive = computePsf(engine, eye(terms)).intensity.slice();
    const negative = computePsf(engine, eye(terms.map(([j, v]) => [j, -v] as const))).intensity;

    for (let row = 0; row < n; row++) {
      for (let column = 0; column < n; column++) {
        const mirrored = ((n - row) % n) * n + ((n - column) % n);
        expect(negative[row * n + column]!).toBeCloseTo(positive[mirrored]!, 12);
      }
    }
  });

  it('flags defocus too large for the field as aliased', () => {
    const mild = withRefraction(eye([]), { sphere: diopters(-0.25), cylinder: diopters(0), axis: deg(180) });
    const strong = withRefraction(eye([]), { sphere: diopters(-2), cylinder: diopters(0), axis: deg(180) });
    expect(computePsf(engine, mild).aliased).toBe(false);
    expect(computePsf(engine, strong).aliased).toBe(true);
  });

  it('refuses coefficients measured over a different pupil', () => {
    const wrong = createCoefficientSet(MAX_ORDER, mm(2));
    expect(() => computePsf(engine, wrong)).toThrow(RangeError);
  });

  it('writes into a supplied buffer', () => {
    const buffer = new Float64Array(n * n);
    expect(computePsf(engine, eye([]), buffer).intensity).toBe(buffer);
  });
});
