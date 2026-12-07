/** Reads eye exams: the two ways reports print coefficients, and exam files. */

import { isValidMode, osaIndex } from '../../core/zernike';

/**
 * A term printed as "size @ angle", in µm and degrees, as signed coefficients.
 *
 * In CSO reports the angle is where the term dips lowest at the pupil's rim,
 * checked against the maps printed beside the numbers. Other makers may mean
 * something else by it.
 */
export function fromSizeAndAngle(n: number, m: number, size: number, angle: number): Record<number, number> {
  if (m === 0) return { [osaIndex(n, 0)]: size };
  const turn = (m * angle * Math.PI) / 180;
  return { [osaIndex(n, m)]: -size * Math.cos(turn), [osaIndex(n, -m)]: -size * Math.sin(turn) };
}

/**
 * Spherical aberration the crystalline lens typically adds over 6 mm, µm: the
 * whole eye's average, 0.13, less the cornea's, 0.27. See docs/validation.md.
 */
export const LENS_SPHERICAL_ABERRATION = -0.14;

/** Estimates the whole eye from a report of the cornea alone, by adding a typical lens. */
export function withTypicalLens(
  cornea: Readonly<Record<number, number>>,
  measuredDiameter: number,
): Record<number, number> {
  const spherical = osaIndex(4, 0);
  const lens = LENS_SPHERICAL_ABERRATION * (measuredDiameter / 6) ** 4;
  return { ...cornea, [spherical]: (cornea[spherical] ?? 0) + lens };
}

/* -------------------------------------------------------------------------- */
/* Exam files                                                                 */
/* -------------------------------------------------------------------------- */

/** An exam as the My eye form shows it: its options, and its fields by input name. */
export interface FilledForm {
  readonly angles: boolean;
  readonly cornea: boolean;
  readonly wavefrontGlasses: boolean;
  readonly values: Readonly<Record<string, number>>;
}

export interface Exam {
  readonly form: FilledForm;
  readonly sphere: number;
  readonly cylinder: number;
  readonly axis: number;
  readonly wavefrontGlasses: boolean;
  readonly measuredDiameter: number;
  readonly higherOrder: Readonly<Record<number, number>>;
}

/** Limits of each plain field, the same ones the form enforces. */
const FIELDS: Readonly<Record<string, readonly [number, number]>> = {
  pupil: [2, 8],
  sphere: [-20, 20],
  cylinder: [-10, 10],
  axis: [0, 180],
};

/**
 * Reads an exam file: one `name: value` per line, `#` for comments, decimal
 * point or comma. Terms are `3,-1: 0.50` when signed, or `3,1: 0.50 @ 270` when
 * printed as size @ angle. Throws an Error naming the line it cannot read.
 * The format is described in docs/interface.md.
 */
export function parseExam(text: string): Exam {
  const fields: Record<string, number> = {};
  const terms: Record<number, number> = {};
  const pairs: Record<string, number> = {}; // terms written as size @ angle
  let signed = false;
  const seen = new Set<string>();
  const options = { 'cornea only': false, 'wavefront glasses': false };

  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.replace(/^﻿/, '').replace(/#.*/, '').trim();
    if (!line) return;
    const fail = (why: string): never => {
      throw new Error(`Line ${i + 1}, “${line}”: ${why}`);
    };
    const number = (written: string, [min, max]: readonly [number, number]): number => {
      const value = /^[+-]?\d+([.,]\d+)?$/.test(written) ? Number(written.replace(',', '.')) : Number.NaN;
      return value >= min && value <= max ? value : fail(`expected a number from ${min} to ${max}.`);
    };

    const colon = line.indexOf(':');
    if (colon < 0) fail('expected “name: value”.');
    const name = line.slice(0, colon).toLowerCase().replace(/\s+/g, ' ').trim();
    const value = line.slice(colon + 1).trim();
    const key = name.replace(/[\sz()]/g, '');
    if (seen.has(key)) fail('this is already given above.');
    seen.add(key);

    if (name === 'cornea only' || name === 'wavefront glasses') {
      if (!/^(yes|no)$/i.test(value)) fail('expected yes or no.');
      options[name] = value.toLowerCase() === 'yes';
      return;
    }
    const limits = FIELDS[name];
    if (limits) {
      fields[name] = number(value, limits);
      return;
    }

    const mode = /^(\d),([+-]?\d)$/.exec(key);
    if (!mode) return fail('unknown name.');
    const n = Number(mode[1]);
    const m = Number(mode[2]);
    if (n < 3 || n > 6 || !isValidMode(n, m)) fail('only terms of orders 3 to 6 are used.');
    const [size, angle, extra] = value.split('@').map((part) => part.trim());
    if (extra !== undefined || (angle !== undefined && m <= 0)) fail('an angle goes with one positive second number.');
    const amount = number(size!, angle === undefined ? [-10, 10] : [0, 10]);
    const turn = angle === undefined ? undefined : number(angle, [0, 360]);
    if (m === 0 || turn !== undefined) pairs[`s${n}-${m}`] = amount;
    else signed = true;
    if (turn !== undefined) pairs[`a${n}-${m}`] = turn;
    const read = turn === undefined ? { [osaIndex(n, m)]: amount } : fromSizeAndAngle(n, m, amount, turn);
    for (const [j, c] of Object.entries(read)) {
      if (terms[Number(j)] !== undefined) fail('this term is already given above.');
      terms[Number(j)] = c;
    }
  });

  const cornea = options['cornea only'];
  const wavefrontGlasses = options['wavefront glasses'];
  const measuredDiameter = fields.pupil;
  if (measuredDiameter === undefined) throw new Error('The file needs a line such as “pupil: 6”, the pupil used in the exam.');
  // Shown as written when every term fits the size @ angle form, else as signed terms.
  const angles = !signed && Object.keys(pairs).some((name) => name.startsWith('a'));
  const { pupil: _, ...prescription } = fields;
  const signedTerms = Object.fromEntries(Object.entries(terms).map(([j, c]) => [`c${j}`, Number(c.toFixed(3))]));
  return {
    form: { angles, cornea, wavefrontGlasses, values: { ...prescription, measuredDiameter, ...signedTerms, ...pairs } },
    sphere: fields.sphere ?? 0,
    cylinder: fields.cylinder ?? 0,
    axis: fields.axis ?? 0,
    wavefrontGlasses,
    measuredDiameter,
    higherOrder: cornea ? withTypicalLens(terms, measuredDiameter) : terms,
  };
}
