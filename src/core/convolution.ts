/**
 * Retinal image of a scene: the scene convolved with the point spread function.
 *
 * By the convolution theorem the product of two spectra is the spectrum of the
 * convolution, so three transforms replace a sum over every pair of pixels.
 * The transform is circular: light pushed past one edge re-enters at the
 * opposite one, so the scene must leave room for the blur. See docs/simulation.md.
 */

import { createComplexArray, fft2d, fftShift2d, ifft2d, type ComplexArray } from './fft';

/**
 * The PSF as the patient perceives it, normalised to unit sum.
 *
 * `computePsf` returns the far field of light leaving the eye, in the
 * examiner's axes. Two changes turn it into what the patient sees:
 *
 * - by reciprocity, the directions the fovea collects light from are the
 *   directions its own light leaves along, reflected through the centre: if it
 *   sends light downwards it is looking downwards, so a point ahead appears
 *   above. That is a 180 degree rotation;
 * - the patient faces the examiner, so left and right swap: a mirror in x.
 *
 * Together they are a mirror in y alone. Unit sum makes the convolution
 * redistribute light without adding or removing any.
 */
export function perceivedPsf(exit: Float64Array, size: number, out?: Float64Array): Float64Array {
  if (exit.length !== size * size) {
    throw new RangeError(`Expected ${size * size} samples, got ${exit.length}.`);
  }
  const result = out ?? new Float64Array(size * size);
  if (result.length !== size * size || result === exit) {
    throw new RangeError('Output must be a separate buffer of the same size.');
  }

  let total = 0;
  for (let i = 0; i < exit.length; i++) total += exit[i]!;
  if (!(total > 0)) throw new RangeError('The PSF carries no energy.');

  // Reflect y about the centre row size/2: row r takes row (size - r) mod size.
  for (let row = 0; row < size; row++) {
    const from = ((size - row) % size) * size;
    for (let column = 0; column < size; column++) {
      result[row * size + column] = exit[from + column]! / total;
    }
  }
  return result;
}

/** Spectrum of a real image. Compute once per scene and reuse it every frame. */
export function spectrumOf(image: Float64Array, size: number): ComplexArray {
  if (image.length !== size * size) {
    throw new RangeError(`Expected ${size * size} samples, got ${image.length}.`);
  }
  const spectrum = createComplexArray(size * size);
  spectrum.re.set(image);
  return fft2d(spectrum, size);
}

/**
 * Optical transfer function of a centred kernel: its spectrum with the origin
 * at index 0.
 *
 * The kernel's origin is pixel (size/2, size/2), as a PSF comes out of
 * `computePsf`. It is shifted to index 0 before transforming, which is what
 * keeps the scene where it was instead of moving it by half the grid. For a
 * unit-sum kernel the value at zero frequency is 1, and the modulus is the MTF.
 */
export function otfOf(kernel: Float64Array, size: number, out?: ComplexArray): ComplexArray {
  const n = size * size;
  if (kernel.length !== n) throw new RangeError(`Expected ${n} samples, got ${kernel.length}.`);
  const otf = out ?? createComplexArray(n);
  otf.re.set(kernel);
  otf.im.fill(0);
  fftShift2d(otf, size); // origin to index 0; self-inverse for an even size
  return fft2d(otf, size);
}

/** target *= other, pointwise, in place. */
function multiplyInto(target: ComplexArray, other: ComplexArray): void {
  const { re, im } = target;
  const or = other.re;
  const oi = other.im;
  for (let i = 0; i < re.length; i++) {
    const a = re[i]!;
    const b = im[i]!;
    re[i] = a * or[i]! - b * oi[i]!;
    im[i] = a * oi[i]! + b * or[i]!;
  }
}

/** Inverse transform of `work`, written to a real image. Both inputs real, so the result is. */
function toImage(work: ComplexArray, size: number, out?: Float64Array): Float64Array {
  ifft2d(work, size);
  const result = out ?? new Float64Array(size * size);
  result.set(work.re);
  return result;
}

