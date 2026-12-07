/**
 * The geometric point spread function: where the rays go, ignoring diffraction.
 *
 * Each point of the pupil sends a ray perpendicular to the wavefront, so its
 * direction is set by the local slope of W. Binning the rays on the angular grid
 * gives the PSF of geometrical optics — the limit of wave optics as the
 * wavelength goes to zero. A perfect eye sends every ray to the same point.
 * See docs/simulation.md.
 */

import { fromOsaIndex, modeCount, zernikeByIndex } from './zernike';
import { arcminToRad, type Arcminutes } from './units';
import type { CoefficientSet } from './wavefront';

/* -------------------------------------------------------------------------- */
/* Zernike modes as Cartesian polynomials                                     */
/* -------------------------------------------------------------------------- */

/** Exponents (p, q) of every monomial x^p y^q of total degree up to `degree`. */
function monomials(degree: number): readonly (readonly [number, number])[] {
  const list: [number, number][] = [];
  for (let total = 0; total <= degree; total++) {
    for (let q = 0; q <= total; q++) list.push([total - q, q]);
  }
  return list;
}

/** Solves A x = b in place by Gaussian elimination with partial pivoting. */
function solve(a: number[][], b: number[]): number[] {
  const n = b.length;
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(a[row]![col]!) > Math.abs(a[pivot]![col]!)) pivot = row;
    }
    [a[col], a[pivot]] = [a[pivot]!, a[col]!];
    [b[col], b[pivot]] = [b[pivot]!, b[col]!];
    for (let row = col + 1; row < n; row++) {
      const f = a[row]![col]! / a[col]![col]!;
      for (let k = col; k < n; k++) a[row]![k]! -= f * a[col]![k]!;
      b[row]! -= f * b[col]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let row = n - 1; row >= 0; row--) {
    let s = b[row]!;
    for (let k = row + 1; k < n; k++) s -= a[row]![k]! * x[k]!;
    x[row] = s / a[row]![row]!;
  }
  return x;
}

export interface CartesianBasis {
  readonly degree: number;
  readonly exponents: readonly (readonly [number, number])[];
  /** coefficients[j][k]: weight of monomial k in Zernike mode j. */
  readonly coefficients: readonly Float64Array[];
}

const basisCache = new Map<number, CartesianBasis>();

/**
 * Every Zernike mode up to order `degree` written as a polynomial in x and y.
 *
 * A Zernike polynomial of order n is exactly a polynomial of degree n in the
 * Cartesian coordinates, so a least-squares fit over enough points recovers it
 * without error. Done once; its derivatives are then exact everywhere.
 */
export function cartesianBasis(degree: number): CartesianBasis {
  const cached = basisCache.get(degree);
  if (cached) return cached;

  const exponents = monomials(degree);
  const terms = exponents.length;

  // Points on a grid over the unit disc, far more than unknowns.
  const points: [number, number][] = [];
  for (let i = -10; i <= 10; i++) {
    for (let k = -10; k <= 10; k++) {
      const x = i / 10;
      const y = k / 10;
      if (x * x + y * y <= 1) points.push([x, y]);
    }
  }
  const rows = points.map(([x, y]) => exponents.map(([p, q]) => x ** p * y ** q));

  // Normal equations A^T A, shared by every mode.
  const ata = Array.from({ length: terms }, (_, r) =>
    Array.from({ length: terms }, (_, c) => rows.reduce((s, row) => s + row[r]! * row[c]!, 0)),
  );

  const coefficients = Array.from({ length: modeCount(degree) }, (_, j) => {
    const values = points.map(([x, y]) => zernikeByIndex(j, Math.hypot(x, y), Math.atan2(y, x)));
    const atb = Array.from({ length: terms }, (_, r) =>
      rows.reduce((s, row, i) => s + row[r]! * values[i]!, 0),
    );
    return Float64Array.from(solve(ata.map((row) => row.slice()), atb));
  });

  const basis = { degree, exponents, coefficients };
  basisCache.set(degree, basis);
  return basis;
}

/** W(x, y) of a coefficient set as monomial weights, in µm over normalised coordinates. */
export function toCartesian(set: CoefficientSet): Float64Array {
  const degree = fromOsaIndex(set.coefficients.length - 1).n;
  const basis = cartesianBasis(degree);
  const weights = new Float64Array(basis.exponents.length);
  for (let j = 0; j < set.coefficients.length; j++) {
    const c = set.coefficients[j]!;
    if (c === 0) continue;
    const mode = basis.coefficients[j]!;
    for (let k = 0; k < weights.length; k++) weights[k]! += c * mode[k]!;
  }
  return weights;
}

/* -------------------------------------------------------------------------- */
/* Rays                                                                       */
/* -------------------------------------------------------------------------- */

/** Ray positions in the pupil, normalised to the unit disc: pixel centres of a square grid. */
export interface RayGrid {
  readonly x: Float64Array;
  readonly y: Float64Array;
}

