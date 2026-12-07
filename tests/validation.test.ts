import { describe, it, expect } from 'vitest';
import reference from '../validation/reference.json';
import { createRayGrid, geometricPsf } from '../src/core/geometric';
import { otfOf, perceivedPsf, spectrumOf } from '../src/core/convolution';
import { snellenE } from '../src/core/optotype';
import { createPsfEngine, createPsfSampling, computePsf } from '../src/core/psf';
import { createCoefficientSet, withAddedRefraction, withCoefficient, type CoefficientSet } from '../src/core/wavefront';
import { cropCentre } from '../src/render/field';
import { arcmin, deg, diopters, mm, rad, radToArcmin, um } from '../src/core/units';
import { eyeReducer, initialEyeState, viewedCoefficients } from '../src/app/state/eye';

describe('against numpy', () => {
  it('gives the same PSF, Strehl ratio and MTF for an aberrated eye', () => {
    const { size, pupilSamples, wavelength } = reference;
    const angle = radToArcmin(rad((wavelength * pupilSamples) / size / 4000));
    let set = createCoefficientSet(4, mm(2));
    for (const [j, c] of Object.entries(reference.coefficients)) set = withCoefficient(set, Number(j), um(c));

    const psf = computePsf(createPsfEngine(createPsfSampling(size, angle, um(wavelength), mm(4)), 4), set);
    expect(psf.strehl).toBeCloseTo(reference.strehl, 10);
    cropCentre(psf.intensity, size, 16).forEach((v, i) => expect(v).toBeCloseTo(reference.psfCentre[i]!, 10));

    const otf = otfOf(perceivedPsf(psf.intensity, size), size);
    const mtf = (i: number) => Math.hypot(otf.re[i]!, otf.im[i]!);
    reference.mtfHorizontal.forEach((v, k) => expect(mtf(k)).toBeCloseTo(v, 10));
    reference.mtfVertical.forEach((v, k) => expect(mtf(k * size)).toBeCloseTo(v, 10));
  });
});

/**
 * A simple reader of tumbling E's. It matches the blurred letter against the
 * sharp one and the three other directions, and reads the smallest letter whose
 * match reaches a fixed criterion. The criterion is set once, so that a normal
 * eye reads 20/16 at 4 mm; everything else is a prediction. See docs/validation.md.
 */
describe('against measured visual acuity', () => {
  const N = 512;
  const ANGLE = arcmin(0.25);
  const rays = createRayGrid(400);
  const letters = Array.from({ length: 24 }, (_, i) => 2.5 * 10 ** (i * 0.06)).map((height) => {
    const [right, ...others] = (['right', 'left', 'up', 'down'] as const).map((o) =>
      spectrumOf(snellenE(N, ANGLE, arcmin(height), o), N),
    );
    const differences = others.map((other) => {
      const power = other.re.map((re, i) => (re - right!.re[i]!) ** 2 + (other.im[i]! - right!.im[i]!) ** 2);
      return { power, norm: Math.sqrt(power.reduce((a, b) => a + b, 0)) };
    });
    return { height, differences };
  });

  /** Strength of the match at every letter size: blurred by the rays, then by diffraction. */
  function matches(set: CoefficientSet): number[] {
    const { re } = otfOf(geometricPsf(rays, set, ANGLE, N, undefined, 0.05).kernel, N);
    const cutoff = (2 * set.pupilRadius * 1000) / 0.555 / radToArcmin(rad(1));
    const frequency = (k: number) => (k < N / 2 ? k : k - N) / (N * ANGLE);
    for (let i = 0; i < re.length; i++) {
      const s = Math.min(1, Math.hypot(frequency(i % N), frequency(Math.floor(i / N))) / cutoff);
      re[i]! *= (2 / Math.PI) * (Math.acos(s) - s * Math.sqrt(1 - s * s));
    }
    return letters.map(({ differences }) =>
      Math.min(...differences.map(({ power, norm }) => power.reduce((sum, p, i) => sum + p * re[i]!, 0) / norm)),
    );
  }

  /** x in 20/x, interpolated between the letter sizes either side of the criterion. */
  function acuity(set: CoefficientSet): number {
    const m = matches(set);
    const k = m.findIndex((v) => v >= criterion);
    if (k < 1) return k === 0 ? 10 : Infinity;
    const f = (criterion - m[k - 1]!) / (m[k]! - m[k - 1]!);
    return 4 * letters[k - 1]!.height ** (1 - f) * letters[k]!.height ** f;
  }

  const normalAt = (pupilDiameter: number) =>
    viewedCoefficients({ ...eyeReducer(initialEyeState, { type: 'applyPreset', name: 'Normal' }), pupilDiameter });

  const calibration = matches(normalAt(4));
  const above = letters.findIndex((l) => 4 * l.height > 16);
  const share = Math.log(16 / 4 / letters[above - 1]!.height) / Math.log(letters[above]!.height / letters[above - 1]!.height);
  const criterion = calibration[above - 1]! * (1 - share) + calibration[above]! * share;

  it('predicts the acuity lost to defocus within about two lines of Smith (1991)', () => {
    const errors = [3, 4, 6].flatMap((pupil) =>
      [0.25, 0.5, 1, 2, 3].map((defocus) => {
        const eye = withAddedRefraction(normalAt(pupil), { sphere: diopters(-defocus), cylinder: diopters(0), axis: deg(180) });
        const measured = 20 * Math.hypot(1, 0.65 * pupil * defocus);
        return Math.abs(Math.log10(acuity(eye) / measured)) / 0.1; // a chart line is 0.1 log units
      }),
    );
    expect(errors.filter((e) => e <= 2).length).toBeGreaterThanOrEqual(13);
    expect(Math.max(...errors)).toBeLessThan(3);
  }, 60_000);

  it('lets a normal eye read 20/20 by day and lose a line or two at night', () => {
    expect(acuity(normalAt(3))).toBeLessThan(20);
    expect(acuity(normalAt(6))).toBeGreaterThan(20);
    expect(acuity(normalAt(6))).toBeLessThan(32);
  }, 60_000);
});

describe('against the clock-dial rule', () => {
  it('leaves the line at hour h sharpest for a minus cylinder at axis 30 h', () => {
    // A line stays sharp when the blur runs along it. Seen by the patient, hour
    // h points 30 h degrees clockwise from twelve.
    for (const hour of [1, 2, 3, 4, 5, 6]) {
      const eye = withAddedRefraction(createCoefficientSet(4, mm(2)), {
        sphere: diopters(0),
        cylinder: diopters(-1),
        axis: deg(30 * hour),
      });
      const size = 256;
      const { kernel } = geometricPsf(createRayGrid(100), eye, arcmin(0.25), size);
      const angle = (30 * hour * Math.PI) / 180;
      let along = 0;
      let across = 0;
      kernel.forEach((v, i) => {
        const right = (i % size) - size / 2;
        const up = size / 2 - Math.floor(i / size);
        along += v * (right * Math.sin(angle) + up * Math.cos(angle)) ** 2;
        across += v * (right * Math.cos(angle) - up * Math.sin(angle)) ** 2;
      });
      expect(across / along).toBeLessThan(0.01);
    }
  });
});
