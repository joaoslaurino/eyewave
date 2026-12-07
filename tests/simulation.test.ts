import { describe, it, expect } from 'vitest';
import {
  drawE,
  snellenChart,
  snellenE,
  LETTER_E_AREA,
  type Orientation,
} from '../src/core/optotype';
import {
  applyTransfer,
  convolve,
  convolveSpectrum,
  otfOf,
  perceivedPsf,
  perceivedTransfer,
  PERCEPTION_EPSILON,
  spectrumOf,
} from '../src/core/convolution';
import { createPsfEngine, createPsfSampling, computePsf } from '../src/core/psf';
import { createCoefficientSet, withCoefficient } from '../src/core/wavefront';
import { osaIndex } from '../src/core/zernike';
import { arcmin, mm, rad, radToArcmin, um } from '../src/core/units';

const sum = (values: Float64Array) => values.reduce((a, b) => a + b, 0);

function argmax(values: Float64Array): number {
  let best = 0;
  for (let i = 1; i < values.length; i++) if (values[i]! > values[best]!) best = i;
  return best;
}

/** Deterministic pseudo-random values in [0, 1). */
function random(n: number, seed: number): Float64Array {
  let state = seed;
  return Float64Array.from({ length: n }, () => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return state / 0x7fffffff;
  });
}

/** Circular convolution straight from the definition, kernel origin at the centre. */
function directConvolution(scene: Float64Array, kernel: Float64Array, size: number): Float64Array {
  const out = new Float64Array(size * size);
  const c = size / 2;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let total = 0;
      for (let qy = 0; qy < size; qy++) {
        for (let qx = 0; qx < size; qx++) {
          const ky = (((py - qy + c) % size) + size) % size;
          const kx = (((px - qx + c) % size) + size) % size;
          total += scene[qy * size + qx]! * kernel[ky * size + kx]!;
        }
      }
      out[py * size + px] = total;
    }
  }
  return out;
}

/** Intensity-weighted mean row, with rows measured from the centre. */
function centroidRow(image: Float64Array, size: number): number {
  let weighted = 0;
  let total = 0;
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      const v = image[row * size + column]!;
      weighted += v * (row - size / 2);
      total += v;
    }
  }
  return weighted / total;
}

describe('Snellen E', () => {
  const size = 64;

  it('is 5 arcminutes of 1-arcminute strokes at 20/20', () => {
    // At 0.1 arcmin per sample: 50 pixels tall, strokes of exactly 10.
    const e = snellenE(size, arcmin(0.1), arcmin(5));
    expect(sum(e)).toBeCloseTo(LETTER_E_AREA * 10 * 10, 9);

    const top = size / 2 - 25;
    const column = (c: number) => Array.from({ length: 50 }, (_, r) => e[(top + r) * size + c]!);
    // The spine column is solid; a column through the bars alternates 10 on, 10 off.
    expect(column(top + 5).every((v) => v === 1)).toBe(true);
    expect(column(top + 45)).toEqual(
      Array.from({ length: 50 }, (_, r) => (Math.floor(r / 10) % 2 === 0 ? 1 : 0)),
    );
  });

  it('keeps the exact area when strokes fall between pixels', () => {
    // 4.3 arcmin at 0.1: 43 pixels tall, strokes of 8.6 — partial coverage everywhere.
    const e = snellenE(size, arcmin(0.1), arcmin(4.3));
    expect(sum(e)).toBeCloseTo(LETTER_E_AREA * 8.6 * 8.6, 9);
    expect(Math.max(...e)).toBeLessThanOrEqual(1);
  });

  it('points its bars where it is told', () => {
    const solidEdge: Record<Orientation, (e: Float64Array) => number[]> = {
      // The spine is opposite the bars, so that edge of the letter is solid.
      right: (e) => Array.from({ length: 50 }, (_, r) => e[(7 + r) * size + 7]!),
      left: (e) => Array.from({ length: 50 }, (_, r) => e[(7 + r) * size + 56]!),
      up: (e) => Array.from({ length: 50 }, (_, c) => e[56 * size + 7 + c]!),
      down: (e) => Array.from({ length: 50 }, (_, c) => e[7 * size + 7 + c]!),
    };
    for (const orientation of ['right', 'up', 'left', 'down'] as const) {
      const e = snellenE(size, arcmin(0.1), arcmin(5), orientation);
      expect(sum(e)).toBeCloseTo(LETTER_E_AREA * 100, 9);
      expect(solidEdge[orientation](e).every((v) => v === 1)).toBe(true);
    }
  });

  it('refuses a letter larger than the grid', () => {
    expect(() => snellenE(32, arcmin(0.1), arcmin(5))).toThrow(RangeError);
  });
});

