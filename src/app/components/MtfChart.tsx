import { useState, type PointerEvent } from 'react';
import { perfectMtf, type Mtf } from '../../core/mtf';
import { mm } from '../../core/units';
import { WAVELENGTH } from '../simulation';

const WIDTH = 340;
const HEIGHT = 132;
const LEFT = 30;
const RIGHT = 8;
const TOP = 8;
const BOTTOM = 20;
/** Cycles per degree across the chart. A 20/20 letter's strokes repeat 30 times a degree. */
const LIMIT = 60;
const ACUITY_20_20 = 30;

const x = (cpd: number) => LEFT + (cpd / LIMIT) * (WIDTH - LEFT - RIGHT);
const y = (contrast: number) => TOP + (1 - contrast) * (HEIGHT - TOP - BOTTOM);
const percent = (v: number) => `${Math.round(100 * v)}%`;

/** Contrast kept at each level of detail, beside a perfect eye with the same pupil. */
export function MtfChart({ mtf, pupil }: { mtf: Mtf; pupil: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const perfect = (cpd: number) => perfectMtf(cpd, mm(pupil), WAVELENGTH);
  const eye = (cpd: number) => {
    const k = Math.min(mtf.contrast.length - 1, cpd / mtf.step);
    const low = mtf.contrast[Math.floor(k)]!;
    return low + (k - Math.floor(k)) * (mtf.contrast[Math.ceil(k)]! - low);
  };
  const path = (f: (cpd: number) => number) =>
    Array.from({ length: LIMIT + 1 }, (_, c) => `${c ? 'L' : 'M'}${x(c).toFixed(1)} ${y(f(c)).toFixed(1)}`).join('');

  function move(event: PointerEvent<SVGSVGElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const cpd = (((event.clientX - box.left) / box.width) * WIDTH - LEFT) / (WIDTH - LEFT - RIGHT);
    setHover(Math.round(LIMIT * Math.min(1, Math.max(0, cpd))));
  }

  const at = hover ?? ACUITY_20_20;
  return (
    <figure className="mtf">
      <figcaption>
        <strong>Contrast kept (MTF)</strong>
        <span className="mtf-legend">
          <span className="key eye" /> This eye {percent(eye(at))}
          <span className="key perfect" /> Perfect {percent(perfect(at))}
        </span>
      </figcaption>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label={`At 10, 20 and 30 cycles per degree this eye keeps ${[10, 20, 30].map((c) => percent(eye(c))).join(', ')} of the contrast; a perfect eye ${[10, 20, 30].map((c) => percent(perfect(c))).join(', ')}.`}
        onPointerMove={move}
        onPointerLeave={() => setHover(null)}
      >
        {[0, 0.5, 1].map((c) => (
          <g key={c}>
            <line className="grid" x1={LEFT} x2={WIDTH - RIGHT} y1={y(c)} y2={y(c)} />
            <text x={LEFT - 5} y={y(c)} textAnchor="end" dominantBaseline="middle">
              {percent(c)}
            </text>
          </g>
        ))}
        {[0, 15, 30, 45, 60].map((c) => (
          <text key={c} x={x(c)} y={HEIGHT - 6} textAnchor={c === LIMIT ? 'end' : 'middle'}>
            {c}
          </text>
        ))}
        <line className="marker" x1={x(at)} x2={x(at)} y1={TOP} y2={y(0)} />
        <text x={x(at) + (at > 40 ? -5 : 5)} y={TOP + 5} textAnchor={at > 40 ? 'end' : 'start'}>
          {hover === null ? '20/20 detail' : `${at} cycles/degree`}
        </text>
        <path className="perfect" d={path(perfect)} />
        <path className="eye" d={path(eye)} />
      </svg>
      <span className="mtf-axis">Finer detail →, cycles per degree</span>
    </figure>
  );
}
