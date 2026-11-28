/**
 * Runs the optical simulation behind the interface.
 *
 * Plain TypeScript with caches: the PSF engine and the perfect eye's transfer
 * function are rebuilt only when the pupil changes, a scene's spectrum only when
 * the target changes, and the perfect eye's image only when either does. Each
 * frame then costs one PSF and one filtering. See docs/simulation.md.
 *
 * Laid out like a clinical aberrometer's letter display: a field of about an
 * hour of arc with a 10′ grid, in which a letter is small and its blur has
 * room to show.
 */

import { createComplexArray, fftShift2d, ifft2d, type ComplexArray } from '../core/fft';
import { computePsf, createPsfEngine, createPsfSampling, type PsfEngine } from '../core/psf';
import {
  applyTransfer,
  convolveSpectrum,
  otfOf,
  perceivedPsf,
  perceivedTransfer,
  PERCEPTION_EPSILON,
  spectrumOf,
} from '../core/convolution';
import { snellenChart, snellenE, type ChartLine } from '../core/optotype';
import { createRayGrid, geometricPsf } from '../core/geometric';
import { createCoefficientSet, type CoefficientSet } from '../core/wavefront';
import { cropCentre } from '../render/field';
import { arcmin, mm, um, type Arcminutes } from '../core/units';
import { MAX_ORDER, type Display, type Target, type Zoom } from './state/eye';

/** Transform grid, angular sampling and wavelength of the simulator: a 64′ field. */
export const SIMULATION_SIZE = 512;
export const SAMPLE_ANGLE: Arcminutes = arcmin(0.125);
export const WAVELENGTH = um(0.555);

/**
 * The chart spans about an hour and a half of arc, so it is drawn more coarsely
 * over the same grid: a 154′ field, leaving a margin of about 50′ for blur
 * around it. A 20/20 stroke is still 3.3 samples. Coarser sampling would alias
 * the wave PSF of a large pupil, so the chart is always traced as rays.
 */
export const CHART_SAMPLE_ANGLE: Arcminutes = arcmin(0.3);
export const CHART_LINES: readonly number[] = [70, 50, 40, 30, 25, 20];
const CHART_WIDTH = 90;

type Letter = Exclude<Target, 'Point' | 'Chart'>;

/** Letter heights: a 20/x letter subtends 5 x / 20 arcminutes. */
export const LETTER_HEIGHT: Readonly<Record<Letter, Arcminutes>> = {
  '20/20': arcmin(5),
  '20/40': arcmin(10),
  '20/70': arcmin(17.5),
  '20/100': arcmin(25),
};

/**
 * Rays across the pupil diameter: about 125 000 rays in all. Enough that a
 * spread 25′ across still receives more than one ray per sample.
 */
const RAYS_ACROSS = 400;

/**
 * Samples shown at ×1 zoom: 48′ of the 64′ grid. The margin keeps light that
 * leaves the grid on one side from ever reappearing inside the view on the other.
 */
export const VIEW_SAMPLES = 384;

/** Samples shown for the point-of-light thumbnail: 16′ across. */
const POINT_THUMBNAIL = 128;

/** Spill above this fraction of the light counts as wrapping into view. */
const SPILL_LIMIT = 0.01;

export interface SimulationResult {
  /** Side of the square images below, in samples. */
  readonly view: number;
  /** Visual angle per sample and across the view. */
  readonly sampleAngle: Arcminutes;
  readonly viewField: Arcminutes;
  /** Height of the letter, or null for a point or the chart. */
  readonly letterHeight: Arcminutes | null;
  /** The lines of the chart, when the target is the chart. */
  readonly chartLines: readonly ChartLine[] | null;
  /** The display actually used: the chart is always traced as rays. */
  readonly display: Display;
  /** Linear light in [0, 1]: white letter on black, or a point scaled to a peak of 1. */
  readonly perfect: Float64Array;
  readonly eye: Float64Array;
  /** The eye's image of a point, POINT_THUMBNAIL samples across, whatever the target. */
  readonly psf: Float64Array;
  readonly strehl: number;
  /** The phase steps more than half a wave between pupil samples. */
  readonly aliased: boolean;
  /** Fraction of the eye's light that could wrap round the grid into view. */
  readonly spill: number;
  /** The image cannot be trusted and must not be shown as real. */
  readonly outOfRange: boolean;
}

