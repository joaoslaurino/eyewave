import { describe, it, expect } from 'vitest';
import {
  Simulator,
  energyOutside,
  SAMPLE_ANGLE,
  CHART_LINES,
  CHART_SAMPLE_ANGLE,
  CHART_VIEW_SAMPLES,
  LETTER_HEIGHT,
  SIMULATION_SIZE,
  VIEW_SAMPLES,
} from '../src/app/simulation';
import {
  eyeCoefficients,
  eyeReducer,
  initialEyeState,
  TARGETS,
  viewedCoefficients,
  type EyeState,
} from '../src/app/state/eye';
import { LETTER_E_AREA } from '../src/core/optotype';
import { createCoefficientSet } from '../src/core/wavefront';
import { mm } from '../src/core/units';

// Loops, not Math.max(...values): spreading a large image overflows the stack.
const sum = (values: Float64Array) => values.reduce((a, b) => a + b, 0);
const max = (values: Float64Array) => values.reduce((a, b) => (b > a ? b : a), -Infinity);
const min = (values: Float64Array) => values.reduce((a, b) => (b < a ? b : a), Infinity);

const simulator = new Simulator();

function perfectEye(pupil: number) {
  return createCoefficientSet(4, mm(pupil / 2));
}

function eye(...actions: Parameters<typeof eyeReducer>[1][]): EyeState {
  return actions.reduce(eyeReducer, initialEyeState);
}

const normal = eye({ type: 'applyPreset', name: 'Normal' });

/** A synthetic, strongly aberrated eye over 6 mm. */
const strongCone = eye(
  { type: 'setPupil', value: 6 },
  { type: 'setHigherOrder', j: 7, value: 0.8 },
  { type: 'setHigherOrder', j: 12, value: 0.6 },
);

describe('layout', () => {
  it('shows 48′ at ×1, as an aberrometer shows about an hour of arc', () => {
    const result = simulator.run('20/20', perfectEye(3));
    expect(result.strehl).toBeCloseTo(1, 10);
    expect(result.outOfRange).toBe(false);
    expect(result.view).toBe(VIEW_SAMPLES);
    expect(result.viewField).toBeCloseTo(48, 12);
  });

  it('zooms by showing a smaller central window', () => {
    expect(simulator.run('20/20', perfectEye(3), 'rays', 2).viewField).toBeCloseTo(24, 12);
    expect(simulator.run('20/20', perfectEye(3), 'rays', 4).viewField).toBeCloseTo(12, 12);
  });

  it('draws the chart at a coarser scale, always as rays, with its lines listed', () => {
    const result = simulator.run('Chart', perfectEye(4), 'optical');
    expect(result.display).toBe('rays');
    expect(result.viewField).toBeCloseTo(113.6, 9);
    expect(result.chartLines!.map((l) => l.snellen)).toEqual(CHART_LINES);
  });
});

describe('optical image', () => {
  it('dims even a perfect eye\'s strokes by diffraction', () => {
    // At 3 mm the Airy radius is 0.78′, close to the 1′ stroke: the stroke core
    // loses about a tenth of its light. At 6 mm the Airy disc is half the size.
    const small = max(simulator.run('20/20', perfectEye(3), 'optical').eye);
    const large = max(simulator.run('20/20', perfectEye(6), 'optical').eye);
    expect(small).toBeGreaterThan(0.85);
    expect(small).toBeLessThan(0.95);
    expect(large).toBeGreaterThan(small);
  });

  it('keeps nearly all of the letter light in view, within black and white', () => {
    const result = simulator.run('20/20', eyeCoefficients(normal), 'optical');
    const unit = 1 / SAMPLE_ANGLE; // samples per letter unit of a 5′ letter
    const fraction = sum(result.eye) / (LETTER_E_AREA * unit ** 2);
    expect(fraction).toBeGreaterThan(0.98);
    expect(fraction).toBeLessThanOrEqual(1 + 1e-9);
    expect(min(result.eye)).toBeGreaterThan(-1e-9);
    expect(max(result.eye)).toBeLessThan(1 + 1e-9);
  });

  it('shows a point peaking at 1 for a perfect eye and at the Strehl ratio otherwise', () => {
    expect(max(simulator.run('Point', perfectEye(4), 'optical').eye)).toBeCloseTo(1, 10);
    const result = simulator.run('Point', eyeCoefficients(normal), 'optical');
    expect(result.strehl).toBeLessThan(1);
    expect(max(result.eye)).toBeCloseTo(result.strehl, 10);
    expect(max(result.perfect)).toBeCloseTo(1, 10);
  });

  it('flags a strong defocus at a large pupil as out of range', () => {
    const state = eye({ type: 'setPupil', value: 8 }, { type: 'setSphere', value: -4 });
    const result = simulator.run('20/20', eyeCoefficients(state), 'optical');
    expect(result.aliased).toBe(true);
    expect(result.outOfRange).toBe(true);
  });
});

