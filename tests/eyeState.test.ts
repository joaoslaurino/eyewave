import { describe, it, expect } from 'vitest';
import {
  eyeReducer,
  eyeCoefficients,
  initialEyeState,
  EDITABLE_MODES,
  PRESETS,
  PRESET_NAMES,
  REFERENCE_PUPIL_DIAMETER,
  CLINIC_PUPIL_DIAMETER,
  accommodation,
  effectiveDisplay,
  refractionOver,
  viewedCoefficients,
  DEFAULT_DISPLAY,
  type EyeState,
} from '../src/app/state/eye';
import { modeCount, osaIndex } from '../src/core/zernike';
import { zernikeToRefraction } from '../src/core/refraction';
import { higherOrderRms, rmsFromCoefficients } from '../src/core/wavefront';
import { mm, um } from '../src/core/units';

const defocus = osaIndex(2, 0);
const coma = osaIndex(3, -1);
const spherical = osaIndex(4, 0);

function apply(state: EyeState, ...actions: Parameters<typeof eyeReducer>[1][]): EyeState {
  return actions.reduce(eyeReducer, state);
}

const normal = eyeReducer(initialEyeState, { type: 'applyPreset', name: 'Normal' });

describe('initial state', () => {
  it('starts from a perfect eye: no prescription and no higher-order aberration', () => {
    expect(initialEyeState.preset).toBe('Perfect');
    expect(initialEyeState.higherOrder).toHaveLength(modeCount(6));
    expect(initialEyeState.higherOrder.every((c) => c === 0)).toBe(true);
    expect([initialEyeState.sphere, initialEyeState.cylinder]).toEqual([0, 0]);
    expect(Array.from(eyeCoefficients(initialEyeState).coefficients).every((c) => c === 0)).toBe(true);
  });

  it('points the slider at vertical coma when the eye has no higher order at all', () => {
    expect(initialEyeState.selectedMode).toBe(coma);
  });

  it('lets the slider edit exactly the third- to sixth-order modes', () => {
    expect([EDITABLE_MODES[0], EDITABLE_MODES.at(-1), EDITABLE_MODES.length]).toEqual([6, 27, 22]);
  });
});

describe('reducer', () => {
  it('never mutates the previous state', () => {
    const before = initialEyeState;
    const frozen = structuredClone(before);
    apply(before, { type: 'setPupil', value: 7 }, { type: 'setHigherOrder', j: coma, value: 0.5 });
    expect(before).toEqual(frozen);
  });

  it('forgets the preset as soon as anything optical is edited', () => {
    expect(eyeReducer(initialEyeState, { type: 'setSphere', value: -1 }).preset).toBeNull();
    expect(eyeReducer(initialEyeState, { type: 'setHigherOrder', j: coma, value: 0 }).preset).toBeNull();
  });

  it('resets the eye to perfect, and the lamp, but keeps the viewing preferences', () => {
    const edited = apply(
      normal,
      { type: 'setTarget', target: '20/40' },
      { type: 'setDetail', detail: 'advanced' },
      { type: 'setSphere', value: -3 },
      { type: 'setPupil', value: 6 },
      { type: 'setLight', light: { distance: 160, ripple: { amplitude: 0.06, lines: 30 } } },
    );
    const reset = eyeReducer(edited, { type: 'reset' });
    expect(reset).toEqual({ ...initialEyeState, target: '20/40', detail: 'advanced' });
  });

  it('uses the default display in Simple whatever was chosen in Advanced', () => {
    const optical = apply(
      initialEyeState,
      { type: 'setDetail', detail: 'advanced' },
      { type: 'setDisplay', display: 'optical' },
    );
    expect(effectiveDisplay(optical)).toBe('optical');
    expect(effectiveDisplay(eyeReducer(optical, { type: 'setDetail', detail: 'simple' }))).toBe(
      DEFAULT_DISPLAY,
    );
    expect(effectiveDisplay(initialEyeState)).toBe('rays');
  });

  it('keeps the chosen display through a reset', () => {
    const optical = apply(normal, { type: 'setDisplay', display: 'optical' });
    expect(eyeReducer(optical, { type: 'reset' }).display).toBe('optical');
  });

  it('keeps the preset when only the view changes', () => {
    const state = apply(
      normal,
      { type: 'setTarget', target: 'Point' },
      { type: 'setDetail', detail: 'advanced' },
      { type: 'selectMode', j: 9 },
    );
    expect(state.preset).toBe('Normal');
    expect(state.target).toBe('Point');
    expect(state.selectedMode).toBe(9);
  });

  it('ignores attempts to edit or select a mode outside the panel', () => {
    // Defocus belongs to the prescription sliders, not to the pyramid.
    expect(eyeReducer(initialEyeState, { type: 'setHigherOrder', j: defocus, value: 1 })).toBe(
      initialEyeState,
    );
    expect(eyeReducer(initialEyeState, { type: 'selectMode', j: 2 })).toBe(initialEyeState);
  });

  it('applies every preset exactly and points the slider at its strongest mode', () => {
    for (const name of PRESET_NAMES) {
      const state = eyeReducer({ ...initialEyeState, sphere: 5 }, { type: 'applyPreset', name });
      const preset = PRESETS[name];
      expect(state.preset).toBe(name);
      expect(state.sphere).toBe(preset.sphere);
      expect(state.pupilDiameter).toBe(preset.pupilDiameter);
      for (const j of EDITABLE_MODES) {
        expect(state.higherOrder[j]).toBe(preset.higherOrder[j] ?? 0);
      }
      const largest = Math.max(...EDITABLE_MODES.map((j) => Math.abs(state.higherOrder[j]!)));
      expect(Math.abs(state.higherOrder[state.selectedMode]!)).toBe(largest);
    }
  });
});

