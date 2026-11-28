/**
 * The state of the simulated eye, and every way the interface can change it.
 *
 * Pure TypeScript, with no React in it: the reducer takes a state and an action
 * and returns the next state, so the whole behaviour of the controls can be
 * tested without rendering anything. React only calls it. See docs/interface.md.
 */

import { modeCount, osaIndex } from '../../core/zernike';
import { deg, diopters, mm, um } from '../../core/units';
import {
  createCoefficientSet,
  withAddedRefraction,
  withCoefficient,
  type CoefficientSet,
} from '../../core/wavefront';
import { scaleCoefficients } from '../../core/pupilScaling';
import { zernikeToRefraction, type SpheroCylinder } from '../../core/refraction';

export const MAX_ORDER = 4;

/**
 * Higher-order coefficients are held over this pupil, the way an aberrometer
 * reports them, and rescaled to the pupil being simulated. 6 mm is the
 * diameter population studies standardise on.
 */
export const REFERENCE_PUPIL_DIAMETER = 6;

/**
 * The prescription is defined at this pupil, a typical one in a lit consulting
 * room. An eye with no prescription is exactly in focus here; at a larger pupil
 * its spherical aberration then makes it myopic, which is night myopia.
 */
export const CLINIC_PUPIL_DIAMETER = 4;

/** Modes the "beyond glasses" panel edits: all of third and fourth order. */
export const EDITABLE_MODES: readonly number[] = Array.from(
  { length: modeCount(MAX_ORDER) - modeCount(2) },
  (_, k) => modeCount(2) + k,
);

export const PRESET_NAMES = ['Normal', 'Myopia', 'Astigmatism', 'Keratoconus', 'Night'] as const;
export type PresetName = (typeof PRESET_NAMES)[number];

export const TARGETS = ['20/20', '20/40', '20/100', 'Point'] as const;
export type Target = (typeof TARGETS)[number];

export type Detail = 'simple' | 'advanced';

export interface EyeState {
  /** Pupil diameter being simulated, mm. */
  readonly pupilDiameter: number;
  /** Prescription in minus-cylinder form: D, D, degrees. */
  readonly sphere: number;
  readonly cylinder: number;
  readonly axis: number;
  /** Zernike coefficients in µm over the reference pupil, by OSA index. */
  readonly higherOrder: readonly number[];
  /** Mode the single higher-order slider currently edits. */
  readonly selectedMode: number;
  /** The preset the eye still matches, or null once anything is edited. */
  readonly preset: PresetName | null;
  readonly target: Target;
  readonly detail: Detail;
}

export type EyeAction =
  | { readonly type: 'setPupil'; readonly value: number }
  | { readonly type: 'setSphere'; readonly value: number }
  | { readonly type: 'setCylinder'; readonly value: number }
  | { readonly type: 'setAxis'; readonly value: number }
  | { readonly type: 'setHigherOrder'; readonly j: number; readonly value: number }
  | { readonly type: 'selectMode'; readonly j: number }
  | { readonly type: 'applyPreset'; readonly name: PresetName }
  | { readonly type: 'setTarget'; readonly target: Target }
  | { readonly type: 'setDetail'; readonly detail: Detail };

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
    // ILLUSTRATIVE, pending a verified source: keratoconus is dominated by
    // vertical coma an order of magnitude above normal. The sign and size used
    // here have not yet been checked against a published ocular data set.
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

function applyPreset(state: EyeState, name: PresetName): EyeState {
  const preset = PRESETS[name];
  const higherOrder = new Array<number>(modeCount(MAX_ORDER)).fill(0);
  for (const [j, value] of Object.entries(preset.higherOrder)) higherOrder[Number(j)] = value;

  return {
    ...state,
    pupilDiameter: preset.pupilDiameter,
    sphere: preset.sphere,
    cylinder: preset.cylinder,
    axis: preset.axis,
    higherOrder,
    selectedMode: strongestMode(higherOrder),
    preset: name,
  };
}

/** The editable mode with the largest coefficient, so the slider starts there. */
function strongestMode(higherOrder: readonly number[]): number {
  let best = EDITABLE_MODES[0]!;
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
  higherOrder: new Array<number>(modeCount(MAX_ORDER)).fill(0),
  selectedMode: osaIndex(3, -1),
  preset: null,
  target: '20/20',
  detail: 'simple',
};

export const initialEyeState: EyeState = applyPreset(BLANK, 'Normal');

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
    case 'setTarget':
      return { ...state, target: action.target };
    case 'setDetail':
      return { ...state, detail: action.detail };
  }
}

/* -------------------------------------------------------------------------- */
/* From state to physics                                                      */
/* -------------------------------------------------------------------------- */

/** The higher-order coefficients as measured, over the reference pupil. */
function measuredHigherOrder(state: EyeState): CoefficientSet {
  let measured = createCoefficientSet(MAX_ORDER, mm(REFERENCE_PUPIL_DIAMETER / 2));
  for (const j of EDITABLE_MODES) {
    const value = state.higherOrder[j]!;
    if (value !== 0) measured = withCoefficient(measured, j, um(value));
  }
  return measured;
}

/**
 * The second-order error the higher-order terms induce at the clinic pupil,
 * expressed as a prescription.
 *
 * Rescaling to a smaller pupil hands part of spherical aberration over to
 * defocus, and part of secondary astigmatism over to astigmatism. A refraction
 * done at that pupil would absorb exactly this amount, so it is the eye's zero.
 */
export function inducedRefraction(state: EyeState): SpheroCylinder {
  const atClinic = scaleCoefficients(measuredHigherOrder(state), mm(CLINIC_PUPIL_DIAMETER / 2));
  return zernikeToRefraction(
    {
      obliqueAstigmatism: um(atClinic.coefficients[osaIndex(2, -2)]!),
      defocus: um(atClinic.coefficients[osaIndex(2, 0)]!),
      verticalAstigmatism: um(atClinic.coefficients[osaIndex(2, 2)]!),
    },
    mm(CLINIC_PUPIL_DIAMETER / 2),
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

  return withAddedRefraction(zeroed, {
    sphere: diopters(state.sphere),
    cylinder: diopters(state.cylinder),
    axis: deg(state.axis),
  });
}
