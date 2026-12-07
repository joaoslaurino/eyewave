import { describe, it, expect } from 'vitest';
import { fromSizeAndAngle, parseExam, withTypicalLens } from '../src/app/state/exam';
import { osaIndex, zernikeByIndex } from '../src/core/zernike';

describe('size @ angle', () => {
  it('keeps the size and dips lowest at the rim at the printed angle', () => {
    for (const [n, m, angle] of [[3, 1, 250], [3, 3, 40], [4, 2, 100], [6, 4, 70]] as const) {
      const terms = Object.entries(fromSizeAndAngle(n, m, 0.5, angle));
      expect(Math.hypot(...terms.map(([, c]) => c))).toBeCloseTo(0.5, 12);
      const rim = (degrees: number) =>
        terms.reduce((sum, [j, c]) => sum + c * zernikeByIndex(Number(j), 1, (degrees * Math.PI) / 180), 0);
      for (let d = 0; d < 360; d += 5) expect(rim(d)).toBeGreaterThanOrEqual(rim(angle) - 1e-12);
    }
    expect(fromSizeAndAngle(4, 0, 0.3, 0)).toEqual({ [osaIndex(4, 0)]: 0.3 });
  });
});

describe('a report of the cornea alone', () => {
  it('gains a typical lens, scaled to the exam pupil, in spherical aberration only', () => {
    const spherical = osaIndex(4, 0);
    const eye = withTypicalLens({ [spherical]: 0.27, 7: 0.2 }, 6);
    expect(eye[spherical]).toBeCloseTo(0.13, 12);
    expect(eye[7]).toBe(0.2);
    expect(withTypicalLens({}, 3)[spherical]).toBeCloseTo(-0.14 / 16, 12);
  });
});

describe('exam files', () => {
  it('reads both ways of writing terms, comments and decimal commas', () => {
    const exam = parseExam('﻿# right eye\r\npupil: 5,5\r\nsphere: -1.25\ncylinder: -0.5 # minus\naxis: 10\nZ(3, -1): -0,2\n3,3: 0.1 @ 30\n4,0: 0.3\n');
    expect(exam).toMatchObject({ measuredDiameter: 5.5, sphere: -1.25, cylinder: -0.5, axis: 10 });
    expect(exam.higherOrder).toEqual({ [osaIndex(3, -1)]: -0.2, [osaIndex(4, 0)]: 0.3, ...fromSizeAndAngle(3, 3, 0.1, 30) });
  });

  it('fills the form as the file was written', () => {
    const angles = parseExam('pupil: 6\nsphere: -1\ncornea only: yes\n3,1: 0.2 @ 90\n4,0: 0.3').form;
    expect(angles).toMatchObject({ angles: true, cornea: true });
    expect(angles.values).toMatchObject({ measuredDiameter: 6, sphere: -1, 's3-1': 0.2, 'a3-1': 90, 's4-0': 0.3 });
    const mixed = parseExam('pupil: 6\n3,1: 0.2 @ 270\n5,-1: -0.1').form;
    expect(mixed).toMatchObject({ angles: false, values: { c7: 0.2, c17: -0.1 } });
  });

  it('adds the lens to a cornea-only exam', () => {
    expect(parseExam('pupil: 6\ncornea only: yes\n4,0: 0.27').higherOrder[osaIndex(4, 0)]).toBeCloseTo(0.13, 12);
  });

  it('refuses what it cannot read, naming the line', () => {
    for (const [bad, message] of [
      ['sphere: -1', /pupil/],
      ['pupil: 6\nhello', /Line 2/],
      ['pupil: 60', /from 2 to 8/],
      ['pupil: 6\nsphere:', /number/],
      ['pupil: 6\n2,0: 1', /orders 3 to 6/],
      ['pupil: 6\n3,2: 1', /orders 3 to 6/],
      ['pupil: 6\n4,0: 1 @ 20', /angle/],
      ['pupil: 6\n3,1: 1 @ 20\n3,-1: 1', /already given/],
      ['pupil: 6\npupil: 5', /already given/],
    ] as const) {
      expect(() => parseExam(bad)).toThrow(message);
    }
  });
});
