/**
 * The diffraction point spread function, by Fourier transform of the pupil.
 *
 * The angular sampling is fixed and the pupil is fitted to it: the number of
 * samples across the pupil follows from the diameter and the wavelength. That
 * keeps the arcminutes per pixel constant as the pupil changes, which polychromatic
 * sums and scene convolution depend on. See docs/psf.md.
 */

import {
  createComplexArray,
  fft2d,
  fftShift2d,
  isPowerOfTwo,
  magnitudeSquared,
  type ComplexArray,
} from './fft';
import {
  createPupilGrid,
  createZernikeBasis,
  evaluateWavefront,
  type CoefficientSet,
  type PupilGrid,
  type ZernikeBasis,
} from './wavefront';
import {
  arcmin,
  arcminToRad,
  mmToUm,
  type Arcminutes,
  type Micrometers,
  type Millimeters,
} from './units';

/* -------------------------------------------------------------------------- */
/* Sampling                                                                   */
/* -------------------------------------------------------------------------- */

/** How the pupil and the image plane are laid out on the transform grid. */
export interface PsfSampling {
  /** Side of the transform grid, N. A power of two. */
  readonly size: number;
  /** Visual angle per PSF sample, delta theta. */
  readonly sampleAngle: Arcminutes;
  readonly wavelength: Micrometers;
  readonly pupilDiameter: Millimeters;
  /** Samples across the pupil, M = N * delta theta * D / lambda. Fractional. */
  readonly pupilSamples: number;
  /** Q = N / M. Below 2 the intensity itself is aliased. */
  readonly paddingFactor: number;
  /** Width of the whole PSF image, N * delta theta. */
  readonly field: Arcminutes;
}

/**
 * Lays out a PSF computation for a fixed angular sampling.
 *
 * Throws if the pupil would not fit on the grid at all, or would be too small
 * to sample. A padding factor below 2 is allowed but reported, so an interface
 * can warn instead of failing as a slider moves.
 */
export function createPsfSampling(
  size: number,
  sampleAngle: Arcminutes,
  wavelength: Micrometers,
  pupilDiameter: Millimeters,
): PsfSampling {
  if (!isPowerOfTwo(size) || size < 8) {
    throw new RangeError(`PSF grid size must be a power of two of at least 8, got ${size}.`);
  }
  if (!(sampleAngle > 0) || !(wavelength > 0) || !(pupilDiameter > 0)) {
    throw new RangeError('Sample angle, wavelength and pupil diameter must be positive.');
  }

  // Delta theta = lambda / (N * delta x) with delta x = D / M, solved for M.
  const pupilSamples = (size * arcminToRad(sampleAngle) * mmToUm(pupilDiameter)) / wavelength;

  if (pupilSamples > size) {
    throw new RangeError(
      `A ${pupilDiameter} mm pupil needs ${pupilSamples.toFixed(1)} samples, more than the ${size}-sample grid.`,
    );
  }
  if (pupilSamples < 4) {
    throw new RangeError(
      `A ${pupilDiameter} mm pupil spans only ${pupilSamples.toFixed(2)} samples; use a finer sample angle.`,
    );
  }

  return {
    size,
    sampleAngle,
    wavelength,
    pupilDiameter,
    pupilSamples,
    paddingFactor: size / pupilSamples,
    field: arcmin(size * sampleAngle),
  };
}

/**
 * Visual angle of a PSF pixel relative to the centre, in arcminutes.
 *
 * Same orientation as the pupil grid: x to the right, y upwards, row 0 at the top.
 */
export function psfAngleAt(
  sampling: PsfSampling,
  column: number,
  row: number,
): { x: Arcminutes; y: Arcminutes } {
  const half = sampling.size / 2;
  return {
    x: arcmin((column - half) * sampling.sampleAngle),
    y: arcmin((half - row) * sampling.sampleAngle),
  };
}

/* -------------------------------------------------------------------------- */
/* Engine                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Everything that depends on the sampling but not on the coefficients.
 *
 * Rebuild it when the pupil diameter, wavelength or grid changes; reuse it for
 * every frame in between. Its buffers are overwritten by {@link computePsf}.
 */
export interface PsfEngine {
  readonly sampling: PsfSampling;
  readonly grid: PupilGrid;
  readonly basis: ZernikeBasis;
  readonly wavefront: Float64Array;
  readonly field: ComplexArray;
  /** Packed index of the sample directly below each one, or -1 at the edge. */
  readonly below: Int32Array;
}