export function createRayGrid(across: number): RayGrid {
  const xs: number[] = [];
  const ys: number[] = [];
  for (let row = 0; row < across; row++) {
    const y = 1 - (2 * row + 1) / across;
    for (let column = 0; column < across; column++) {
      const x = (2 * column + 1) / across - 1;
      if (x * x + y * y <= 1) {
        xs.push(x);
        ys.push(y);
      }
    }
  }
  return { x: Float64Array.from(xs), y: Float64Array.from(ys) };
}

/**
 * A fine ripple round the pupil, as the crystalline lens's fibres leave:
 * amplitude · (r / 3 mm)⁴ · cos(lines · θ), in µm. Aberrometers do not resolve it.
 * With spherical aberration it gathers the spread light into that many lines,
 * the starburst; an amplitude near 4 / lines² of the spherical error focuses them.
 */
export interface Ripple {
  readonly amplitude: number;
  readonly lines: number;
}

export interface GeometricPsf {
  /** Perceived-orientation spread, centred at (size/2, size/2); sums to `captured`. */
  readonly kernel: Float64Array;
  /** Fraction of the rays that land on the grid; the rest are dropped, not wrapped. */
  readonly captured: number;
}

/**
 * Bins the rays of `set` on a `size` by `size` angular grid.
 *
 * A ray from pupil point (x, y) leaves along -grad W, as in the wave PSF. It is
 * drawn as the patient perceives it: by the same reasoning as `perceivedPsf`,
 * that mirrors the exit direction in y, so a ray deviating by (ax, ay) lands at
 * column size/2 + ax/dθ and row size/2 + ay/dθ. Each ray is shared between its
 * four nearest samples, which keeps the result smooth as rays move.
 *
 * Rays landing beyond the grid are dropped rather than wrapped round, so they
 * can never reappear on the wrong side.
 *
 * `stilesCrawford`, per mm², dims a ray r mm from the pupil centre by
 * 10^(-stilesCrawford r²): cones respond less to light from the pupil's rim.
 */
export function geometricPsf(
  rays: RayGrid,
  set: CoefficientSet,
  sampleAngle: Arcminutes,
  size: number,
  out?: Float64Array,
  stilesCrawford = 0,
  ripple?: Ripple,
): GeometricPsf {
  const kernel = out ?? new Float64Array(size * size);
  if (kernel.length !== size * size) throw new RangeError(`Expected ${size * size} samples.`);
  kernel.fill(0);

  const weights = toCartesian(set);
  const { degree, exponents } = cartesianBasis(fromOsaIndex(set.coefficients.length - 1).n);

  // dW/dx in µm per normalised unit, divided by the radius in mm, is in mrad.
  const toSamples = 1e-3 / set.pupilRadius / arcminToRad(sampleAngle);
  const centre = size / 2;
  const fade = -stilesCrawford * Math.LN10 * set.pupilRadius ** 2;
  let total = 0;
  const wave = ripple ? ripple.amplitude * (set.pupilRadius / 3) ** 4 : 0;
  const lines = ripple?.lines ?? 0;
  // Along a row of rays y is fixed, so each slope is a polynomial in x alone:
  // collect its coefficients once per row, then evaluate by Horner's rule.
  const alongX = new Float64Array(degree + 1);
  const alongY = new Float64Array(degree + 1);
  let rowY = Number.NaN;
  let captured = 0;

  for (let i = 0; i < rays.x.length; i++) {
    const x = rays.x[i]!;
    const y = rays.y[i]!;
    if (y !== rowY) {
      rowY = y;
      alongX.fill(0);
      alongY.fill(0);
      exponents.forEach(([p, q], k) => {
        const w = weights[k]!;
        if (p > 0) alongX[p - 1]! += w * p * y ** q;
        if (q > 0) alongY[p]! += w * q * y ** (q - 1);
      });
    }
    const share = fade === 0 ? 1 : Math.exp(fade * (x * x + y * y));
    total += share;
    let gx = 0;
    let gy = 0;
    for (let d = degree; d >= 0; d--) {
      gx = gx * x + alongX[d]!;
      gy = gy * x + alongY[d]!;
    }

    if (wave !== 0) {
      const theta = Math.atan2(y, x);
      const cubed = wave * (x * x + y * y) ** 1.5;
      const outward = 4 * cubed * Math.cos(lines * theta);
      const around = -lines * cubed * Math.sin(lines * theta);
      gx += outward * Math.cos(theta) - around * Math.sin(theta);
      gy += outward * Math.sin(theta) + around * Math.cos(theta);
    }

    const column = centre - gx * toSamples;
    const row = centre - gy * toSamples;
    const c0 = Math.floor(column);
    const r0 = Math.floor(row);
    if (c0 < 0 || r0 < 0 || c0 + 1 >= size || r0 + 1 >= size) continue;

    const fc = column - c0;
    const fr = row - r0;
    const base = r0 * size + c0;
    kernel[base]! += share * (1 - fc) * (1 - fr);
    kernel[base + 1]! += share * fc * (1 - fr);
    kernel[base + size]! += share * (1 - fc) * fr;
    kernel[base + size + 1]! += share * fc * fr;
    captured += share;
  }

  for (let i = 0; i < kernel.length; i++) kernel[i]! /= total;
  return { kernel, captured: captured / total };
}