/** Fraction of a centred kernel's light beyond `halfWidth` samples from the centre. */
export function energyOutside(kernel: Float64Array, size: number, halfWidth: number): number {
  const c = size / 2;
  let inside = 0;
  let total = 0;
  for (let row = 0; row < size; row++) {
    const dy = Math.abs(row - c);
    for (let column = 0; column < size; column++) {
      const v = kernel[row * size + column]!;
      total += v;
      if (dy <= halfWidth && Math.abs(column - c) <= halfWidth) inside += v;
    }
  }
  return total > 0 ? 1 - inside / total : 0;
}

/** Perfect-eye quantities that depend on the pupil alone. */
interface PerfectReference {
  readonly pupil: number;
  /** OTF of the perfect eye's perceived-orientation PSF. */
  readonly otf: ComplexArray;
  /** Peak of the perceived image of a point by the perfect eye, to scale points by. */
  readonly perceivedPointPeak: number;
}

interface Rendered {
  readonly view: Float64Array;
  readonly psf: Float64Array;
  readonly strehl: number;
  readonly aliased: boolean;
  readonly spill: number;
  readonly outOfRange: boolean;
}

/** What the target puts on the grid: its spectrum, extent and sampling. */
interface Scene {
  readonly spectrum: ComplexArray | null; // null for a point
  readonly sampleAngle: Arcminutes;
  /** Half the larger side of the scene, in samples. */
  readonly halfExtent: number;
}

export class Simulator {
  private engine: PsfEngine | null = null;
  private enginePupil = Number.NaN;
  private readonly scenes = new Map<Target, Scene>();
  private chartLines: readonly ChartLine[] = [];
  private reference: PerfectReference | null = null;
  private perfectKey = '';
  private perfectView: Float64Array | null = null;

  private readonly psf = new Float64Array(SIMULATION_SIZE * SIMULATION_SIZE);
  private readonly kernel = new Float64Array(SIMULATION_SIZE * SIMULATION_SIZE);
  private readonly image = new Float64Array(SIMULATION_SIZE * SIMULATION_SIZE);
  private readonly scratch = createComplexArray(SIMULATION_SIZE * SIMULATION_SIZE);
  private readonly transfer = createComplexArray(SIMULATION_SIZE * SIMULATION_SIZE);
  private readonly rays = createRayGrid(RAYS_ACROSS);

  run(
    target: Target,
    coefficients: CoefficientSet,
    display: Display = 'rays',
    zoom: Zoom = 1,
  ): SimulationResult {
    const pupilDiameter = 2 * coefficients.pupilRadius;
    const engine = this.engineFor(pupilDiameter);
    const reference = this.referenceFor(engine, pupilDiameter);
    const used: Display = target === 'Chart' ? 'rays' : display;
    const view = VIEW_SAMPLES / zoom;

    const eye = this.render(engine, reference, target, coefficients, used, view);

    const key = `${pupilDiameter}|${target}|${used}|${view}`;
    if (key !== this.perfectKey || !this.perfectView) {
      const perfect = createCoefficientSet(MAX_ORDER, mm(pupilDiameter / 2));
      this.perfectView = this.render(engine, reference, target, perfect, used, view).view.slice();
      this.perfectKey = key;
    }

    const sampleAngle = this.sceneFor(target).sampleAngle;
    return {
      view,
      sampleAngle,
      viewField: arcmin(view * sampleAngle),
      letterHeight: target === 'Point' || target === 'Chart' ? null : LETTER_HEIGHT[target],
      chartLines: target === 'Chart' ? this.chartLines : null,
      display: used,
      perfect: this.perfectView,
      eye: eye.view,
      psf: eye.psf,
      strehl: eye.strehl,
      aliased: eye.aliased,
      spill: eye.spill,
      outOfRange: eye.outOfRange,
    };
  }

