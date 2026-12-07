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

const SPIKES = 60;

/**
 * Thin spikes radiating from a point, summing to 1.
 *
 * A drawing, not a prediction. Starbursts come from fine structure in the lens,
 * cornea and tear film that no aberrometer measures. The pattern is fixed:
 * irregular angles and lengths, fading outwards.
 */
export function starburst(size: number, sampleAngle: Arcminutes): Float64Array {
  const kernel = new Float64Array(size * size);
  let state = 5;
  const random = () => (state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff;
  let total = 0;

  for (let k = 0; k < SPIKES; k++) {
    const angle = ((k + 0.8 * random()) * 2 * Math.PI) / SPIKES;
    const length = (20 + 35 * random()) / sampleAngle;
    const strength = 0.4 + random();
    for (let r = 1; r < length; r += 0.5) {
      const x = size / 2 + r * Math.cos(angle);
      const y = size / 2 + r * Math.sin(angle);
      const light = (strength * (1 - r / length)) / (r * sampleAngle + 2);
      // Shared between the four nearest samples.
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
        const c = Math.floor(x) + dx;
        const q = Math.floor(y) + dy;
        kernel[q * size + c]! += light * (1 - Math.abs(x - c)) * (1 - Math.abs(y - q));
      }
      total += light;
    }
  }
  return kernel.map((v) => v / total);
}