describe('rays, the default', () => {
  it('shows a perfect eye\'s letter and chart exactly', () => {
    for (const target of ['20/20', 'Chart'] as const) {
      const result = simulator.run(target, perfectEye(4));
      expect(max(result.eye)).toBeCloseTo(1, 9);
      expect(min(result.eye)).toBeGreaterThan(-1e-9);
      for (let i = 0; i < result.eye.length; i += 97) {
        expect(result.eye[i]!).toBeCloseTo(result.perfect[i]!, 12);
      }
    }
  });

  it('opens on an eye whose image is exactly the perfect one', () => {
    const result = simulator.run(initialEyeState.target, viewedCoefficients(initialEyeState));
    expect(result.strehl).toBeCloseTo(1, 12);
    for (let i = 0; i < result.eye.length; i += 31) {
      expect(result.eye[i]!).toBeCloseTo(result.perfect[i]!, 12);
    }
  });

  it('blurs a myope without glasses and clears the letter with them', () => {
    const myopia = eye({ type: 'applyPreset', name: 'Myopia' });
    const without = simulator.run('20/20', viewedCoefficients(myopia));
    const withGlasses = simulator.run(
      '20/20',
      viewedCoefficients(eyeReducer(myopia, { type: 'setGlasses', glasses: true })),
    );
    // With glasses only a normal eye's small higher orders remain, which soften
    // a 1′ stroke a little: this eye reads 20/20 comfortably.
    expect(max(without.eye)).toBeLessThan(0.5);
    expect(max(withGlasses.eye)).toBeGreaterThan(0.8);
  });

  it('shows a strong defocus, which wave optics cannot, as a faint smear', () => {
    const state = eye({ type: 'setPupil', value: 6 }, { type: 'setSphere', value: -4 });
    const result = simulator.run('20/20', eyeCoefficients(state));
    expect(result.outOfRange).toBe(false);
    expect(max(result.eye)).toBeLessThan(0.2);
  });

  it('shows a strongly aberrated eye over 8 mm on every target, with nothing wrapped round the grid', () => {
    for (const glasses of [false, true]) {
      const actions = [{ type: 'setPupil', value: 8 }, { type: 'setGlasses', glasses }] as const;
      for (const target of TARGETS) {
        const state = actions.reduce<EyeState>(eyeReducer, strongCone);
        expect(simulator.run(target, viewedCoefficients(state)).outOfRange).toBe(false);
      }
    }
    // What guarantees it: view and scene together fit the grid.
    const chart = simulator.run('Chart', perfectEye(4)).chartLines!;
    const top = chart[0]!.centreY + chart[0]!.letterHeight / 2;
    expect(CHART_VIEW_SAMPLES + (2 * Math.max(top, 45)) / CHART_SAMPLE_ANGLE).toBeLessThanOrEqual(SIMULATION_SIZE);
    expect(VIEW_SAMPLES + LETTER_HEIGHT['20/100'] / SAMPLE_ANGLE).toBeLessThanOrEqual(SIMULATION_SIZE);
  });

  it('fits the largest letter with room for an ordinary eye\'s blur', () => {
    const result = simulator.run('20/100', eyeCoefficients(normal));
    expect(result.outOfRange).toBe(false);
  });
});

describe('a lamp at night', () => {
  const run = (distance: number, brightness = 1, starburst = 0, set = perfectEye(6)) =>
    simulator.run('Light', set, 'rays', 1, { distance, brightness, starburst, spikes: 20 });

  it('shrinks with distance as a 15 cm lamp does', () => {
    for (const distance of [10, 50]) {
      const radius = ((0.15 / 2 / distance) * 180 * 60) / Math.PI / CHART_SAMPLE_ANGLE;
      expect(sum(run(distance).eye) / (Math.PI * radius ** 2)).toBeCloseTo(1, 1);
    }
  });

  it('moves light into the starburst without adding any, and only for this eye', () => {
    const plain = run(50);
    const spiky = run(50, 1, 0.3);
    expect(sum(spiky.eye) / sum(plain.eye)).toBeCloseTo(1, 5); // the spikes' tips just leave the view
    expect(max(spiky.eye)).toBeLessThan(0.9); // above 0.7, as the spikes start on the lamp itself
    expect(max(spiky.perfect)).toBeCloseTo(1, 9);
    expect(max(run(50, 8).perfect)).toBeCloseTo(8, 8);
  });
});

describe('waves, compensated', () => {
  it('shows a perfect eye\'s 20/20 letter nearly sharp, sharper than the optical image', () => {
    for (const pupil of [4, 6]) {
      const perceived = simulator.run('20/20', perfectEye(pupil), 'waves').eye;
      const optical = simulator.run('20/20', perfectEye(pupil), 'optical').eye;
      expect(max(perceived)).toBeGreaterThan(0.95);
      expect(max(perceived)).toBeLessThan(1.02);
      expect(min(perceived)).toBeGreaterThan(-0.01);
      expect(max(perceived)).toBeGreaterThan(max(optical));
    }
  });

  it('scales a point so a perfect eye peaks at 1', () => {
    expect(max(simulator.run('Point', perfectEye(4), 'waves').eye)).toBeCloseTo(1, 10);
  });
});

describe('energy outside a box', () => {
  it('measures what lies beyond the given distance from the centre', () => {
    const size = 8;
    const kernel = new Float64Array(size * size);
    kernel[4 * size + 4] = 0.5; // centre
    kernel[4 * size + 7] = 0.5; // three samples to the right
    expect(energyOutside(kernel, size, 2)).toBeCloseTo(0.5, 12);
    expect(energyOutside(kernel, size, 3)).toBeCloseTo(0, 12);
  });
});