  private engineFor(pupilDiameter: number): PsfEngine {
    if (!this.engine || pupilDiameter !== this.enginePupil) {
      const sampling = createPsfSampling(SIMULATION_SIZE, SAMPLE_ANGLE, WAVELENGTH, mm(pupilDiameter));
      this.engine = createPsfEngine(sampling, MAX_ORDER);
      this.enginePupil = pupilDiameter;
    }
    return this.engine;
  }

  private sceneFor(target: Target): Scene {
    let scene = this.scenes.get(target);
    if (scene) return scene;

    const size = SIMULATION_SIZE;
    if (target === 'Point') {
      scene = { spectrum: null, sampleAngle: SAMPLE_ANGLE, halfExtent: 0 };
    } else if (target === 'Chart') {
      const chart = snellenChart(size, CHART_SAMPLE_ANGLE, CHART_LINES, CHART_WIDTH);
      this.chartLines = chart.lines;
      const top = chart.lines[0]!;
      const bottom = chart.lines[chart.lines.length - 1]!;
      const height = top.centreY + top.letterHeight / 2 - (bottom.centreY - bottom.letterHeight / 2);
      scene = {
        spectrum: spectrumOf(chart.image, size),
        sampleAngle: CHART_SAMPLE_ANGLE,
        halfExtent: Math.max(height, CHART_WIDTH) / CHART_SAMPLE_ANGLE / 2,
      };
    } else {
      const letter = snellenE(size, SAMPLE_ANGLE, LETTER_HEIGHT[target]);
      scene = {
        spectrum: spectrumOf(letter, size),
        sampleAngle: SAMPLE_ANGLE,
        halfExtent: LETTER_HEIGHT[target] / SAMPLE_ANGLE / 2,
      };
    }
    this.scenes.set(target, scene);
    return scene;
  }

  /** The perfect eye's OTF and perceived point peak, rebuilt when the pupil changes. */
  private referenceFor(engine: PsfEngine, pupilDiameter: number): PerfectReference {
    if (!this.reference || this.reference.pupil !== pupilDiameter) {
      const size = SIMULATION_SIZE;
      const perfect = createCoefficientSet(MAX_ORDER, mm(pupilDiameter / 2));
      perceivedPsf(computePsf(engine, perfect, this.psf).intensity, size, this.kernel);
      const otf = otfOf(this.kernel, size);
      perceivedTransfer(otf, otf, PERCEPTION_EPSILON, this.transfer);
      this.reference = {
        pupil: pupilDiameter,
        otf,
        perceivedPointPeak: peakOf(kernelFromTransfer(this.transfer, size, this.scratch, this.image)),
      };
    }
    return this.reference;
  }

