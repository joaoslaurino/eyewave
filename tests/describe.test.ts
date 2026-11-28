import { describe, it, expect } from 'vitest';
import { describeFocus, describeHigherOrder, summarise } from '../src/app/describe';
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
    expect(describeFocus(summarise(eyeWith(0)))).toBe('At this pupil the eye is in focus.');
  });
});

describe('plain-language higher order', () => {
  it('says glasses suffice when there is almost nothing beyond them', () => {
    expect(describeHigherOrder(summarise(eyeWith(-1)))).toContain('almost all');
  });

  it('gives the uncorrectable share of the total by variance', () => {
    // 0.3 µm of coma with 0.4 µm of defocus: total 0.5 µm, coma share 36 %.
    let set = withCoefficient(createCoefficientSet(4, pupil), osaIndex(3, -1), um(0.3));
    set = withCoefficient(set, osaIndex(2, 0), um(0.4));
    const text = describeHigherOrder(summarise(set));
    expect(text).toContain('0.30 µm');
    expect(text).toContain('36%');
  });
});
