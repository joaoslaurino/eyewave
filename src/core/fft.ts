/**
 * Radix-2 Cooley-Tukey fast Fourier transform, in place.
 *
 * Complex data is held as two separate Float64Arrays rather than interleaved,
 * which fits the rest of the pipeline: the pupil function is built from a real
 * amplitude and a phase in one pass, and the intensity read back out is a plain
 * Float64Array ready for rendering. See docs/fft.md.
 */

/** Complex vector as separate real and imaginary parts of equal length. */
export interface ComplexArray {
  readonly re: Float64Array;
  readonly im: Float64Array;
}

/** Direction of the transform; also the sign in the twiddle exponent. */
export const FORWARD = -1;
export const INVERSE = 1;

export function createComplexArray(length: number): ComplexArray {
  return { re: new Float64Array(length), im: new Float64Array(length) };
}

export function isPowerOfTwo(n: number): boolean {
  return Number.isInteger(n) && n > 0 && (n & (n - 1)) === 0;
}

function assertTransformable(data: ComplexArray): number {
  const n = data.re.length;
  if (data.im.length !== n) {
    throw new RangeError(`Real and imaginary parts differ in length: ${n} vs ${data.im.length}.`);
  }
  if (!isPowerOfTwo(n)) {
    throw new RangeError(`This radix-2 transform needs a power-of-two length, got ${n}.`);
  }
  return n;
}

/* -------------------------------------------------------------------------- */
/* Twiddle factors                                                            */
/* -------------------------------------------------------------------------- */

interface TwiddleTable {
  readonly cos: Float64Array;
  readonly sin: Float64Array;
}

const twiddleCache = new Map<number, TwiddleTable>();

/**
 * Table of cos and sin at 2*pi*k/n for k < n/2.
 *
 * Built with the trigonometric functions directly rather than by repeated
 * complex multiplication. Incremental rotation is faster but accumulates
 * rounding error across a whole stage; the table is computed once per size and
 * reused, and a 2-D transform calls the 1-D routine 2n times, so the cost is
 * amortised immediately.
 */
function twiddles(n: number): TwiddleTable {
  const cached = twiddleCache.get(n);
  if (cached) return cached;

  const half = n >> 1;
  const cos = new Float64Array(Math.max(half, 1));
  const sin = new Float64Array(Math.max(half, 1));
  for (let k = 0; k < half; k++) {
    const angle = (2 * Math.PI * k) / n;
    cos[k] = Math.cos(angle);
    sin[k] = Math.sin(angle);
  }

  const table = { cos, sin };
  twiddleCache.set(n, table);
  return table;
}

/* -------------------------------------------------------------------------- */
/* Bit reversal                                                               */
/* -------------------------------------------------------------------------- */

/**
 * Reorders the data so the stages below can run as sequential loops.
 *
 * The recursive form of the algorithm splits even from odd indices at every
 * level. Permuting each index to its bit-reversed position up front produces
 * exactly the order that recursion would have visited, which is what lets the
 * iterative version work in a single buffer with no allocation.
 */
function bitReverse(re: Float64Array, im: Float64Array, n: number): void {
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;

    if (i < j) {
      const tr = re[i]!;
      re[i] = re[j]!;
      re[j] = tr;
      const ti = im[i]!;
      im[i] = im[j]!;
      im[j] = ti;
    }
  }
}

/* -------------------------------------------------------------------------- */
/* One-dimensional transform                                                  */
/* -------------------------------------------------------------------------- */

function transform(
  re: Float64Array,
  im: Float64Array,
  n: number,
  direction: number,
): void {
  if (n < 2) return;

  bitReverse(re, im, n);
  const { cos, sin } = twiddles(n);

  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const step = n / len;

    for (let block = 0; block < n; block += len) {
      for (let j = 0; j < half; j++) {
        const t = j * step;
        const wr = cos[t]!;
        const wi = direction * sin[t]!;

        const a = block + j;
        const b = a + half;

        // Rotate the odd half, then form the butterfly pair.
        const xr = re[b]! * wr - im[b]! * wi;
        const xi = re[b]! * wi + im[b]! * wr;

        re[b] = re[a]! - xr;
        im[b] = im[a]! - xi;
        re[a] = re[a]! + xr;
        im[a] = im[a]! + xi;
      }
    }
  }
}

/**
 * Forward transform, in place. Unnormalised, matching the plain DFT sum.
 */
export function fft(data: ComplexArray): ComplexArray {
  const n = assertTransformable(data);
  transform(data.re, data.im, n, FORWARD);
  return data;
}

/**
 * Inverse transform, in place, scaled by 1/n so that it undoes {@link fft}.
 */
export function ifft(data: ComplexArray): ComplexArray {
  const n = assertTransformable(data);
  transform(data.re, data.im, n, INVERSE);

  const scale = 1 / n;
  for (let i = 0; i < n; i++) {
    data.re[i]! *= scale;
    data.im[i]! *= scale;
  }
  return data;
}