describe('from state to coefficients', () => {
  it('returns the measured coefficients unchanged at the reference pupil', () => {
    const state = apply(initialEyeState, { type: 'setPupil', value: REFERENCE_PUPIL_DIAMETER });
    const set = eyeCoefficients(state);
    expect(set.pupilRadius).toBe(REFERENCE_PUPIL_DIAMETER / 2);
    for (const j of EDITABLE_MODES) {
      expect(set.coefficients[j]!).toBeCloseTo(state.higherOrder[j]!, 12);
    }
  });

  function effectiveRx(state: EyeState) {
    const set = eyeCoefficients(state);
    return zernikeToRefraction(
      {
        obliqueAstigmatism: um(set.coefficients[osaIndex(2, -2)]!),
        defocus: um(set.coefficients[defocus]!),
        verticalAstigmatism: um(set.coefficients[osaIndex(2, 2)]!),
      },
      mm(state.pupilDiameter / 2),
    );
  }

  it('means clinical refraction: exactly the dialled value at the clinic pupil', () => {
    // Spherical and secondary astigmatism both induce second-order terms; at
    // the clinic pupil the prescription must absorb them and read true.
    const state = apply(
      normal,
      { type: 'setHigherOrder', j: osaIndex(4, 2), value: 0.2 },
      { type: 'setPupil', value: CLINIC_PUPIL_DIAMETER },
      { type: 'setSphere', value: -2.5 },
      { type: 'setCylinder', value: -1 },
      { type: 'setAxis', value: 30 },
    );
    const rx = effectiveRx(state);
    expect(rx.sphere).toBeCloseTo(-2.5, 10);
    expect(rx.cylinder).toBeCloseTo(-1, 10);
    expect(rx.axis).toBeCloseTo(30, 8);
  });

  it('puts an eye with no prescription exactly in focus at the clinic pupil', () => {
    // The Normal eye's spherical aberration induces defocus there, which the
    // convention must absorb exactly.
    const set = eyeCoefficients(apply(normal, { type: 'setPupil', value: CLINIC_PUPIL_DIAMETER }));
    for (const m of [-2, 0, 2]) {
      expect(set.coefficients[osaIndex(2, m)]!).toBeCloseTo(0, 12);
    }
  });

  it('takes an exam as printed: any pupil, plus or minus cylinder', () => {
    const exam = { type: 'setEye', measuredDiameter: 5, higherOrder: { [coma]: -0.4, [spherical]: 0.3 } } as const;
    const minus = eyeReducer(normal, { ...exam, sphere: -1, cylinder: -2, axis: 10 });
    const plus = eyeReducer(normal, { ...exam, sphere: -3, cylinder: 2, axis: 100 });
    expect(plus).toEqual(minus);

    // At the exam's own pupil the higher orders are the typed ones, unscaled.
    const { coefficients, pupilRadius } = eyeCoefficients(minus);
    expect(pupilRadius).toBe(2.5);
    expect(coefficients[coma]).toBeCloseTo(-0.4, 12);
    expect(coefficients[spherical]).toBeCloseTo(0.3, 12);
    expect(coefficients[osaIndex(3, -3)]).toBeCloseTo(0, 12); // nothing left from before

    // A preset brings back its own 6 mm.
    expect(eyeReducer(minus, { type: 'reset' }).measuredDiameter).toBe(REFERENCE_PUPIL_DIAMETER);
  });

  it('lets a young far-sighted eye focus, but not an old one, and never a myope', () => {
    const at = (sphere: number, age: number) =>
      apply(initialEyeState, { type: 'setSphere', value: sphere }, { type: 'setAge', value: age });
    const blur = (state: EyeState) => Math.abs(viewedCoefficients(state).coefficients[defocus]!);
    expect(blur(at(2, 20))).toBeCloseTo(0, 12);
    expect(accommodation(at(2, 20))).toBeCloseTo(2, 10);
    expect(blur(at(2, 65))).toBeCloseTo(blur(at(-2, 65)), 12); // nothing left: 2 D is 2 D
    expect(accommodation(at(8, 30))).toBeCloseTo(4.75, 10); // only what it can
    expect(accommodation(at(-2, 10))).toBe(0);
  });

  it('focuses the centre of the pupil, whatever the rim does', () => {
    // Negative spherical aberration makes a wide pupil far-sighted as a whole,
    // but its centre is already in focus, so there is nothing to focus away.
    const eye = apply(initialEyeState, { type: 'setHigherOrder', j: spherical, value: -0.3 }, { type: 'setPupil', value: 6 });
    expect(accommodation(eye)).toBeCloseTo(0, 10);
  });

  it('reads wavefront-based glasses as mostly night myopia', () => {
    // In focus at its centre, this eye would be given these glasses for a 5 mm pupil.
    const aberrations = { [spherical]: 0.4 };
    const centred = { type: 'setEye', sphere: 0, cylinder: 0, axis: 0, measuredDiameter: 6, higherOrder: aberrations } as const;
    const given = refractionOver(eyeCoefficients(eyeReducer(initialEyeState, centred)), mm(2.5));
    expect(given.sphere).toBeLessThan(-0.4);

    const eye = eyeReducer(initialEyeState, { ...centred, sphere: given.sphere, wavefrontGlasses: true });
    const seen = (glasses: boolean) => viewedCoefficients(eyeReducer(eye, { type: 'setGlasses', glasses })).coefficients[defocus]!;
    const inFocus = eyeCoefficients(eyeReducer(initialEyeState, centred)).coefficients[defocus]!;
    expect(seen(false)).toBeCloseTo(inFocus, 10); // without them the centre is in focus
    expect(seen(true)).toBeCloseTo(inFocus, 10); // with them a young eye refocuses
  });

  it('makes the Night preset myopic through spherical aberration alone', () => {
    // No prescription, in focus by day; the larger pupil exposes more of the
    // positive spherical aberration, and the eye becomes short-sighted.
    const night = apply(initialEyeState, { type: 'applyPreset', name: 'Night' });
    expect(night.sphere).toBe(0);
    const rx = effectiveRx(night);
    const sphericalEquivalent = rx.sphere + rx.cylinder / 2;
    expect(sphericalEquivalent).toBeLessThan(-0.1);
  });

  it('does not count the tilt that rescaling coma induces', () => {
    const atClinic = { type: 'setPupil', value: CLINIC_PUPIL_DIAMETER } as const;
    const cone = eyeCoefficients(apply(initialEyeState, { type: 'applyPreset', name: 'Keratoconus' }, atClinic));
    expect(Array.from(cone.coefficients.slice(1, 3))).toEqual([0, 0]);
    expect(rmsFromCoefficients(cone)).toBeCloseTo(higherOrderRms(cone), 12);
  });

  it('has no night myopia without spherical aberration', () => {
    const night = apply(
      initialEyeState,
      { type: 'applyPreset', name: 'Night' },
      { type: 'setHigherOrder', j: spherical, value: 0 },
    );
    const rx = effectiveRx(night);
    expect(rx.sphere + rx.cylinder / 2).toBeCloseTo(0, 12);
  });
});
