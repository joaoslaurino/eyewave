/**
 * Plain-language descriptions of an eye, for readers with no optics.
 *
 * Kept apart from the components so the wording can be tested, and later
 * translated, without touching any layout.
 */

import { osaIndex } from '../core/zernike';
import { zernikeToRefraction } from '../core/refraction';
import { higherOrderRms, rmsFromCoefficients, type CoefficientSet } from '../core/wavefront';
import { mm, um } from '../core/units';

/** Below this spherical equivalent, in dioptres, the eye counts as in focus. */
const IN_FOCUS = 0.125;

export interface EyeSummary {
  /** Spherical equivalent at the simulated pupil, D. Negative is myopic. */
  readonly sphericalEquivalent: number;
  /** Cylinder at the simulated pupil, D, minus-cylinder form. */
  readonly cylinder: number;
  readonly axis: number;
  readonly totalRms: number;
  readonly higherOrderRms: number;
}

export function summarise(set: CoefficientSet): EyeSummary {
  const rx = zernikeToRefraction(
    {
      obliqueAstigmatism: um(set.coefficients[osaIndex(2, -2)] ?? 0),
      defocus: um(set.coefficients[osaIndex(2, 0)] ?? 0),
      verticalAstigmatism: um(set.coefficients[osaIndex(2, 2)] ?? 0),
    },
    mm(set.pupilRadius),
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

/** One sentence on focus, at the pupil being simulated. */
export function describeFocus(summary: EyeSummary): string {
  const se = summary.sphericalEquivalent;
  const focus =
    Math.abs(se) < IN_FOCUS
      ? 'At this pupil the eye is in focus'
      : se < 0
        ? `At this pupil the eye focuses in front of the retina, like ${dioptres(se)} of myopia`
        : `At this pupil the eye focuses behind the retina, like ${dioptres(se)} of hyperopia`;

  const astigmatism =
    summary.cylinder <= -IN_FOCUS
      ? `, with ${Math.abs(summary.cylinder).toFixed(2)} D of astigmatism at ${summary.axis.toFixed(0)}°`
      : '';
  return `${focus}${astigmatism}.`;
}

/** One sentence on what glasses could not fix. */
export function describeHigherOrder(summary: EyeSummary): string {
  const hoa = summary.higherOrderRms;
  if (hoa < 0.05) return 'Glasses could correct almost all of its error.';
  const share = summary.totalRms > 0 ? Math.round((100 * hoa ** 2) / summary.totalRms ** 2) : 100;
  return `${hoa.toFixed(2)} µm of its wavefront error is beyond what glasses can correct — ${share}% of the total.`;
}
