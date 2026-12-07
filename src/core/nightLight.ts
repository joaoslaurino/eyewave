/** A lamp at night. See docs/simulation.md. */

import type { Arcminutes } from './units';

/** Diameter of the simulated lamp, in metres: about a car headlight. */
export const LAMP_DIAMETER = 0.15;

/** Angle a lamp subtends from `distance` metres, in arcminutes. */
export function lampAngle(distance: number): number {
  return (2 * Math.atan(LAMP_DIAMETER / 2 / distance) * 180 * 60) / Math.PI;
}

/** A white disc `diameter` arcminutes across, centred on the grid, with soft one-sample edges. */
export function drawLamp(size: number, sampleAngle: Arcminutes, diameter: number): Float64Array {
  const radius = diameter / sampleAngle / 2;
  // Centred on pixel (size/2, size/2), like a kernel, so a small lamp stays round.
  return Float64Array.from({ length: size * size }, (_, i) => {
    const r = Math.hypot((i % size) - size / 2, Math.floor(i / size) - size / 2);
    return Math.min(1, Math.max(0, radius + 0.5 - r));
  });
}
