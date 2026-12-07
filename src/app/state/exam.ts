/** Turns the two ways aberrometry reports print coefficients into signed OSA terms. */

import { osaIndex } from '../../core/zernike';

/**
 * A term printed as "size @ angle", in µm and degrees, as signed coefficients.
 *
 * In CSO reports the angle is where the term dips lowest at the pupil's rim,
 * checked against the maps printed beside the numbers. Other makers may mean
 * something else by it.
 */
export function fromSizeAndAngle(n: number, m: number, size: number, angle: number): Record<number, number> {
  if (m === 0) return { [osaIndex(n, 0)]: size };
  const turn = (m * angle * Math.PI) / 180;
  return { [osaIndex(n, m)]: -size * Math.cos(turn), [osaIndex(n, -m)]: -size * Math.sin(turn) };
}

/**
 * Spherical aberration the crystalline lens typically adds over 6 mm, µm: the
 * whole eye's average, 0.13, less the cornea's, 0.27. See docs/validation.md.
 */
export const LENS_SPHERICAL_ABERRATION = -0.14;

/** Estimates the whole eye from a report of the cornea alone, by adding a typical lens. */
export function withTypicalLens(
  cornea: Readonly<Record<number, number>>,
  measuredDiameter: number,
): Record<number, number> {
  const spherical = osaIndex(4, 0);
  const lens = LENS_SPHERICAL_ABERRATION * (measuredDiameter / 6) ** 4;
  return { ...cornea, [spherical]: (cornea[spherical] ?? 0) + lens };
}
