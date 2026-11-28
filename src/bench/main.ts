/**
 * Development bench for the physics core.
 *
 * Deliberately plain TypeScript and DOM: no framework, no state library. Its job
 * is to make the output of src/core/ visible so that orientation and sign errors
 * — which stay invisible to the numerical tests — can be caught by eye.
 */

import { arcmin, deg, diopters, mm, nm, nmToUm, rad, radToArcmin, um } from '../core/units';
import { modesUpTo, osaIndex } from '../core/zernike';
import { zernikeToRefraction } from '../core/refraction';
import {
  createPupilGrid,
  createZernikeBasis,
  createCoefficientSet,
  withCoefficient,
  withAddedRefraction,
  evaluateWavefront,
  expandToImage,
  rmsFromCoefficients,
  higherOrderRms,
  peakToValley,
  type CoefficientSet,
  type PupilGrid,
  type ZernikeBasis,
} from '../core/wavefront';
import { scaleCoefficients } from '../core/pupilScaling';
import { createPsfSampling, createPsfEngine, computePsf, type PsfEngine } from '../core/psf';
import { coolWarm, viridis, toCssGradient } from '../render/colormap';
import { cropCentre, dataRange, logScaled, paintField, symmetricRange } from '../render/field';

const MAX_ORDER = 4;

/** Display names for the modes up to fourth order, in OSA index order. */
const MODE_NAMES: readonly string[] = [
  'Piston',
  'Vertical tilt',
  'Horizontal tilt',
  'Oblique astigmatism',
  'Defocus',
  'Vertical astigmatism',
  'Oblique trefoil',
  'Vertical coma',
  'Horizontal coma',
  'Horizontal trefoil',
  'Oblique quadrafoil',
  'Oblique secondary astigmatism',
  'Spherical aberration',
  'Vertical secondary astigmatism',
  'Horizontal quadrafoil',
];

/** The higher-order modes exposed as sliders: everything of order 3 and 4. */
const HIGHER_ORDER_INDICES = [6, 7, 8, 9, 10, 11, 12, 13, 14] as const;