  /** One eye, one target: the cropped linear image and its diagnostics. */
  private render(
    engine: PsfEngine,
    reference: PerfectReference,
    target: Target,
    coefficients: CoefficientSet,
    display: Display,
    view: number,
  ): Rendered {
    const size = SIMULATION_SIZE;
    const scene = this.sceneFor(target);
    // The wave PSF is always computed: it gives the Strehl ratio, whatever is shown.
    const result = computePsf(engine, coefficients, this.psf);
    const diagnostics = { strehl: result.strehl, aliased: result.aliased };

    if (display === 'rays') {
      const { kernel } = geometricPsf(this.rays, coefficients, scene.sampleAngle, size, this.kernel);

      // Rays that miss the grid are dropped, never wrapped. A ray that lands on
      // it can still carry a copy of the scene round the edge and into view,
      // but only if it deviates by more than the grid width minus the scene and
      // view half-widths.
      const wrapRadius = size - view / 2 - scene.halfExtent;
      const spill = !scene.spectrum || wrapRadius >= size / 2 ? 0 : energyOutside(kernel, size, wrapRadius);
      const outOfRange = spill > SPILL_LIMIT;

      // The point thumbnail always uses the letter sampling, scaled to its own
      // peak, or a widely spread one would be invisible.
      const pointKernel =
        scene.sampleAngle === SAMPLE_ANGLE
          ? kernel
          : geometricPsf(this.rays, coefficients, SAMPLE_ANGLE, size, this.image).kernel;
      const psf = scaledCrop(pointKernel, size, POINT_THUMBNAIL);
      if (!scene.spectrum) return { ...diagnostics, view: scaledCrop(kernel, size, view), psf, spill, outOfRange };

      convolveSpectrum(scene.spectrum, kernel, size, this.image, this.scratch);
      return { ...diagnostics, view: cropCentre(this.image, size, view), psf, spill, outOfRange };
    }

    perceivedPsf(result.intensity, size, this.kernel);
    // Spill past the room around the scene would wrap round into view.
    const spill = scene.spectrum ? energyOutside(this.kernel, size, size / 2 - scene.halfExtent) : 0;
    const outOfRange = result.aliased || spill > SPILL_LIMIT;

    if (display === 'optical') {
      // A point's image is the PSF itself. Scale the unit-sum kernel by the
      // total of the Strehl-normalised PSF, so a perfect eye peaks at exactly 1
      // and an aberrated one is as much dimmer as its Strehl ratio says.
      const total = (size * size) / engine.grid.insideCount;
      for (let i = 0; i < this.kernel.length; i++) this.image[i] = this.kernel[i]! * total;
      const psf = cropCentre(this.image, size, POINT_THUMBNAIL);
      if (!scene.spectrum) return { ...diagnostics, view: cropCentre(this.image, size, view), psf, spill, outOfRange };

      convolveSpectrum(scene.spectrum, this.kernel, size, this.image, this.scratch);
      return { ...diagnostics, view: cropCentre(this.image, size, view), psf, spill, outOfRange };
    }

    // Waves: filter by the blur beyond the perfect eye's diffraction.
    const otfEye = otfOf(this.kernel, size, this.scratch);
    perceivedTransfer(otfEye, reference.otf, PERCEPTION_EPSILON, this.transfer);

    // A point, scaled so the perfect eye's perceived point peaks at 1.
    kernelFromTransfer(this.transfer, size, this.scratch, this.image);
    for (let i = 0; i < this.image.length; i++) this.image[i]! /= reference.perceivedPointPeak;
    const psf = cropCentre(this.image, size, POINT_THUMBNAIL);
    if (!scene.spectrum) return { ...diagnostics, view: cropCentre(this.image, size, view), psf, spill, outOfRange };

    applyTransfer(scene.spectrum, this.transfer, size, this.image, this.scratch);
    return { ...diagnostics, view: cropCentre(this.image, size, view), psf, spill, outOfRange };
  }
}

/** Largest value. A loop, not Math.max(...values): spreading 262 144 arguments can overflow the stack. */
function peakOf(values: Float64Array): number {
  let peak = -Infinity;
  for (let i = 0; i < values.length; i++) if (values[i]! > peak) peak = values[i]!;
  return peak;
}

/** The central `crop` window of a kernel, scaled so its peak is 1. */
function scaledCrop(kernel: Float64Array, size: number, crop: number): Float64Array {
  const view = cropCentre(kernel, size, crop);
  const peak = peakOf(kernel);
  for (let i = 0; i < view.length; i++) view[i]! /= peak;
  return view;
}

/** The centred kernel whose OTF is `transfer`: the inverse of `otfOf`. */
function kernelFromTransfer(
  transfer: ComplexArray,
  size: number,
  scratch: ComplexArray,
  out: Float64Array,
): Float64Array {
  scratch.re.set(transfer.re);
  scratch.im.set(transfer.im);
  ifft2d(scratch, size);
  fftShift2d(scratch, size); // origin back to the centre
  out.set(scratch.re);
  return out;
}
