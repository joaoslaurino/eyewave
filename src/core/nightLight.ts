/**
 * A lamp at night, and the starburst around it. See docs/simulation.md.
 */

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

/**
 * Spikes radiating from a point, summing to 1. Fewer spikes are thicker.
 *
 * A drawing, not a prediction. Starbursts come from fine structure in the lens,
 * cornea and tear film that no aberrometer measures. The pattern is fixed:
 * irregular angles and lengths, fading and narrowing outwards.
 */
export function starburst(size: number, sampleAngle: Arcminutes, spikes: number): Float64Array {
  const kernel = new Float64Array(size * size);
  let state = 5;
  const random = () => (state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff;
  let total = 0;

  for (let k = 0; k < spikes; k++) {
    const angle = ((k + 0.5 * random()) * 2 * Math.PI) / spikes;
    const length = (30 + 25 * random()) / sampleAngle;
    const strength = 0.6 + 0.8 * random();
    const halfWidth = 40 / spikes / sampleAngle;
    for (let r = 1; r < length; r += 0.5) {
      const light = (strength * (1 - r / length)) / (r * sampleAngle + 2);
      const reach = halfWidth * (1 - r / length);
      for (let side = -reach; side <= reach; side += 0.5) {
        const c = Math.round(size / 2 + r * Math.cos(angle) - side * Math.sin(angle));
        const q = Math.round(size / 2 + r * Math.sin(angle) + side * Math.cos(angle));
        kernel[q * size + c]! += light;
        total += light;
      }
    }
  }
  return kernel.map((v) => v / total);
}