function required<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing element: ${selector}`);
  return element;
}

/* -------------------------------------------------------------------------- */
/* Sliders                                                                    */
/* -------------------------------------------------------------------------- */

interface SliderSpec {
  readonly key: string;
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly value: number;
  readonly format: (value: number) => string;
}

interface Slider {
  readonly spec: SliderSpec;
  readonly input: HTMLInputElement;
  readonly output: HTMLOutputElement;
}

const sliders = new Map<string, Slider>();

function addSliders(container: HTMLElement, specs: readonly SliderSpec[], onChange: () => void) {
  for (const spec of specs) {
    const wrapper = document.createElement('div');
    wrapper.className = 'control';

    const head = document.createElement('div');
    head.className = 'control-head';

    const label = document.createElement('label');
    label.htmlFor = `slider-${spec.key}`;
    label.textContent = spec.label;

    const output = document.createElement('output');
    output.textContent = spec.format(spec.value);

    const input = document.createElement('input');
    input.type = 'range';
    input.id = `slider-${spec.key}`;
    input.min = String(spec.min);
    input.max = String(spec.max);
    input.step = String(spec.step);
    input.value = String(spec.value);

    input.addEventListener('input', () => {
      output.textContent = spec.format(input.valueAsNumber);
      onChange();
    });

    head.append(label, output);
    wrapper.append(head, input);
    container.append(wrapper);

    sliders.set(spec.key, { spec, input, output });
  }
}

function read(key: string): number {
  const slider = sliders.get(key);
  if (!slider) throw new Error(`Unknown slider: ${key}`);
  return slider.input.valueAsNumber;
}

function resetSliders() {
  for (const { spec, input, output } of sliders.values()) {
    input.value = String(spec.value);
    output.textContent = spec.format(spec.value);
  }
}

/* -------------------------------------------------------------------------- */
/* Grid and basis, rebuilt only when the resolution changes                   */
/* -------------------------------------------------------------------------- */

interface Sampling {
  readonly grid: PupilGrid;
  readonly basis: ZernikeBasis;
  readonly packed: Float64Array;
  readonly image: Float64Array;
}

function createSampling(resolution: number): Sampling {
  const grid = createPupilGrid(resolution);
  return {
    grid,
    basis: createZernikeBasis(grid, MAX_ORDER),
    packed: new Float64Array(grid.insideCount),
    image: new Float64Array(resolution * resolution),
  };
}

let sampling = createSampling(256);

/* -------------------------------------------------------------------------- */
/* Rendering                                                                  */
/* -------------------------------------------------------------------------- */

const canvas = required<HTMLCanvasElement>('#wavefront');
const metricsBody = required<HTMLTableSectionElement>('#metrics tbody');
const legendMin = required<HTMLElement>('#legend-min');
const legendMax = required<HTMLElement>('#legend-max');

type Rows = readonly (readonly [string, string])[];

function setMetrics(rows: Rows, body: HTMLTableSectionElement = metricsBody) {
  body.replaceChildren(
    ...rows.map(([name, value]) => {
      const tr = document.createElement('tr');
      const th = document.createElement('th');
      th.textContent = name;
      const td = document.createElement('td');
      td.textContent = value;
      tr.append(th, td);
      return tr;
    }),
  );
}

function render() {
  const started = performance.now();

  const pupilDiameter = read('pupil');
  const pupilRadius = mm(pupilDiameter / 2);
  const referenceDiameter = read('reference');

  // Higher-order coefficients are declared over the reference pupil, the way an
  // aberrometer reports them, then rescaled to the pupil under analysis. The
  // refraction is added afterwards rather than overwritten, so the defocus the
  // rescaling induces from spherical aberration survives.
  let measured = createCoefficientSet(MAX_ORDER, mm(referenceDiameter / 2));
  for (const j of HIGHER_ORDER_INDICES) {
    measured = withCoefficient(measured, j, um(read(`c${j}`)));
  }

  const rescaled = scaleCoefficients(measured, pupilRadius);
  const inducedDefocus = rescaled.coefficients[osaIndex(2, 0)]!;

  const set = withAddedRefraction(rescaled, {
    sphere: diopters(read('sphere')),
    cylinder: diopters(read('cylinder')),
    axis: deg(read('axis')),
  });

  const { grid, basis, packed, image } = sampling;
  evaluateWavefront(basis, set, packed);
  expandToImage(grid, packed, Number.NaN, image);

  const range = symmetricRange(image);
  paintField(canvas, image, grid.size, coolWarm, range);

  const elapsed = performance.now() - started;
  renderPsf(set, pupilDiameter);

  legendMin.textContent = `${range.min.toFixed(2)} µm`;
  legendMax.textContent = `+${range.max.toFixed(2)} µm`;

  const recovered = zernikeToRefraction(
    {
      obliqueAstigmatism: um(set.coefficients[osaIndex(2, -2)]!),
      defocus: um(set.coefficients[osaIndex(2, 0)]!),
      verticalAstigmatism: um(set.coefficients[osaIndex(2, 2)]!),
    },
    pupilRadius,
  );

  setMetrics([
    ['Analysis pupil', `${pupilDiameter.toFixed(1)} mm`],
    [
      'Reference pupil',
      `${referenceDiameter.toFixed(1)} mm${pupilDiameter > referenceDiameter ? ' — extrapolated' : ''}`,
    ],
    ['Samples in pupil', grid.insideCount.toLocaleString('en')],
    ['RMS', `${rmsFromCoefficients(set).toFixed(3)} µm`],
    ['RMS higher-order', `${higherOrderRms(set).toFixed(3)} µm`],
    ['Peak-to-valley', `${peakToValley(packed).toFixed(3)} µm`],
    ['c₂⁰ defocus, total', `${set.coefficients[osaIndex(2, 0)]!.toFixed(3)} µm`],
    ['c₂⁰ induced by pupil', `${inducedDefocus.toFixed(3)} µm`],
    ['c₂² vertical astig', `${set.coefficients[osaIndex(2, 2)]!.toFixed(3)} µm`],
    ['c₂⁻² oblique astig', `${set.coefficients[osaIndex(2, -2)]!.toFixed(3)} µm`],
    [
      'Effective Rx',
      `${recovered.sphere.toFixed(2)} ${recovered.cylinder.toFixed(2)} × ${recovered.axis.toFixed(0)}°`,
    ],
    ['Frame time', `${elapsed.toFixed(1)} ms`],
  ]);
}

/* -------------------------------------------------------------------------- */
/* Point spread function                                                      */
/* -------------------------------------------------------------------------- */

const psfCanvas = required<HTMLCanvasElement>('#psf');
const psfMetricsBody = required<HTMLTableSectionElement>('#psf-metrics tbody');
const psfWarning = required<HTMLElement>('#psf-warning');
const airyRing = required<HTMLElement>('#airy-ring');
const scaleBar = required<HTMLElement>('#scale-bar');
const scaleLabel = required<HTMLElement>('#scale-label');
const psfSize = required<HTMLSelectElement>('#psf-size');
const psfScale = required<HTMLSelectElement>('#psf-scale');
const psfCrop = required<HTMLSelectElement>('#psf-crop');
const psfLog = required<HTMLInputElement>('#psf-log');
const psfAiry = required<HTMLInputElement>('#psf-airy');

/** Log display spans this many powers of ten below the peak. */
const LOG_DECADES = 4;

/**
 * The engine depends on the grid, the angular sampling, the wavelength and the
 * pupil diameter. Under fixed angular sampling the pupil footprint changes with
 * the diameter, so moving the pupil slider rebuilds it; everything else reuses it.
 */
interface PsfState {
  readonly key: string;
  readonly engine: PsfEngine;
  readonly buffer: Float64Array;
}

let psfState: PsfState | null = null;

function psfStateFor(size: number, angle: number, wavelengthNm: number, diameter: number): PsfState {
  const key = `${size}|${angle}|${wavelengthNm}|${diameter}`;
  if (psfState?.key !== key) {
    const sampling = createPsfSampling(size, arcmin(angle), nmToUm(nm(wavelengthNm)), mm(diameter));
    psfState = {
      key,
      engine: createPsfEngine(sampling, MAX_ORDER),
      buffer: new Float64Array(size * size),
    };
  }
  return psfState;
}

function showWarnings(messages: readonly string[]) {
  psfWarning.hidden = messages.length === 0;
  psfWarning.replaceChildren(
    ...messages.map((text) => {
      const p = document.createElement('p');
      p.style.margin = '0';
      p.textContent = text;
      return p;
    }),
  );
}

/** A round scale-bar length no wider than a quarter of the view. */
function scaleBarLength(viewField: number): number {
  const candidates = [0.1, 0.25, 0.5, 1, 2, 5, 10, 20];
  let best = candidates[0]!;
  for (const length of candidates) if (length <= viewField / 4) best = length;
  return best;
}

function renderPsf(set: CoefficientSet, pupilDiameter: number) {
  const started = performance.now();
  const size = Number(psfSize.value);
  const angle = Number(psfScale.value);
  const wavelengthNm = read('wavelength');

  let state: PsfState;
  try {
    state = psfStateFor(size, angle, wavelengthNm, pupilDiameter);
  } catch (error) {
    // The pupil does not fit this sampling at all; say why instead of failing.
    if (!(error instanceof RangeError)) throw error;
    psfState = null;
    psfCanvas.getContext('2d')?.clearRect(0, 0, psfCanvas.width, psfCanvas.height);
    airyRing.hidden = true;
    showWarnings([error.message]);
    setMetrics([], psfMetricsBody);
    return;
  }

  const { engine, buffer } = state;
  const { sampling } = engine;
  const result = computePsf(engine, set, buffer);

  // Display: a centred window, optionally on a log scale.
  const crop = Math.min(Number(psfCrop.value) || size, size);
  const view = cropCentre(result.intensity, size, crop);
  if (psfLog.checked) {
    paintField(psfCanvas, logScaled(view, LOG_DECADES), crop, viridis, { min: 0, max: 1 });
  } else {
    // Linear, relative to this PSF's own peak so an aberrated one stays visible.
    paintField(psfCanvas, view, crop, viridis, { min: 0, max: dataRange(view).max });
  }

  const elapsed = performance.now() - started;

  // Overlays are positioned in percent of the view. The centre sample of an
  // even crop is pixel crop/2, whose centre lies half a pixel past the middle.
  const viewField = crop * angle;
  const centre = ((crop / 2 + 0.5) / crop) * 100;
  const airyRadius = radToArcmin(rad((1.22 * sampling.wavelength) / (pupilDiameter * 1000)));
  const ringDiameter = ((2 * airyRadius) / viewField) * 100;
  airyRing.hidden = !psfAiry.checked;
  airyRing.style.left = `${centre}%`;
  airyRing.style.top = `${centre}%`;
  airyRing.style.width = `${ringDiameter}%`;
  airyRing.style.height = `${ringDiameter}%`;

  const barLength = scaleBarLength(viewField);
  scaleBar.style.width = `${(barLength / viewField) * 100}%`;
  scaleLabel.textContent = `${barLength}′`;

  const warnings: string[] = [];
  if (result.aliased) {
    warnings.push(
      `Aliased: the wavefront steps ${result.maxPhaseStep.toFixed(2)} waves between neighbouring ` +
        'pupil samples, above the 0.5 limit. Light has wrapped around the grid, so this PSF is ' +
        'wrong. Reduce the aberration, or use a larger grid or a coarser angular sampling.',
    );
  }
  if (sampling.paddingFactor < 2) {
    warnings.push(
      `Padding factor Q = ${sampling.paddingFactor.toFixed(2)} is below 2: even a perfect eye ` +
        'would be aliased. Use a finer angular sampling.',
    );
  }
  showWarnings(warnings);

  setMetrics(
    [
      ['Strehl ratio', result.strehl.toFixed(3)],
      ['Wavelength', `${wavelengthNm.toFixed(0)} nm`],
      ['Airy radius 1.22 λ/D', `${airyRadius.toFixed(3)}′`],
      ['Angular sampling', `${angle.toFixed(2)}′ / sample`],
      ['Full field', `${sampling.field.toFixed(1)}′`],
      ['View', `${viewField.toFixed(1)}′`],
      ['Pupil samples M', sampling.pupilSamples.toFixed(1)],
      ['Padding Q = N/M', sampling.paddingFactor.toFixed(2)],
      ['Largest phase step', `${result.maxPhaseStep.toFixed(3)} waves`],
      ['PSF time', `${elapsed.toFixed(1)} ms`],
    ],
    psfMetricsBody,
  );
}

/* -------------------------------------------------------------------------- */
/* Mode gallery                                                               */
/* -------------------------------------------------------------------------- */

function buildGallery() {
  const gallery = required<HTMLElement>('#gallery');
  const grid = createPupilGrid(96);
  const basis = createZernikeBasis(grid, MAX_ORDER);
  const modes = modesUpTo(MAX_ORDER);

  gallery.replaceChildren(
    ...modes.map((mode, j) => {
      const sampled = basis.values[j]!;
      const image = expandToImage(grid, sampled);

      const cell = document.createElement('div');
      cell.className = 'mode';

      const modeCanvas = document.createElement('canvas');
      // Piston is constant, so a symmetric range would collapse; fix its scale.
      const range = j === 0 ? { min: -1, max: 1 } : symmetricRange(image);

      const label = document.createElement('div');
      label.className = 'mode-label';
      const code = document.createElement('strong');
      code.textContent = `j=${j} · Z(${mode.n}, ${mode.m})`;
      label.append(code, document.createTextNode(MODE_NAMES[j] ?? ''));

      cell.append(modeCanvas, label);
      paintField(modeCanvas, image, grid.size, coolWarm, range);
      return cell;
    }),
  );
}

/* -------------------------------------------------------------------------- */
/* Wiring                                                                     */
/* -------------------------------------------------------------------------- */

const twoDecimals = (v: number) => v.toFixed(2);

addSliders(
  required<HTMLElement>('#pupil-controls'),
  [
    {
      key: 'pupil',
      label: 'Pupil diameter',
      min: 1,
      max: 8,
      step: 0.1,
      value: 6,
      format: (v) => `${v.toFixed(1)} mm`,
    },
  ],
  render,
);

addSliders(
  required<HTMLElement>('#refraction-controls'),
  [
    {
      key: 'sphere',
      label: 'Sphere',
      min: -10,
      max: 10,
      step: 0.25,
      value: 0,
      format: (v) => `${v >= 0 ? '+' : ''}${twoDecimals(v)} D`,
    },
    {
      key: 'cylinder',
      label: 'Cylinder',
      min: -6,
      max: 0,
      step: 0.25,
      value: 0,
      format: (v) => `${twoDecimals(v)} D`,
    },
    {
      key: 'axis',
      label: 'Axis',
      min: 1,
      max: 180,
      step: 1,
      value: 180,
      format: (v) => `${v.toFixed(0)}°`,
    },
  ],
  render,
);

addSliders(
  required<HTMLElement>('#reference-controls'),
  [
    {
      key: 'reference',
      label: 'Reference pupil (aberrometry)',
      min: 2,
      max: 8,
      step: 0.5,
      value: 6,
      format: (v) => `${v.toFixed(1)} mm`,
    },
  ],
  render,
);

addSliders(
  required<HTMLElement>('#hoa-controls'),
  HIGHER_ORDER_INDICES.map((j) => ({
    key: `c${j}`,
    label: `${MODE_NAMES[j]} (j=${j})`,
    min: -0.6,
    max: 0.6,
    step: 0.01,
    value: 0,
    format: (v: number) => `${v >= 0 ? '+' : ''}${twoDecimals(v)} µm`,
  })),
  render,
);

addSliders(
  required<HTMLElement>('#diffraction-controls'),
  [
    {
      key: 'wavelength',
      label: 'Wavelength',
      min: 400,
      max: 700,
      step: 5,
      value: 555,
      format: (v) => `${v.toFixed(0)} nm`,
    },
  ],
  render,
);

for (const selector of ['#psf-size', '#psf-scale', '#psf-crop', '#psf-log', '#psf-airy']) {
  required<HTMLElement>(selector).addEventListener('change', render);
}

required<HTMLSelectElement>('#resolution').addEventListener('change', (event) => {
  sampling = createSampling(Number((event.target as HTMLSelectElement).value));
  render();
});

required<HTMLButtonElement>('#reset').addEventListener('click', () => {
  resetSliders();
  render();
});

required<HTMLElement>('#legend-bar').style.background = toCssGradient(coolWarm, 24);

buildGallery();
render();
