/**
 * The modulation transfer function: how much contrast the optics keep at each
 * level of detail, in cycles per degree. See docs/psf.md.
 */

import { otfOf } from './convolution';
import type { Arcminutes, Micrometers, Millimeters } from './units';

/** Contrast at frequencies 0, step, 2 step, …, averaged over every orientation. */
export interface Mtf {
  readonly step: number;
  readonly contrast: readonly number[];
}

/**
 * The MTF of a centred PSF, up to `limit` cycles per degree.
 *
 * It stays accurate after the PSF itself has wrapped round its grid. The
 * transform of the PSF is the autocorrelation of the pupil function, which the
 * zero padding keeps intact, and at these frequencies it compares pupil points
 * too close together for their phase difference to be undersampled.
 */
export function radialMtf(intensity: Float64Array, size: number, sampleAngle: Arcminutes, limit = 60): Mtf {
  const { re, im } = otfOf(intensity, size);
  const step = 60 / (size * sampleAngle);
  const bins = Math.floor(limit / step) + 1;
  const total = new Array<number>(bins).fill(0);
  const count = new Array<number>(bins).fill(0);

  for (let row = -bins; row <= bins; row++) {
    for (let column = -bins; column <= bins; column++) {
      const bin = Math.round(Math.hypot(row, column));
      if (bin >= bins) continue;
      const i = ((row + size) % size) * size + ((column + size) % size);
      total[bin]! += Math.hypot(re[i]!, im[i]!);
      count[bin]!++;
    }
  }
  return { step, contrast: total.map((t, k) => t / count[k]! / re[0]!) };
}

/** Contrast a perfect eye keeps: the closed form for a circular pupil. */
export function perfectMtf(cyclesPerDegree: number, pupil: Millimeters, wavelength: Micrometers): number {
  const cutoff = ((pupil * 1000) / wavelength) * (Math.PI / 180);
  const s = Math.min(1, cyclesPerDegree / cutoff);
  return (2 / Math.PI) * (Math.acos(s) - s * Math.sqrt(1 - s * s));
}
