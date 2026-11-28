/**
 * Bessel function of the first kind, order 1, from Bessel's integral.
 *
 *   J1(x) = (1 / 2 pi) * integral over [0, 2 pi) of cos(t - x sin t) dt
 *
 * The integrand is periodic and smooth, so the plain trapezoidal rule converges
 * spectrally: a few dozen nodes give machine precision for the arguments the
 * Airy test needs. Nothing here is shared with the code under test.
 */

import { periodicRule } from './quadrature';

const rule = periodicRule(96);

export function besselJ1(x: number): number {
  let sum = 0;
  for (let i = 0; i < rule.nodes.length; i++) {
    const t = rule.nodes[i]!;
    sum += rule.weights[i]! * Math.cos(t - x * Math.sin(t));
  }
  return sum / (2 * Math.PI);
}

/** Normalised Airy pattern [2 J1(v) / v]^2, equal to 1 at v = 0. */
export function airy(v: number): number {
  if (Math.abs(v) < 1e-12) return 1;
  const amplitude = (2 * besselJ1(v)) / v;
  return amplitude * amplitude;
}
