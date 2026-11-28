import { describe, it, expect } from 'vitest';
import {
  createComplexArray,
  isPowerOfTwo,
  fft,
  ifft,
  fft2d,
  ifft2d,
  fftShift2d,
  magnitudeSquared,
  type ComplexArray,
} from '../src/core/fft';
import { dft, dft2d } from './helpers/dft';

function fromReal(values: readonly number[]): ComplexArray {
  return { re: Float64Array.from(values), im: new Float64Array(values.length) };
}

function copyOf(data: ComplexArray): ComplexArray {
  return { re: Float64Array.from(data.re), im: Float64Array.from(data.im) };
}

/** Deterministic pseudo-random data, so a failure is always reproducible. */
function randomComplex(n: number, seed = 1): ComplexArray {
  let state = seed;
  const next = () => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return state / 0x7fffffff - 0.5;
  };
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    re[i] = next();
    im[i] = next();
  }
  return { re, im };
}

function expectClose(actual: ComplexArray, expected: ComplexArray, digits = 9) {
  expect(actual.re.length).toBe(expected.re.length);
  for (let i = 0; i < actual.re.length; i++) {
    expect(actual.re[i]!).toBeCloseTo(expected.re[i]!, digits);
    expect(actual.im[i]!).toBeCloseTo(expected.im[i]!, digits);
  }
}

describe('preconditions', () => {
  it('recognises powers of two', () => {
    expect(isPowerOfTwo(1)).toBe(true);
    expect(isPowerOfTwo(1024)).toBe(true);
    expect(isPowerOfTwo(0)).toBe(false);
    expect(isPowerOfTwo(6)).toBe(false);
    expect(isPowerOfTwo(-8)).toBe(false);
    expect(isPowerOfTwo(2.5)).toBe(false);
  });

  it('refuses a length that is not a power of two', () => {
    expect(() => fft(fromReal([1, 2, 3]))).toThrow(RangeError);
  });

  it('refuses mismatched real and imaginary lengths', () => {
    expect(() =>
      fft({ re: new Float64Array(8), im: new Float64Array(4) }),
    ).toThrow(RangeError);
  });

  it('handles a single sample as the identity', () => {
    const data = fromReal([3.5]);
    fft(data);
    expect(data.re[0]).toBeCloseTo(3.5, 12);
    expect(data.im[0]).toBeCloseTo(0, 12);
  });
});

describe('analytic cases', () => {
  it('transforms a delta at the origin into a constant', () => {
    const data = createComplexArray(16);
    data.re[0] = 1;
    fft(data);

    for (let k = 0; k < 16; k++) {
      expect(data.re[k]!).toBeCloseTo(1, 12);
      expect(data.im[k]!).toBeCloseTo(0, 12);
    }
  });

  it('transforms a constant into a delta at the origin', () => {
    const n = 16;
    const data = { re: new Float64Array(n).fill(1), im: new Float64Array(n) };
    fft(data);

    expect(data.re[0]!).toBeCloseTo(n, 12);
    for (let k = 1; k < n; k++) {
      expect(Math.hypot(data.re[k]!, data.im[k]!)).toBeLessThan(1e-12);
    }
  });

  it('concentrates a complex exponential into a single bin', () => {
    // x_n = exp(+2i pi k0 n / N) must transform to N at bin k0 and nothing else.
    const n = 32;
    const k0 = 5;
    const data = createComplexArray(n);
    for (let t = 0; t < n; t++) {
      const angle = (2 * Math.PI * k0 * t) / n;
      data.re[t] = Math.cos(angle);
      data.im[t] = Math.sin(angle);
    }

    fft(data);

    expect(data.re[k0]!).toBeCloseTo(n, 10);
    for (let k = 0; k < n; k++) {
      if (k === k0) continue;
      expect(Math.hypot(data.re[k]!, data.im[k]!)).toBeLessThan(1e-10);
    }
  });

  it('keeps the spectrum of a real symmetric sequence real', () => {
    // A real, even sequence has a real transform; any imaginary part would mean
    // a sign or indexing error in the butterfly.
    // x[n] = x[N-n]: 4 at the origin, then the pairs (2,2), (1,1), (0,0), and 3
    // at index 4, which pairs with itself.
    const data = fromReal([4, 2, 1, 0, 3, 0, 1, 2]);
    fft(data);
    for (let k = 0; k < 8; k++) {
      expect(Math.abs(data.im[k]!)).toBeLessThan(1e-12);
    }
  });

  it('shifts a delta into a pure phase ramp', () => {
    // A delta at index 1 transforms to exp(-2i pi k / N): unit modulus at every
    // frequency, with linearly increasing phase.
    const n = 8;
    const data = createComplexArray(n);
    data.re[1] = 1;
    fft(data);

    for (let k = 0; k < n; k++) {
      expect(Math.hypot(data.re[k]!, data.im[k]!)).toBeCloseTo(1, 12);
      expect(data.re[k]!).toBeCloseTo(Math.cos((-2 * Math.PI * k) / n), 12);
      expect(data.im[k]!).toBeCloseTo(Math.sin((-2 * Math.PI * k) / n), 12);
    }
  });
});