export function createPsfEngine(sampling: PsfSampling, maxRadialOrder: number): PsfEngine {
  const grid = createPupilGrid(sampling.size, sampling.pupilSamples);
  const { size, pixelIndex } = grid;

  const packedAt = new Int32Array(size * size).fill(-1);
  for (let k = 0; k < pixelIndex.length; k++) packedAt[pixelIndex[k]!] = k;

  const below = new Int32Array(pixelIndex.length).fill(-1);
  for (let k = 0; k < pixelIndex.length; k++) {
    const index = pixelIndex[k]! + size;
    if (index < size * size) below[k] = packedAt[index]!;
  }

  return {
    sampling,
    grid,
    basis: createZernikeBasis(grid, maxRadialOrder),
    wavefront: new Float64Array(grid.insideCount),
    field: createComplexArray(size * size),
    below,
  };
}

export interface PsfResult {
  /**
   * Irradiance, row-major, centred. Scaled so that an aberration-free eye with
   * the same pupil peaks at exactly 1, which makes the maximum the Strehl ratio.
   */
  readonly intensity: Float64Array;
  readonly strehl: number;
  /** Largest wavefront step between neighbouring pupil samples, in waves. */
  readonly maxPhaseStep: number;
  /** True when that step exceeds half a wave: light has wrapped around the grid. */
  readonly aliased: boolean;
}

const RADIUS_TOLERANCE = 1e-9;

/** Computes the PSF of `set` on the engine's sampling. */
export function computePsf(
  engine: PsfEngine,
  set: CoefficientSet,
  out?: Float64Array,
): PsfResult {
  const { sampling, grid, basis, wavefront, field } = engine;
  const expectedRadius = sampling.pupilDiameter / 2;
  if (Math.abs(set.pupilRadius - expectedRadius) > RADIUS_TOLERANCE * expectedRadius) {
    throw new RangeError(
      `Coefficients are for a ${set.pupilRadius} mm radius but the engine samples ${expectedRadius} mm; rescale them first.`,
    );
  }

  evaluateWavefront(basis, set, wavefront);

  // Pupil function P = exp(-2 pi i W / lambda) inside the pupil, zero outside.
  // The minus sign makes the PSF move towards -grad W, the direction of the
  // geometric ray. Flipping it would rotate every PSF by 180 degrees.
  const { re, im } = field;
  re.fill(0);
  im.fill(0);
  const waveNumber = (2 * Math.PI) / sampling.wavelength;
  for (let k = 0; k < grid.insideCount; k++) {
    const phase = -waveNumber * wavefront[k]!;
    const index = grid.pixelIndex[k]!;
    re[index] = Math.cos(phase);
    im[index] = Math.sin(phase);
  }

  fft2d(field, sampling.size);
  fftShift2d(field, sampling.size);
  const intensity = magnitudeSquared(field, out);

  // With no aberration every sample adds in phase at the centre, so the peak of
  // the unnormalised transform is (number of pupil samples)^2.
  const reference = grid.insideCount * grid.insideCount;
  let peak = 0;
  for (let i = 0; i < intensity.length; i++) {
    const value = intensity[i]! / reference;
    intensity[i] = value;
    if (value > peak) peak = value;
  }

  const maxPhaseStep = largestStep(engine) / sampling.wavelength;

  return { intensity, strehl: peak, maxPhaseStep, aliased: maxPhaseStep > 0.5 };
}

/**
 * Largest |W| difference between horizontally or vertically adjacent samples.
 *
 * A step above half a wave cannot be told apart from a smaller step in the
 * opposite direction, so the transform sends that light to the wrong place.
 */
function largestStep(engine: PsfEngine): number {
  const { grid, wavefront, below } = engine;
  const { size, inside, pixelIndex } = grid;

  let largest = 0;
  for (let k = 0; k < pixelIndex.length; k++) {
    const index = pixelIndex[k]!;
    const w = wavefront[k]!;

    // Packed order is row-major over interior pixels, so a right-hand neighbour
    // that is inside the pupil is always the next packed sample.
    if ((index % size) + 1 < size && inside[index + 1]) {
      largest = Math.max(largest, Math.abs(wavefront[k + 1]! - w));
    }
    const down = below[k]!;
    if (down >= 0) {
      largest = Math.max(largest, Math.abs(wavefront[down]! - w));
    }
  }
  return largest;
}
