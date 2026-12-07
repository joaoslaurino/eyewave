/**
 * The state of the simulated eye, and every way the interface can change it.
 *
 * Pure TypeScript, with no React in it: the reducer takes a state and an action
 * and returns the next state, so the whole behaviour of the controls can be
 * tested without rendering anything. React only calls it. See docs/interface.md.
 */

import { modeCount, osaIndex } from '../../core/zernike';
import { deg, diopters, mm, um, type Millimeters } from '../../core/units';
import {
  createCoefficientSet,
  withAddedRefraction,
  withCoefficient,
  type CoefficientSet,
} from '../../core/wavefront';
import type { Ripple } from '../../core/geometric';
import { scaleCoefficients } from '../../core/pupilScaling';
import { toNegativeCylinder, zernikeToRefraction, type SpheroCylinder } from '../../core/refraction';

export const MAX_ORDER = 6;

/**
 * The pupil the presets' higher-order coefficients are given over, the
 * diameter population studies standardise on. An exam brings its own.
 */
export const REFERENCE_PUPIL_DIAMETER = 6;

/** A widely dilated young eye. Beyond the measured pupil the higher orders are extrapolated. */
export const MAX_PUPIL_DIAMETER = 8;

/**
 * The prescription is defined at the centre of the pupil, where an eye with no
 * prescription is exactly in focus. Of 33 ways to predict a clinical refraction
 * from a wavefront, matching its central curvature was the most accurate
 * (Thibos et al. 2004). A wider pupil then adds night myopia.
 */
export const CLINIC_PUPIL_DIAMETER = 2;

/**
 * Glasses computed from a wavefront, such as i.Scription, focus a wide pupil as
 * a whole, so their prescription includes night myopia. 5 mm is an assumption:
 * we found no published figure for the pupil they use.
 */
export const WAVEFRONT_GLASSES_DIAMETER = 5;

/** Modes the "beyond glasses" panel edits: third to sixth order. */
export const EDITABLE_MODES: readonly number[] = Array.from(
  { length: modeCount(MAX_ORDER) - modeCount(2) },
  (_, k) => modeCount(2) + k,
);

export const PRESET_NAMES = [
  'Perfect',
  'Normal',
  'Myopia',
  'Astigmatism',
  'Keratoconus',
  'Night',
] as const;
export type PresetName = (typeof PRESET_NAMES)[number];

export const TARGETS = ['Chart', '20/20', '20/40', '20/70', '20/100', 'Point', 'Light'] as const;
export type Target = (typeof TARGETS)[number];

/** The lamp of the 'Light' target. */
export interface Light {
  /** Metres. */
  readonly distance: number;
  /** Luminance, in multiples of the screen's white. */
  readonly brightness: number;
  /** Fine structure of the lens, which turns spherical aberration into a starburst. */
  readonly ripple: Ripple;
}

export const DEFAULT_LIGHT: Light = { distance: 50, brightness: 32, ripple: { amplitude: 0, lines: 20 } };

/** Magnification of the view: ×1 shows the whole simulated field. */
export const ZOOMS = [1, 2, 4] as const;
export type Zoom = (typeof ZOOMS)[number];

export type Detail = 'simple' | 'advanced';

/**
 * How the simulated image is presented. Three approaches, kept side by side
 * while they are compared:
 *
 * - `rays`: geometrical optics. Rays follow the slope of the wavefront and
 *   diffraction is left out, as vision does not perceive it. A perfect eye is
 *   exactly sharp.
 * - `waves`: wave optics with the perfect eye's diffraction compensated by a
 *   Wiener filter.
 * - `optical`: the optical image on the retina itself, diffraction included.
 */
export type Display = 'rays' | 'waves' | 'optical';

export interface EyeState {
  /** Pupil diameter being simulated, mm. */
  readonly pupilDiameter: number;
  /** Prescription in minus-cylinder form: D, D, degrees. */
  readonly sphere: number;
  readonly cylinder: number;
  readonly axis: number;
  /** The prescription was computed from a wavefront over a wide pupil. */
  readonly wavefrontGlasses: boolean;
  /** Years. Decides how much far-sightedness the eye can focus away by itself. */
  readonly age: number;
  /** Pupil the higher-order coefficients were measured over, mm. */
  readonly measuredDiameter: number;
  /** Zernike coefficients in µm over the measured pupil, by OSA index. */
  readonly higherOrder: readonly number[];
  /** Mode the single higher-order slider currently edits. */
  readonly selectedMode: number;
  /** The preset the eye still matches, or null once anything is edited. */
  readonly preset: PresetName | null;
  /** Wearing glasses that correct the prescription, at every pupil size, as real ones do. */
  readonly glasses: boolean;
  readonly target: Target;
  readonly zoom: Zoom;
  readonly light: Light;
  readonly detail: Detail;
  /** Only offered in Advanced; Simple always uses the default. */
  readonly display: Display;
}