describe('agreement with the direct transform', () => {
  it('matches the definition for every size up to 256', () => {
    // The decisive test: the restructured algorithm against the textbook sum.
    for (const n of [2, 4, 8, 16, 32, 64, 128, 256]) {
      const original = randomComplex(n, n);
      const expected = dft(original, -1);
      const actual = fft(copyOf(original));
      expectClose(actual, expected, 9);
    }
  });

  it('matches the definition in the inverse direction', () => {
    for (const n of [4, 16, 64]) {
      const original = randomComplex(n, n + 7);
      const reference = dft(original, 1);
      const scaled = { re: Float64Array.from(reference.re), im: Float64Array.from(reference.im) };
      for (let i = 0; i < n; i++) {
        scaled.re[i]! /= n;
        scaled.im[i]! /= n;
      }

      expectClose(ifft(copyOf(original)), scaled, 9);
    }
  });
});

describe('transform identities', () => {
  it('round-trips through the inverse', () => {
    for (const n of [2, 8, 64, 512]) {
      const original = randomComplex(n, n * 3);
      const roundTripped = ifft(fft(copyOf(original)));
      expectClose(roundTripped, original, 10);
    }
  });

  it('is linear', () => {
    const n = 32;
    const a = randomComplex(n, 11);
    const b = randomComplex(n, 29);

    const combined = createComplexArray(n);
    for (let i = 0; i < n; i++) {
      combined.re[i] = 2 * a.re[i]! - 3 * b.re[i]!;
      combined.im[i] = 2 * a.im[i]! - 3 * b.im[i]!;
    }

    const transformedA = fft(copyOf(a));
    const transformedB = fft(copyOf(b));
    const transformedCombined = fft(combined);

    for (let i = 0; i < n; i++) {
      expect(transformedCombined.re[i]!).toBeCloseTo(
        2 * transformedA.re[i]! - 3 * transformedB.re[i]!,
        9,
      );
      expect(transformedCombined.im[i]!).toBeCloseTo(
        2 * transformedA.im[i]! - 3 * transformedB.im[i]!,
        9,
      );
    }
  });

  it("satisfies Parseval's theorem", () => {
    // Energy is conserved: sum |x_n|^2 = (1/N) sum |X_k|^2. This catches a
    // missing or doubled normalisation that a shape comparison would miss.
    for (const n of [8, 64, 256]) {
      const original = randomComplex(n, n + 1);

      let energyBefore = 0;
      for (let i = 0; i < n; i++) {
        energyBefore += original.re[i]! ** 2 + original.im[i]! ** 2;
      }

      const transformed = fft(copyOf(original));
      let energyAfter = 0;
      for (let i = 0; i < n; i++) {
        energyAfter += transformed.re[i]! ** 2 + transformed.im[i]! ** 2;
      }

      expect(energyAfter / n).toBeCloseTo(energyBefore, 9);
    }
  });

  it('transforms in place and returns the same arrays', () => {
    const data = randomComplex(16);
    const re = data.re;
    expect(fft(data).re).toBe(re);
  });
});