describe('acuity chart', () => {
  const size = 256;
  const angle = arcmin(0.25);

  it('places a letter at an offset exactly that many samples away', () => {
    const centred = snellenE(size, angle, arcmin(5));
    const moved = new Float64Array(size * size);
    drawE(moved, size, angle, arcmin(5), 'right', 10, -5); // 40 samples right, 20 down
    for (let row = 0; row < size - 20; row++) {
      for (let column = 0; column < size - 40; column++) {
        expect(moved[(row + 20) * size + column + 40]).toBe(centred[row * size + column]);
      }
    }
  });

  it('draws every line, largest first, with exactly the light of its letters', () => {
    const chart = snellenChart(size, angle, [50, 30, 20], 50);
    expect(chart.lines.map((l) => l.snellen)).toEqual([50, 30, 20]);
    expect(chart.lines.map((l) => l.letters)).toEqual([2, 3, 5]);
    // Lines descend the chart.
    expect(chart.lines[0]!.centreY).toBeGreaterThan(chart.lines[1]!.centreY);

    const expected = chart.lines.reduce((total, line) => {
      const unitSamples = line.letterHeight / angle / 5;
      return total + line.letters * LETTER_E_AREA * unitSamples ** 2;
    }, 0);
    expect(sum(chart.image)).toBeCloseTo(expected, 6);
  });

  it('points letters in all four directions, never the same one twice running', () => {
    const all = snellenChart(512, arcmin(0.3), [70, 50, 40, 30, 25, 20], 90).lines.flatMap((l) => l.orientations);
    for (const o of ['right', 'up', 'left', 'down']) {
      expect(all.filter((x) => x === o).length).toBeGreaterThan(3);
    }
    all.slice(1).forEach((o, i) => expect(o).not.toBe(all[i]));
  });

  it('is the same chart every time', () => {
    const a = snellenChart(size, angle, [40, 20], 50).image;
    const b = snellenChart(size, angle, [40, 20], 50).image;
    expect(a).toEqual(b);
  });

  it('refuses a chart taller than the grid', () => {
    expect(() => snellenChart(64, angle, [200, 100], 10)).toThrow(RangeError);
  });
});