export const DEFAULT_DISPLAY: Display = 'rays';

/** The display actually in effect, given the level of detail. */
export function effectiveDisplay(state: EyeState): Display {
  return state.detail === 'advanced' ? state.display : DEFAULT_DISPLAY;
}

export type EyeAction =
  | { readonly type: 'setPupil'; readonly value: number }
  | { readonly type: 'setSphere'; readonly value: number }
  | { readonly type: 'setCylinder'; readonly value: number }
  | { readonly type: 'setAxis'; readonly value: number }
  | { readonly type: 'setAge'; readonly value: number }
  | { readonly type: 'setHigherOrder'; readonly j: number; readonly value: number }
  | { readonly type: 'selectMode'; readonly j: number }
  | { readonly type: 'applyPreset'; readonly name: PresetName }
  | {
      /** An eye typed in from an exam. Cylinder may be in plus or minus form. */
      readonly type: 'setEye';
      readonly sphere: number;
      readonly cylinder: number;
      readonly axis: number;
      readonly wavefrontGlasses?: boolean;
      readonly measuredDiameter: number;
      readonly higherOrder: Readonly<Record<number, number>>;
    }
  | { readonly type: 'reset' }
  | { readonly type: 'setTarget'; readonly target: Target }
  | { readonly type: 'setZoom'; readonly zoom: Zoom }
  | { readonly type: 'setLight'; readonly light: Partial<Light> }
  | { readonly type: 'setGlasses'; readonly glasses: boolean }
  | { readonly type: 'setDetail'; readonly detail: Detail }
  | { readonly type: 'setDisplay'; readonly display: Display };

/* -------------------------------------------------------------------------- */
/* Presets                                                                    */
/* -------------------------------------------------------------------------- */

interface PresetEye {
  readonly description: string;
  readonly pupilDiameter: number;
  readonly sphere: number;
  readonly cylinder: number;
  readonly axis: number;
  /** Non-zero higher-order coefficients, µm over 6 mm. */
  readonly higherOrder: Readonly<Record<number, number>>;
}

/**
 * Typical higher-order aberrations of a healthy eye over a 6 mm pupil.
 *
 * Magnitudes are the population mean absolute values of the three largest
 * modes in Salmon & van de Pol (2006), 2560 eyes: vertical coma 0.14 µm,
 * spherical aberration 0.13 µm, oblique trefoil 0.11 µm. Only spherical
 * aberration has a clearly positive population mean; the signs of the other
 * two vary from eye to eye and are chosen here for illustration.
 */
const TYPICAL_HIGHER_ORDER: Readonly<Record<number, number>> = {
  [osaIndex(3, -1)]: 0.14,
  [osaIndex(4, 0)]: 0.13,
  [osaIndex(3, -3)]: 0.11,
};

export const PRESETS: Readonly<Record<PresetName, PresetEye>> = {
  Perfect: {
    description: 'No aberrations at all: only diffraction at the pupil limits it.',
    pupilDiameter: 4,
    sphere: 0,
    cylinder: 0,
    axis: 180,
    higherOrder: {},
  },
  Normal: {
    description: 'A healthy eye with no prescription, indoors.',
    pupilDiameter: 4,
    sphere: 0,
    cylinder: 0,
    axis: 180,
    higherOrder: TYPICAL_HIGHER_ORDER,
  },
  Myopia: {
    description: 'Short-sighted by 2 dioptres, without glasses.',
    pupilDiameter: 4,
    sphere: -2,
    cylinder: 0,
    axis: 180,
    higherOrder: TYPICAL_HIGHER_ORDER,
  },
  Astigmatism: {
    description: '1.5 dioptres of with-the-rule astigmatism, without glasses.',
    pupilDiameter: 4,
    sphere: 0,
    cylinder: -1.5,
    axis: 180,
    higherOrder: TYPICAL_HIGHER_ORDER,
  },
  Keratoconus: {
    description: 'A cone-shaped cornea: strong coma that glasses cannot correct.',
    pupilDiameter: 4,
    sphere: 0,
    cylinder: 0,
    axis: 180,
    // Milder than average: Pantanelli et al. (2007) found a mean higher-order
    // RMS of 2.24 µm over 6 mm, mostly vertical coma. See docs/validation.md.
    higherOrder: { ...TYPICAL_HIGHER_ORDER, [osaIndex(3, -1)]: -1.0 },
  },
  Night: {
    description: 'The healthy eye after dark, with its pupil open to 6 mm.',
    pupilDiameter: 6,
    sphere: 0,
    cylinder: 0,
    axis: 180,
    higherOrder: TYPICAL_HIGHER_ORDER,
  },
};