describe('two-dimensional transform', () => {
  it('matches the direct two-dimensional sum', () => {
    const size = 8;
    const original = randomComplex(size * size, 97);
    const expected = dft2d(original, size, -1);
    expectClose(fft2d(copyOf(original), size), expected, 9);
  });

  it('turns a delta at the origin into a constant', () => {
    const size = 16;
    const data = createComplexArray(size * size);
    data.re[0] = 1;
    fft2d(data, size);

    for (let i = 0; i < data.re.length; i++) {
      expect(data.re[i]!).toBeCloseTo(1, 12);
      expect(data.im[i]!).toBeCloseTo(0, 12);
    }
  });

  it('is separable: a product of 1-D signals gives a product of spectra', () => {
    // f(x, y) = g(x) h(y)  =>  F(u, v) = G(u) H(v). This is the property that
    // makes a row pass followed by a column pass correct.
    const size = 16;
    const g = randomComplex(size, 5);
    const h = randomComplex(size, 13);

    const grid = createComplexArray(size * size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const index = y * size + x;
        grid.re[index] = g.re[x]! * h.re[y]! - g.im[x]! * h.im[y]!;
        grid.im[index] = g.re[x]! * h.im[y]! + g.im[x]! * h.re[y]!;
      }
    }

    fft2d(grid, size);
    const spectrumG = fft(copyOf(g));
    const spectrumH = fft(copyOf(h));

    for (let v = 0; v < size; v++) {
      for (let u = 0; u < size; u++) {
        const index = v * size + u;
        const re = spectrumG.re[u]! * spectrumH.re[v]! - spectrumG.im[u]! * spectrumH.im[v]!;
        const im = spectrumG.re[u]! * spectrumH.im[v]! + spectrumG.im[u]! * spectrumH.re[v]!;
        expect(grid.re[index]!).toBeCloseTo(re, 8);
        expect(grid.im[index]!).toBeCloseTo(im, 8);
      }
    }
  });

  it('round-trips in two dimensions', () => {
    const size = 32;
    const original = randomComplex(size * size, 41);
    expectClose(ifft2d(fft2d(copyOf(original), size), size), original, 10);
  });

  it('rejects a grid that is not a square power of two', () => {
    expect(() => fft2d(createComplexArray(12), 12)).toThrow(RangeError);
    expect(() => fft2d(createComplexArray(10), 4)).toThrow(RangeError);
  });
});

describe('frequency shift', () => {
  it('moves the zero frequency to the centre', () => {
    const size = 8;
    const data = createComplexArray(size * size);
    data.re[0] = 1; // DC in the corner
    fftShift2d(data, size);

    const centre = (size / 2) * size + size / 2;
    expect(data.re[centre]!).toBe(1);
    expect(data.re[0]!).toBe(0);
  });

  it('is its own inverse for an even size', () => {
    const size = 16;
    const original = randomComplex(size * size, 73);
    const shifted = fftShift2d(copyOf(original), size);
    expectClose(fftShift2d(shifted, size), original, 12);
  });

  it('preserves every value, only relocating them', () => {
    const size = 8;
    const original = randomComplex(size * size, 19);
    const shifted = fftShift2d(copyOf(original), size);

    const before = Array.from(original.re).sort((a, b) => a - b);
    const after = Array.from(shifted.re).sort((a, b) => a - b);
    expect(after).toEqual(before);
  });
});

describe('squared modulus', () => {
  it('computes the irradiance of a complex field', () => {
    const data = { re: Float64Array.from([3, 0, -1]), im: Float64Array.from([4, 2, 0]) };
    expect(Array.from(magnitudeSquared(data))).toEqual([25, 4, 1]);
  });

  it('reuses a supplied buffer', () => {
    const data = randomComplex(8);
    const buffer = new Float64Array(8);
    expect(magnitudeSquared(data, buffer)).toBe(buffer);
  });

  it('rejects a buffer of the wrong length', () => {
    expect(() => magnitudeSquared(randomComplex(8), new Float64Array(4))).toThrow(RangeError);
  });
});