describe('convolution', () => {
  it('leaves the scene untouched with a point kernel', () => {
    const size = 32;
    const scene = random(size * size, 3);
    const delta = new Float64Array(size * size);
    delta[(size / 2) * size + size / 2] = 1;
    const out = convolve(scene, delta, size);
    for (let i = 0; i < out.length; i++) expect(out[i]!).toBeCloseTo(scene[i]!, 12);
  });

  it('matches the direct sum', () => {
    const size = 16;
    const scene = random(size * size, 11);
    const kernel = random(size * size, 29);
    const expected = directConvolution(scene, kernel, size);
    const actual = convolve(scene, kernel, size);
    for (let i = 0; i < actual.length; i++) expect(actual[i]!).toBeCloseTo(expected[i]!, 9);
  });

  it('conserves light and stays within black and white', () => {
    // A unit-sum, non-negative kernel only redistributes: a 0-1 letter stays in [0, 1].
    const size = 64;
    const e = snellenE(size, arcmin(0.1), arcmin(5));
    const kernel = random(size * size, 7);
    const total = sum(kernel);
    for (let i = 0; i < kernel.length; i++) kernel[i]! /= total;

    const out = convolve(e, kernel, size);
    expect(sum(out)).toBeCloseTo(sum(e), 9);
    expect(Math.min(...out)).toBeGreaterThan(-1e-12);
    expect(Math.max(...out)).toBeLessThan(1 + 1e-12);
  });

  it('reuses a scene spectrum across kernels', () => {
    const size = 16;
    const scene = random(size * size, 5);
    const spectrum = spectrumOf(scene, size);
    for (const seed of [1, 2]) {
      const kernel = random(size * size, seed);
      const once = convolve(scene, kernel, size);
      const reused = convolveSpectrum(spectrum, kernel, size);
      for (let i = 0; i < once.length; i++) expect(reused[i]!).toBeCloseTo(once[i]!, 12);
    }
  });
});

describe('perceived transfer: blur beyond diffraction', () => {
  const size = 128;
  const lambda = um(0.555);
  const sampling = createPsfSampling(size, radToArcmin(rad(lambda / (4 * 4000))), lambda, mm(4));
  const engine = createPsfEngine(sampling, 4);
  const letter = snellenE(size, arcmin(sampling.sampleAngle), arcmin(30 * sampling.sampleAngle));
  const letterSpectrum = spectrumOf(letter, size);

  function otf(set: ReturnType<typeof createCoefficientSet>) {
    return otfOf(perceivedPsf(computePsf(engine, set).intensity, size), size);
  }
  const perfectOtf = otf(createCoefficientSet(4, mm(2)));
  const coneOtf = otf(withCoefficient(createCoefficientSet(4, mm(2)), osaIndex(3, -1), um(0.3)));

  it('passes zero frequency unchanged, so light is conserved', () => {
    const h = perceivedTransfer(coneOtf, perfectOtf);
    expect(h.re[0]!).toBeCloseTo(1, 12);
    expect(h.im[0]!).toBeCloseTo(0, 12);
    const seen = applyTransfer(letterSpectrum, h, size);
    expect(sum(seen)).toBeCloseTo(sum(letter), 6);
  });

  it('never amplifies: aberrations cannot lift the MTF above the diffraction limit', () => {
    const h = perceivedTransfer(coneOtf, perfectOtf);
    for (let i = 0; i < h.re.length; i++) {
      expect(Math.hypot(h.re[i]!, h.im[i]!)).toBeLessThanOrEqual(1 + 1e-9);
    }
  });

  it('restores contrast wherever the perfect eye still has some, and never overshoots', () => {
    // For a perfect eye H = (1 + ε)|O|² / (|O|² + ε), which exceeds the optical
    // MTF |O| exactly when |O| lies between ε and 1, and never exceeds 1. No
    // image can keep frequencies beyond the cut-off, so a pixel-by-pixel
    // comparison with the ideal letter would measure the pupil, not this model.
    const h = perceivedTransfer(perfectOtf, perfectOtf);
    for (let i = 0; i < h.re.length; i++) {
      const mtf = Math.hypot(perfectOtf.re[i]!, perfectOtf.im[i]!);
      expect(Math.abs(h.im[i]!)).toBeLessThan(1e-9);
      expect(h.re[i]!).toBeLessThanOrEqual(1 + 1e-12);
      if (mtf > PERCEPTION_EPSILON + 0.01 && mtf < 0.99) expect(h.re[i]!).toBeGreaterThan(mtf);
    }
  });

  it('brings the perfect eye\'s strokes much closer to white than the optical image', () => {
    // These strokes are 0.71′, thinner than a 20/20 letter's 1′; at the real
    // scale the simulator tests check they come through above 95 %.
    const perceived = applyTransfer(letterSpectrum, perceivedTransfer(perfectOtf, perfectOtf), size);
    const optical = applyTransfer(letterSpectrum, perfectOtf, size);
    // Middle of the spine, on a row with no bar: column 49 + 3, row 58.
    const at = (image: Float64Array) => image[58 * size + 52]!;
    expect(at(optical)).toBeLessThan(0.85);
    expect(at(perceived)).toBeGreaterThan(at(optical) + 0.05);
  });

  it('still blurs an aberrated eye: coma is not compensated, only diffraction', () => {
    const perfect = applyTransfer(letterSpectrum, perceivedTransfer(perfectOtf, perfectOtf), size);
    const cone = applyTransfer(letterSpectrum, perceivedTransfer(coneOtf, perfectOtf), size);
    const distance = (image: Float64Array) =>
      image.reduce((total, v, i) => total + Math.abs(v - letter[i]!), 0);
    expect(distance(cone)).toBeGreaterThan(3 * distance(perfect));
  });
});

