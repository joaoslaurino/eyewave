/**
 * Plain-language descriptions of an eye, for readers with no optics.
 *
 * Kept apart from the components so the wording can be tested, and later
 * translated, without touching any layout.
 */

import { osaIndex } from '../core/zernike';
import { zernikeToRefraction } from '../core/refraction';
import { higherOrderRms, rmsFromCoefficients, type CoefficientSet } from '../core/wavefront';
import { scaleCoefficients } from '../core/pupilScaling';
import { mm, um } from '../core/units';
import { CLINIC_PUPIL_DIAMETER } from './state/eye';

/** Below this spherical equivalent, in dioptres, the eye counts as in focus. */
const IN_FOCUS = 0.125;

export interface EyeSummary {
  /** Spherical equivalent at the centre of the pupil, D. Negative is myopic. */
  readonly sphericalEquivalent: number;
  /** Cylinder at the centre of the pupil, D, minus-cylinder form. */
  readonly cylinder: number;
  readonly axis: number;
  readonly totalRms: number;
  readonly higherOrderRms: number;
}

export function summarise(set: CoefficientSet): EyeSummary {
  // The centre sets the focus an eye reads with; a wide pupil's rim adds haze.
  const centre = scaleCoefficients(set, mm(CLINIC_PUPIL_DIAMETER / 2));
  const rx = zernikeToRefraction(
    {
      obliqueAstigmatism: um(centre.coefficients[osaIndex(2, -2)] ?? 0),
      defocus: um(centre.coefficients[osaIndex(2, 0)] ?? 0),
      verticalAstigmatism: um(centre.coefficients[osaIndex(2, 2)] ?? 0),
    },
    centre.pupilRadius,
  );
  return {
    sphericalEquivalent: rx.sphere + rx.cylinder / 2,
    cylinder: rx.cylinder,
    axis: rx.axis,
    totalRms: rmsFromCoefficients(set),
    higherOrderRms: higherOrderRms(set),
  };
}

const dioptres = (v: number) => `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(2)} D`;

/** One sentence on focus. */
export function describeFocus(summary: EyeSummary): string {
  const se = summary.sphericalEquivalent;
  const focus =
    Math.abs(se) < IN_FOCUS
      ? 'This eye is in focus'
      : se < 0
        ? `This eye focuses in front of the retina, like ${dioptres(se)} of myopia`
        : `This eye focuses behind the retina, like ${dioptres(se)} of hyperopia`;

  const astigmatism =
    summary.cylinder <= -IN_FOCUS
      ? `, with ${Math.abs(summary.cylinder).toFixed(2)} D of astigmatism at ${summary.axis.toFixed(0)}°`
      : '';
  return `${focus}${astigmatism}.`;
}

/**
 * Strehl ratio at or above which an eye counts as diffraction-limited: the
 * Maréchal criterion, equivalent to an RMS error of about λ/14.
 */
export const DIFFRACTION_LIMITED = 0.8;

/**
 * One sentence on sharpness, from the Strehl ratio. `measurable` is false when
 * the wave calculation behind the ratio is aliased and the number cannot be
 * trusted.
 */
export function describeSharpness(strehl: number, measurable: boolean): string {
  if (!measurable) {
    return 'Some of the light lands too far away for the sharpness figure to be measured.';
  }
  const percent = Math.round(100 * strehl);
  if (strehl >= DIFFRACTION_LIMITED) {
    return `This eye is as sharp as its pupil allows: it keeps ${percent}% of a perfect eye's peak brightness.`;
  }
  return `The sharpest point of this eye's image is ${percent}% as bright as a perfect eye's.`;
}

/** One sentence on what glasses could not fix. */
export function describeHigherOrder(summary: EyeSummary): string {
  const hoa = summary.higherOrderRms;
  if (hoa < 0.05) return 'Glasses could correct almost all of its error.';
  return `${hoa.toFixed(2)} µm of its wavefront error is beyond what glasses can correct.`;
}