function toArray(byMode: Readonly<Record<number, number>>): number[] {
  return Array.from({ length: modeCount(MAX_ORDER) }, (_, j) => byMode[j] ?? 0);
}

function applyPreset(state: EyeState, name: PresetName): EyeState {
  const preset = PRESETS[name];
  const higherOrder = toArray(preset.higherOrder);

  return {
    ...state,
    pupilDiameter: preset.pupilDiameter,
    sphere: preset.sphere,
    cylinder: preset.cylinder,
    axis: preset.axis,
    wavefrontGlasses: false,
    measuredDiameter: REFERENCE_PUPIL_DIAMETER,
    higherOrder,
    selectedMode: strongestMode(higherOrder),
    preset: name,
  };
}

/**
 * The editable mode with the largest coefficient, so the slider starts there.
 * With none at all, vertical coma: the most common higher-order mode in the eye.
 */
function strongestMode(higherOrder: readonly number[]): number {
  let best = osaIndex(3, -1);
  for (const j of EDITABLE_MODES) {
    if (Math.abs(higherOrder[j]!) > Math.abs(higherOrder[best]!)) best = j;
  }
  return best;
}

/* -------------------------------------------------------------------------- */
/* Reducer                                                                    */
/* -------------------------------------------------------------------------- */

const BLANK: EyeState = {
  pupilDiameter: 4,
  sphere: 0,
  cylinder: 0,
  axis: 180,
  wavefrontGlasses: false,
  age: 30,
  measuredDiameter: REFERENCE_PUPIL_DIAMETER,
  higherOrder: new Array<number>(modeCount(MAX_ORDER)).fill(0),
  selectedMode: osaIndex(3, -1),
  preset: null,
  glasses: false,
  target: 'Chart',
  zoom: 1,
  light: DEFAULT_LIGHT,
  detail: 'simple',
  display: 'rays',
};

/** The page opens on a perfect eye, so every change made is visible against it. */
export const INITIAL_PRESET: PresetName = 'Perfect';

export const initialEyeState: EyeState = applyPreset(BLANK, INITIAL_PRESET);

/**
 * Returns the next state. Never mutates `state`: React decides whether to
 * redraw by comparing the old and new objects, so an in-place change would go
 * unnoticed.
 */
export function eyeReducer(state: EyeState, action: EyeAction): EyeState {
  switch (action.type) {
    case 'setPupil':
      return { ...state, pupilDiameter: action.value, preset: null };
    case 'setSphere':
      return { ...state, sphere: action.value, preset: null };
    case 'setCylinder':
      return { ...state, cylinder: action.value, preset: null };
    case 'setAxis':
      return { ...state, axis: action.value, preset: null };
    case 'setAge':
      return { ...state, age: action.value };
    case 'setHigherOrder': {
      if (!EDITABLE_MODES.includes(action.j)) return state;
      const higherOrder = state.higherOrder.slice();
      higherOrder[action.j] = action.value;
      return { ...state, higherOrder, preset: null };
    }
    case 'selectMode':
      return EDITABLE_MODES.includes(action.j) ? { ...state, selectedMode: action.j } : state;
    case 'applyPreset':
      return applyPreset(state, action.name);
    case 'setEye': {
      // The sliders use the minus-cylinder form.
      const rx = toNegativeCylinder({
        sphere: diopters(action.sphere),
        cylinder: diopters(action.cylinder),
        axis: deg(action.axis),
      });
      const higherOrder = toArray(action.higherOrder);
      return {
        ...state,
        ...rx,
        wavefrontGlasses: action.wavefrontGlasses ?? false,
        // Start at the exam's own pupil, where the result can be compared with it.
        pupilDiameter: action.measuredDiameter,
        measuredDiameter: action.measuredDiameter,
        higherOrder,
        selectedMode: strongestMode(higherOrder),
        preset: null,
      };
    }
    case 'reset':
      // The eye and the lamp go back to the start; the chosen target, zoom, glasses, level
      // of detail and display are viewing preferences, not part of the eye.
      return { ...applyPreset(state, INITIAL_PRESET), light: DEFAULT_LIGHT };
    case 'setTarget':
      return { ...state, target: action.target };
    case 'setZoom':
      return { ...state, zoom: action.zoom };
    case 'setLight':
      return { ...state, light: { ...state.light, ...action.light } };
    case 'setGlasses':
      return { ...state, glasses: action.glasses };
    case 'setDetail':
      return { ...state, detail: action.detail };
    case 'setDisplay':
      return { ...state, display: action.display };
  }
}

