/**
 * Optotypes drawn on the angular grid of the PSF.
 *
 * Each pixel holds the fraction of its area the letter covers, computed exactly,
 * so a letter whose strokes do not fall on pixel boundaries keeps the right
 * amount of light rather than a rounded one. See docs/simulation.md.
 */

import type { Arcminutes } from './units';

/** The direction the three bars of a tumbling E point. 'right' is the letter E. */
export type Orientation = 'right' | 'up' | 'left' | 'down';

/** Axis-aligned rectangle in letter units, x to the right and y downwards. */
interface Rect {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

/**
 * The Snellen E on its 5 by 5 grid: a spine and three bars, each stroke one
 * unit wide. The letter height is 5 units, and a 20/20 letter is 5 arcminutes,
 * so one unit is the stroke width the acuity standard is built on.
 */
const LETTER_E: readonly Rect[] = [
  { x0: 0, x1: 1, y0: 0, y1: 5 }, // spine
  { x0: 1, x1: 5, y0: 0, y1: 1 }, // top bar
  { x0: 1, x1: 5, y0: 2, y1: 3 }, // middle bar
  { x0: 1, x1: 5, y0: 4, y1: 5 }, // bottom bar
];

/** Covered area of the letter in square units: the spine plus three bars. */
export const LETTER_E_AREA = 5 + 3 * 4;

/**
 * Rotates a rectangle about the letter centre by quarter turns, counter-clockwise
 * as seen on screen. With y pointing down, a quarter turn sends (dx, dy) to (dy, -dx).
 */
function rotate(rect: Rect, quarterTurns: number): Rect {
  let corners = [
    [rect.x0 - 2.5, rect.y0 - 2.5],
    [rect.x1 - 2.5, rect.y1 - 2.5],
  ];
  for (let t = 0; t < quarterTurns; t++) {
    corners = corners.map(([dx, dy]) => [dy!, -dx!]);
  }
  const [[ax, ay], [bx, by]] = corners as [[number, number], [number, number]];
  return {
    x0: Math.min(ax, bx) + 2.5,
    x1: Math.max(ax, bx) + 2.5,
    y0: Math.min(ay, by) + 2.5,
    y1: Math.max(ay, by) + 2.5,
  };
}

const QUARTER_TURNS: Readonly<Record<Orientation, number>> = { right: 0, up: 1, left: 2, down: 3 };

/** Length of the overlap between [a0, a1] and [b0, b1]. */
function overlap(a0: number, a1: number, b0: number, b1: number): number {
  return Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
}

/**
 * Draws a tumbling E, white on black, centred on a `size` by `size` grid.
 *
 * The letter centre sits on the grid centre, which is the corner shared by the
 * four middle pixels; the PSF's own centre is pixel (size/2, size/2), so the
 * convolution keeps the letter where it was drawn. Row 0 is the top.
 */
export function snellenE(
  size: number,
  sampleAngle: Arcminutes,
  letterHeight: Arcminutes,
  orientation: Orientation = 'right',
): Float64Array {
  if (!Number.isInteger(size) || size < 2) {
    throw new RangeError(`Grid size must be an integer of at least 2, got ${size}.`);
  }
  if (!(sampleAngle > 0) || !(letterHeight > 0)) {
    throw new RangeError('Sample angle and letter height must be positive.');
  }

  const heightPixels = letterHeight / sampleAngle;
  if (heightPixels > size) {
    throw new RangeError(
      `A ${letterHeight}′ letter is ${heightPixels.toFixed(1)} samples tall, larger than the ${size}-sample grid.`,
    );
  }

  const image = new Float64Array(size * size);
  drawE(image, size, sampleAngle, letterHeight, orientation, 0, 0);
  return image;
}

/**
 * Adds a tumbling E to `image`, its centre `dx` arcminutes right of and `dy`
 * arcminutes above the grid centre. Parts outside the grid are clipped.
 */
export function drawE(
  image: Float64Array,
  size: number,
  sampleAngle: Arcminutes,
  letterHeight: Arcminutes,
  orientation: Orientation,
  dx: number,
  dy: number,
): void {
  const heightPixels = letterHeight / sampleAngle;
  const unit = heightPixels / 5; // pixels per letter unit
  // Pixel coordinate of letter unit 0; y grows downwards on the grid.
  const originX = size / 2 + dx / sampleAngle - heightPixels / 2;
  const originY = size / 2 - dy / sampleAngle - heightPixels / 2;

  for (const stroke of LETTER_E) {
    const r = rotate(stroke, QUARTER_TURNS[orientation]);
    const x0 = Math.max(0, originX + r.x0 * unit);
    const x1 = Math.min(size, originX + r.x1 * unit);
    const y0 = Math.max(0, originY + r.y0 * unit);
    const y1 = Math.min(size, originY + r.y1 * unit);
    if (x1 <= x0 || y1 <= y0) continue;

    // Pixel (row, column) covers [column, column + 1] by [row, row + 1].
    for (let row = Math.floor(y0); row < Math.ceil(y1); row++) {
      const coverY = overlap(row, row + 1, y0, y1);
      for (let column = Math.floor(x0); column < Math.ceil(x1); column++) {
        // Strokes never overlap, so coverage simply adds.
        image[row * size + column]! += coverY * overlap(column, column + 1, x0, x1);
      }
    }
  }
}

/* -------------------------------------------------------------------------- */
/* Chart                                                                      */
/* -------------------------------------------------------------------------- */

export interface ChartLine {
  /** Snellen denominator: 20/x. */
  readonly snellen: number;
  readonly letterHeight: Arcminutes;
  /** Vertical position of the line's centre above the grid centre, arcminutes. */
  readonly centreY: number;
  readonly letters: number;
  readonly orientations: readonly Orientation[];
}

export interface Chart {
  readonly image: Float64Array;
  readonly lines: readonly ChartLine[];
}

const ORIENTATIONS: readonly Orientation[] = ['right', 'up', 'left', 'down'];

/**
 * A tumbling-E acuity chart, largest line at the top, white on black.
 *
 * Letters are separated by one letter width and lines by half the larger
 * letter's height, as on a standard chart. Each line holds as many letters as
 * fit within `width` arcminutes. Orientations follow a fixed pseudo-random
 * sequence, so the chart is the same every time and no two neighbours repeat.
 */
export function snellenChart(
  size: number,
  sampleAngle: Arcminutes,
  denominators: readonly number[],
  width: number,
): Chart {
  const heights = denominators.map((d) => (5 * d) / 20);
  const gaps = heights.slice(1).map((h, i) => Math.max(h, heights[i]!) / 2);
  const total = heights.reduce((a, b) => a + b, 0) + gaps.reduce((a, b) => a + b, 0);
  if (total / sampleAngle > size || width / sampleAngle > size) {
    throw new RangeError(`A chart ${total.toFixed(1)}′ tall does not fit a ${size}-sample grid.`);
  }

  const image = new Float64Array(size * size);
  const lines: ChartLine[] = [];
  let top = total / 2; // arcminutes above centre
  let state = 7;
  let previous = -1;

  denominators.forEach((snellen, i) => {
    const h = heights[i]!;
    const letters = Math.max(1, Math.floor((width + h) / (2 * h)));
    const centreY = top - h / 2;
    const orientations: Orientation[] = [];
    for (let k = 0; k < letters; k++) {
      const dx = (k - (letters - 1) / 2) * 2 * h;
      let pick: number;
      do {
        state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
        pick = state >>> 29; // the low bits of this generator cycle every four draws
      } while (pick === previous);
      previous = pick;
      orientations.push(ORIENTATIONS[pick]!);
      drawE(image, size, sampleAngle, h as Arcminutes, ORIENTATIONS[pick]!, dx, centreY);
    }
    lines.push({ snellen, letterHeight: h as Arcminutes, centreY, letters, orientations });
    top -= h + (gaps[i] ?? 0);
  });

  return { image, lines };
}
