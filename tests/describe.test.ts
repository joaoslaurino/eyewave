import { describe, it, expect } from 'vitest';
import {
  describeFocus,
  describeHigherOrder,
  describeSharpness,
  summarise,
} from '../src/app/describe';
import { eyeReducer, initialEyeState, viewedCoefficients } from '../src/app/state/eye';
import { createCoefficientSet, withCoefficient, withRefraction } from '../src/core/wavefront';
import { deg, diopters, mm, um } from '../src/core/units';
import { osaIndex } from '../src/core/zernike';

const pupil = mm(2);

function eyeWith(sphere: number, cylinder = 0, axis = 180) {
  return withRefraction(createCoefficientSet(4, pupil), {
    sphere: diopters(sphere),
    cylinder: diopters(cylinder),
    axis: deg(axis),
  });
}

describe('plain-language focus', () => {
  it('calls a minus prescription myopia, focused in front of the retina', () => {
    const text = describeFocus(summarise(eyeWith(-2)));
    expect(text).toContain('in front of the retina');
    expect(text).toContain('−2.00 D of myopia');
  });

  it('calls a plus prescription hyperopia, focused behind the retina', () => {
    expect(describeFocus(summarise(eyeWith(1.5)))).toContain('+1.50 D of hyperopia');
  });

  it('reports astigmatism with its axis, and a perfect eye as in focus', () => {
    expect(describeFocus(summarise(eyeWith(0, -1, 90)))).toContain('1.00 D of astigmatism at 90°');
    expect(describeFocus(summarise(eyeWith(0)))).toBe('This eye is in focus.');
  });
});

describe('a wide pupil', () => {
  it('is not called myopic for spherical aberration alone', () => {
    const night = viewedCoefficients(eyeReducer(initialEyeState, { type: 'applyPreset', name: 'Night' }));
    expect(describeFocus(summarise(night))).toBe('This eye is in focus.');
  });
});

describe('plain-language sharpness', () => {
  it('calls a Strehl ratio of 0.8 or more diffraction-limited', () => {
    expect(describeSharpness(0.83, true)).toContain('as sharp as its pupil allows');
    expect(describeSharpness(0.83, true)).toContain('83%');
  });

  it('gives the peak brightness as a percentage otherwise', () => {
    expect(describeSharpness(0.214, true)).toBe(
      "The sharpest point of this eye's image is 21% as bright as a perfect eye's.",
    );
  });

  it('says so instead of quoting a number it cannot measure', () => {
    expect(describeSharpness(0.5, false)).toContain('too far away for the sharpness figure');
  });
});

describe('plain-language higher order', () => {
  it('says glasses suffice when there is almost nothing beyond them', () => {
    expect(describeHigherOrder(summarise(eyeWith(-1)))).toContain('almost all');
  });

  it('gives the error glasses leave, whatever the prescription', () => {
    let set = withCoefficient(createCoefficientSet(4, pupil), osaIndex(3, -1), um(0.3));
    set = withCoefficient(set, osaIndex(2, 0), um(0.4));
    expect(describeHigherOrder(summarise(set))).toContain('0.30 µm');
  });
});