/* -------------------------------------------------------------------------- */
/* From state to physics                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Dioptres of far-sightedness an eye can focus away in comfort: half of its
 * amplitude of accommodation, which Hofstetter's formula puts at 18.5 - 0.3 age.
 */
export function focusingReserve(age: number): number {
  return Math.max(0, (18.5 - 0.3 * age) / 2);
}

/** The eye with its prescription cancelled, if it wears glasses. */
function withGlasses(state: EyeState): EyeState {
  return state.glasses ? { ...state, sphere: 0, cylinder: 0 } : state;
}

/** Dioptres the eye is focusing away now. It can only add power, so it never helps a myope. */
export function accommodation(state: EyeState): number {
  // It focuses the centre of the pupil, where the prescription is defined.
  const { sphere, cylinder } = refractionOver(eyeCoefficients(withGlasses(state)), mm(CLINIC_PUPIL_DIAMETER / 2));
  const farSighted = sphere + cylinder / 2;
  return Math.min(Math.max(0, farSighted), focusingReserve(state.age));
}

/**
 * The coefficients actually seen through: the prescription, unless glasses
 * correct it, and the higher orders, less what the eye focuses away by itself.
 */
export function viewedCoefficients(state: EyeState): CoefficientSet {
  return withAddedRefraction(eyeCoefficients(withGlasses(state)), {
    sphere: diopters(-accommodation(state)),
    cylinder: diopters(0),
    axis: deg(180),
  });
}

/** The higher-order coefficients as measured. */
function measuredHigherOrder(state: EyeState): CoefficientSet {
  let measured = createCoefficientSet(MAX_ORDER, mm(state.measuredDiameter / 2));
  for (const j of EDITABLE_MODES) {
    const value = state.higherOrder[j]!;
    if (value !== 0) measured = withCoefficient(measured, j, um(value));
  }
  return measured;
}

/**
 * The second-order error the higher-order terms induce over the pupil the
 * prescription refers to, expressed as a prescription.
 *
 * Rescaling to a smaller pupil hands part of spherical aberration over to
 * defocus, and part of secondary astigmatism over to astigmatism. A refraction
 * done at that pupil would absorb exactly this amount, so it is the eye's zero.
 */
export function inducedRefraction(state: EyeState): SpheroCylinder {
  const radius = mm((state.wavefrontGlasses ? WAVEFRONT_GLASSES_DIAMETER : CLINIC_PUPIL_DIAMETER) / 2);
  return refractionOver(measuredHigherOrder(state), radius);
}

/** The sphere and cylinder that fit a wavefront over its central `radius`. */
export function refractionOver(set: CoefficientSet, radius: Millimeters): SpheroCylinder {
  const fitted = scaleCoefficients(set, radius);
  return zernikeToRefraction(
    {
      obliqueAstigmatism: um(fitted.coefficients[osaIndex(2, -2)]!),
      defocus: um(fitted.coefficients[osaIndex(2, 0)]!),
      verticalAstigmatism: um(fitted.coefficients[osaIndex(2, 2)]!),
    },
    radius,
  );
}

/**
 * The Zernike coefficients of the eye over the simulated pupil.
 *
 * Three contributions: the measured higher orders rescaled to the pupil, the
 * prescription, and the correction that makes the prescription mean what it
 * means clinically — refractive error at the clinic pupil. Adding rather than
 * overwriting keeps the defocus that spherical aberration induces as the
 * pupil changes, which is what makes the Night preset myopic.
 */
export function eyeCoefficients(state: EyeState): CoefficientSet {
  const rescaled = scaleCoefficients(measuredHigherOrder(state), mm(state.pupilDiameter / 2));

  const induced = inducedRefraction(state);
  const zeroed = withAddedRefraction(rescaled, {
    // Negating sphere and cylinder at the same axis negates the power vector.
    sphere: diopters(-induced.sphere),
    cylinder: diopters(-induced.cylinder),
    axis: induced.axis,
  });

  const set = withAddedRefraction(zeroed, {
    sphere: diopters(state.sphere),
    cylinder: diopters(state.cylinder),
    axis: deg(state.axis),
  });
  // Rescaling coma induces tilt. It only displaces the image, and an eye turns
  // to look at its target, so it is neither shown nor counted as error.
  set.coefficients.fill(0, 1, 3);
  return set;
}