/* -------------------------------------------------------------------------- */
/* Two-dimensional transform                                                  */
/* -------------------------------------------------------------------------- */

function assertSquare(data: ComplexArray, size: number): void {
  if (!isPowerOfTwo(size)) {
    throw new RangeError(`Grid size must be a power of two, got ${size}.`);
  }
  if (data.re.length !== size * size || data.im.length !== size * size) {
    throw new RangeError(`Expected ${size * size} samples for a ${size} by ${size} grid.`);
  }
}

/** The 1-D transform of every column at once: {@link transform} with rows as elements. */
function transformColumns(re: Float64Array, im: Float64Array, size: number, direction: number): void {
  if (size < 2) return;

  for (let i = 1, j = 0; i < size; i++) {
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i >= j) continue;
    for (const part of [re, im]) {
      const row = part.slice(i * size, (i + 1) * size);
      part.copyWithin(i * size, j * size, (j + 1) * size);
      part.set(row, j * size);
    }
  }

  const { cos, sin } = twiddles(size);
  for (let len = 2; len <= size; len <<= 1) {
    const half = len >> 1;
    for (let block = 0; block < size; block += len) {
      for (let j = 0; j < half; j++) {
        const wr = cos[j * (size / len)]!;
        const wi = direction * sin[j * (size / len)]!;
        const end = (block + j + 1) * size;
        for (let a = end - size, b = a + half * size; a < end; a++, b++) {
          const xr = re[b]! * wr - im[b]! * wi;
          const xi = re[b]! * wi + im[b]! * wr;
          re[b] = re[a]! - xr;
          im[b] = im[a]! - xi;
          re[a] = re[a]! + xr;
          im[a] = im[a]! + xi;
        }
      }
    }
  }
}

/**
 * Transforms a square row-major grid in place.
 *
 * A 2-D transform needs no new algorithm. The kernel factors as
 * exp(-2i pi (ux + vy)/N) = exp(-2i pi ux/N) exp(-2i pi vy/N), so transforming
 * every row and then every column gives the 2-D result exactly. That
 * separability is why Fourier optics works so conveniently on rectangular grids.
 *
 * Rows are contiguous and are transformed through subarray views. All columns
 * are transformed together, each butterfly combining two whole rows, so memory
 * is still read in order.
 */
function transform2d(data: ComplexArray, size: number, direction: number): void {
  const { re, im } = data;

  for (let row = 0; row < size; row++) {
    const offset = row * size;
    transform(
      re.subarray(offset, offset + size),
      im.subarray(offset, offset + size),
      size,
      direction,
    );
  }

  transformColumns(re, im, size, direction);
}

/** Forward 2-D transform, in place. Unnormalised. */
export function fft2d(data: ComplexArray, size: number): ComplexArray {
  assertSquare(data, size);
  transform2d(data, size, FORWARD);
  return data;
}

/** Inverse 2-D transform, in place, scaled by 1/(size*size). */
export function ifft2d(data: ComplexArray, size: number): ComplexArray {
  assertSquare(data, size);
  transform2d(data, size, INVERSE);

  const scale = 1 / (size * size);
  for (let i = 0; i < data.re.length; i++) {
    data.re[i]! *= scale;
    data.im[i]! *= scale;
  }
  return data;
}

/* -------------------------------------------------------------------------- */
/* Utilities                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * Moves the zero frequency from the corner to the centre of the grid, in place.
 *
 * The transform puts DC at index 0, so a point spread function comes out split
 * across the four corners. Swapping diagonally opposite quadrants puts it in the
 * middle, which is the only form worth looking at. For an even size this is its
 * own inverse.
 */
export function fftShift2d(data: ComplexArray, size: number): ComplexArray {
  assertSquare(data, size);
  const half = size >> 1;
  const { re, im } = data;

  for (let row = 0; row < half; row++) {
    for (let column = 0; column < size; column++) {
      const from = row * size + column;
      const to = (row + half) * size + ((column + half) % size);

      const tr = re[from]!;
      re[from] = re[to]!;
      re[to] = tr;
      const ti = im[from]!;
      im[from] = im[to]!;
      im[to] = ti;
    }
  }

  return data;
}

/** Squared modulus of each sample, which for a pupil transform is irradiance. */
export function magnitudeSquared(data: ComplexArray, out?: Float64Array): Float64Array {
  const n = data.re.length;
  const result = out ?? new Float64Array(n);
  if (result.length !== n) {
    throw new RangeError(`Output buffer must have length ${n}, got ${result.length}.`);
  }

  for (let i = 0; i < n; i++) {
    result[i] = data.re[i]! * data.re[i]! + data.im[i]! * data.im[i]!;
  }
  return result;
}
