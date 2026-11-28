/**
 * Direct discrete Fourier transform, written straight from the definition.
 *
 * This is the reference the fast transform is checked against. It is O(n^2) in
 * one dimension and O(n^4) in two, so it is only usable on small sizes — but it
 * is transcribed from the textbook sum with no restructuring, which is exactly
 * what makes it trustworthy as a comparison.
 *
 * Same principle as the Gauss-Legendre quadrature used for orthonormality: two
 * implementations derived by different routes, agreeing to machine precision,
 * is far stronger evidence than either one alone.
 */

import type { ComplexArray } from '../../src/core/fft';

/** X_k = sum_n x_n exp(direction * 2i pi k n / N). Returns new arrays. */
export function dft(data: ComplexArray, direction = -1): ComplexArray {
  const n = data.re.length;
  const re = new Float64Array(n);
  const im = new Float64Array(n);

  for (let k = 0; k < n; k++) {
    let sumRe = 0;
    let sumIm = 0;
    for (let t = 0; t < n; t++) {
      const angle = (direction * 2 * Math.PI * k * t) / n;
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      sumRe += data.re[t]! * c - data.im[t]! * s;
      sumIm += data.re[t]! * s + data.im[t]! * c;
    }
    re[k] = sumRe;
    im[k] = sumIm;
  }

  return { re, im };
}

/**
 * Two-dimensional direct transform over a square row-major grid.
 *
 * F_{v,u} = sum_y sum_x f_{y,x} exp(direction * 2i pi (u x + v y) / N)
 */
export function dft2d(data: ComplexArray, size: number, direction = -1): ComplexArray {
  const re = new Float64Array(size * size);
  const im = new Float64Array(size * size);

  for (let v = 0; v < size; v++) {
    for (let u = 0; u < size; u++) {
      let sumRe = 0;
      let sumIm = 0;

      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const index = y * size + x;
          const angle = (direction * 2 * Math.PI * (u * x + v * y)) / size;
          const c = Math.cos(angle);
          const s = Math.sin(angle);
          sumRe += data.re[index]! * c - data.im[index]! * s;
          sumIm += data.re[index]! * s + data.im[index]! * c;
        }
      }

      const out = v * size + u;
      re[out] = sumRe;
      im[out] = sumIm;
    }
  }

  return { re, im };
}