/**
 * Convolves the scene whose spectrum is given with a centred kernel.
 * `scratch` is overwritten; pass one to avoid allocating every frame.
 */
export function convolveSpectrum(
  sceneSpectrum: ComplexArray,
  kernel: Float64Array,
  size: number,
  out?: Float64Array,
  scratch?: ComplexArray,
): Float64Array {
  if (sceneSpectrum.re.length !== size * size) throw new RangeError(`Expected ${size * size} samples.`);
  const work = otfOf(kernel, size, scratch);
  multiplyInto(work, sceneSpectrum);
  return toImage(work, size, out);
}

/** Filters a scene by a transfer function given directly in the frequency domain. */
export function applyTransfer(
  sceneSpectrum: ComplexArray,
  transfer: ComplexArray,
  size: number,
  out?: Float64Array,
  scratch?: ComplexArray,
): Float64Array {
  const n = size * size;
  if (sceneSpectrum.re.length !== n || transfer.re.length !== n) {
    throw new RangeError(`Expected ${n} samples.`);
  }
  const work = scratch ?? createComplexArray(n);
  work.re.set(transfer.re);
  work.im.set(transfer.im);
  multiplyInto(work, sceneSpectrum);
  return toImage(work, size, out);
}

/**
 * Regularisation of the perceived transfer function.
 *
 * Small values restore the perfect eye's contrast almost to the cut-off, but
 * the abrupt edge rings: at 4 mm, ε = 0.01 overshoots white by 14 % and
 * undershoots black by 12 %. At 0.3 the overshoot is gone (below 2 %, never
 * above white) while a 20/20 stroke still reaches 97 % of white at 4 and 6 mm.
 * The perceived transfer then exceeds the optical MTF wherever that MTF is
 * above ε, and rolls off smoothly below it. See docs/simulation.md.
 */
export const PERCEPTION_EPSILON = 0.3;

/**
 * The blur an eye adds beyond the diffraction of a perfect eye with the same pupil.
 *
 * Vision is matched to diffraction: foveal cones are spaced about as finely as
 * the Airy disc, and the visual system adapts to its own optics, so the blur of
 * a perfect eye is not perceived as blur. This model removes it with a Wiener
 * filter and keeps what the aberrations add:
 *
 *   H = (1 + ε) · OTF_eye · conj(OTF_perfect) / (|OTF_perfect|² + ε)
 *
 * For a perfect eye H stays near 1 wherever the eye still has contrast to
 * restore, so the scene comes through sharp. Since aberrations can never raise the MTF above the
 * diffraction limit, |H| ≤ 1 and nothing is amplified. The factor 1 + ε keeps
 * H(0) = 1, so light is conserved. A model of perception, not of optics.
 */
export function perceivedTransfer(
  otfEye: ComplexArray,
  otfPerfect: ComplexArray,
  epsilon: number = PERCEPTION_EPSILON,
  out?: ComplexArray,
): ComplexArray {
  const n = otfEye.re.length;
  if (otfPerfect.re.length !== n) throw new RangeError('Transfer functions differ in size.');
  if (!(epsilon > 0)) throw new RangeError(`Epsilon must be positive, got ${epsilon}.`);

  const result = out ?? createComplexArray(n);
  for (let i = 0; i < n; i++) {
    const er = otfEye.re[i]!;
    const ei = otfEye.im[i]!;
    const pr = otfPerfect.re[i]!;
    const pi = otfPerfect.im[i]!;
    const scale = (1 + epsilon) / (pr * pr + pi * pi + epsilon);
    // OTF_eye times the conjugate of OTF_perfect.
    result.re[i] = (er * pr + ei * pi) * scale;
    result.im[i] = (ei * pr - er * pi) * scale;
  }
  return result;
}

/** One-off convolution of a scene with a centred kernel. */
export function convolve(scene: Float64Array, kernel: Float64Array, size: number): Float64Array {
  return convolveSpectrum(spectrumOf(scene, size), kernel, size);
}