describe('what the patient perceives', () => {
  const size = 128;
  const lambda = um(0.555);
  // Padding factor 4 over a 4 mm pupil.
  const sampling = createPsfSampling(size, radToArcmin(rad(lambda / (4 * 4000))), lambda, mm(4));
  const engine = createPsfEngine(sampling, 4);
  const shift = 3;
  const c = (shift * lambda) / (4 * sampling.paddingFactor);

  function tilted(j: number) {
    const set = withCoefficient(createCoefficientSet(4, mm(2)), j, um(c));
    return computePsf(engine, set).intensity;
  }

  it('normalises the PSF to unit sum', () => {
    const perfect = computePsf(engine, createCoefficientSet(4, mm(2))).intensity;
    expect(sum(perceivedPsf(perfect, size))).toBeCloseTo(1, 12);
  });

  it('sees a point raised by a positive vertical tilt', () => {
    // The light leaving the eye goes down (row centre + s), so the fovea looks
    // down and a point straight ahead is seen above it (row centre - s).
    const exit = tilted(osaIndex(1, -1));
    expect(Math.floor(argmax(exit) / size)).toBe(size / 2 + shift);

    const seen = perceivedPsf(exit, size);
    expect(Math.floor(argmax(seen) / size)).toBe(size / 2 - shift);
  });

  it('keeps the horizontal position: the rotation and the change of viewpoint cancel', () => {
    // Exit light goes to the examiner's left, the patient's right; the fovea
    // looks right, so a point ahead appears to the patient's left — which on a
    // screen drawn from the patient's side is the same column.
    const exit = tilted(osaIndex(1, 1));
    const seen = perceivedPsf(exit, size);
    expect(argmax(seen) % size).toBe(argmax(exit) % size);
    expect(argmax(seen) % size).toBe(size / 2 - shift);
  });

  it('moves a whole letter up by exactly the tilt', () => {
    // A ramp of a whole number of samples is an exact circular shift of the
    // PSF, so the tilted image must equal the perfect one moved up 3 rows. A
    // centroid would not do: the Airy tails wrap round the grid and bias it.
    const e = snellenE(size, arcmin(sampling.sampleAngle), arcmin(30 * sampling.sampleAngle));
    const perfect = computePsf(engine, createCoefficientSet(4, mm(2))).intensity;
    const sharp = convolve(e, perceivedPsf(perfect, size), size);
    const seen = convolve(e, perceivedPsf(tilted(osaIndex(1, -1)), size), size);

    for (let row = 0; row < size; row++) {
      for (let column = 0; column < size; column++) {
        const below = ((row + shift) % size) * size + column;
        expect(seen[row * size + column]!).toBeCloseTo(sharp[below]!, 12);
      }
    }
    expect(centroidRow(seen, size)).toBeLessThan(centroidRow(e, size));
  });
});
