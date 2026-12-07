import { useRef, type Dispatch, type Ref } from 'react';
import type { CoefficientSet } from '../../core/wavefront';
import type { ChartLine } from '../../core/optotype';
import { arcminToRad, type Arcminutes } from '../../core/units';
import {
  TARGETS,
  ZOOMS,
  effectiveDisplay,
  type Display,
  type EyeAction,
  type EyeState,
} from '../state/eye';
import type { SimulationResult } from '../simulation';
import { describeFocus, describeHigherOrder, describeSharpness, summarise } from '../describe';
import { useElementSide } from '../useElementSide';
import { MtfChart } from './MtfChart';
import { SceneCanvas } from './SceneCanvas';

interface SimulationViewProps {
  state: EyeState;
  coefficients: CoefficientSet;
  simulation: SimulationResult;
  dispatch: Dispatch<EyeAction>;
}

/** Nominal size of a CSS pixel: 1/96 inch. Real screens vary, hence "about". */
const CSS_PIXEL_MM = 25.4 / 96;
/** Reference distance for the magnification: a comfortable screen distance. */
const VIEWING_DISTANCE_MM = 600;
/** Grid spacing, as on a clinical aberrometer's letter display. */
const GRID_SPACING = 10;

/** How many times larger the view is drawn than it would appear at the reference distance. */
function magnification(displayedWidthPx: number, field: Arcminutes): number {
  const realWidthMm = VIEWING_DISTANCE_MM * Math.tan(arcminToRad(field));
  return (displayedWidthPx * CSS_PIXEL_MM) / realWidthMm;
}

/** The 10′ grid and, for the chart, the Snellen value of each line. */
function Overlay({ field, lines }: { field: number; lines: readonly ChartLine[] | null }) {
  const half = field / 2;
  const ticks: number[] = [];
  for (let v = -Math.floor(half / GRID_SPACING) * GRID_SPACING; v <= half; v += GRID_SPACING) {
    ticks.push(v);
  }
  return (
    <svg className="scene-overlay" viewBox={`${-half} ${-half} ${field} ${field}`} aria-hidden="true">
      {ticks.map((v) => (
        <g key={v}>
          <line x1={v} y1={-half} x2={v} y2={half} />
          <line x1={-half} y1={v} x2={half} y2={v} />
        </g>
      ))}
      {lines?.map((line) => (
        <text key={line.snellen} x={-half + field * 0.015} y={-line.centreY} fontSize={field * 0.028}>
          20/{line.snellen}
        </text>
      ))}
    </svg>
  );
}

interface FrameProps {
  title: string;
  caption: string;
  image: Float64Array;
  simulation: SimulationResult;
  side: number;
  hidden?: string;
  frameRef?: Ref<HTMLDivElement>;
}

function Frame({ title, caption, image, simulation, side, hidden, frameRef }: FrameProps) {
  return (
    <figure className="frame">
      <div className="frame-image" ref={frameRef}>
        {hidden ? (
          <p className="out-of-range">{hidden}</p>
        ) : (
          side > 0 && (
            <div className="scene-square" style={{ width: side, height: side }}>
              <SceneCanvas
                image={image}
                size={simulation.view}
                label={`${title}: simulated image`}
              />
              <Overlay field={simulation.viewField} lines={simulation.chartLines} />
            </div>
          )
        )}
      </div>
      <figcaption>
        <strong>{title}</strong>
        <span>{caption}</span>
      </figcaption>
    </figure>
  );
}

/** Wording that changes with what the frames actually show. */
const WORDING: Readonly<Record<Display, { title: string; perfect: string; method: string }>> = {
  rays: {
    title: 'What this eye sees',
    perfect: 'Perfect optics',
    method:
      'Traced as rays: each point of the pupil sends light along the slope of the wavefront. Diffraction is left out, as vision does not perceive it.',
  },
  waves: {
    title: 'What this eye sees',
    perfect: 'Perfect optics, as perceived',
    method:
      'Waves, compensated: the full wave optics, with the slight blur of a perfect eye’s diffraction filtered out, as vision does not perceive it.',
  },
  optical: {
    title: 'Image on the retina',
    perfect: 'Same pupil, limited only by diffraction',
    method:
      'Optical image: the light on the retina itself, diffraction included. Vision does not perceive detail this fine; magnified, it shows.',
  },
};

const DISPLAYS: readonly { value: Display; label: string }[] = [
  { value: 'rays', label: 'Rays' },
  { value: 'waves', label: 'Waves, compensated' },
  { value: 'optical', label: 'Optical image' },
];

export function SimulationView({ state, coefficients, simulation, dispatch }: SimulationViewProps) {
  const summary = summarise(coefficients);
  const frameRef = useRef<HTMLDivElement>(null);
  const side = useElementSide(frameRef);
  const zoom = side > 0 ? magnification(side, simulation.viewField) : 0;
  const chosen = effectiveDisplay(state);
  const wording = WORDING[simulation.display];

  const what =
    simulation.target === 'Chart'
      ? 'an acuity chart, 20/70 to 20/20'
      : simulation.target === 'Light'
        ? `a lamp ${state.light.distance.toFixed(0)} m away`
        : simulation.letterHeight === null
          ? 'a single point of light'
          : `a ${simulation.target} letter, ${simulation.letterHeight}′ tall`;

  return (
    <section className="simulation" aria-labelledby="simulation-title">
      <div className="section-head">
        <h2 id="simulation-title">{wording.title}</h2>
        <div className="head-controls">
          {state.detail === 'advanced' && (
            <div className="segmented" role="group" aria-label="Display">
              {DISPLAYS.map(({ value, label }) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={chosen === value}
                  onClick={() => dispatch({ type: 'setDisplay', display: value })}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          <div className="segmented" role="group" aria-label="Zoom">
            {ZOOMS.map((z) => (
              <button
                key={z}
                type="button"
                aria-pressed={state.zoom === z}
                onClick={() => dispatch({ type: 'setZoom', zoom: z })}
              >
                ×{z}
              </button>
            ))}
          </div>
          <div className="chips" role="group" aria-label="Target">
            {TARGETS.map((target) => (
              <button
                key={target}
                type="button"
                className="chip"
                aria-pressed={state.target === target}
                onClick={() => dispatch({ type: 'setTarget', target })}
              >
                {target}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="frames">
        <Frame
          title="Perfect eye"
          caption={wording.perfect}
          image={simulation.perfect}
          simulation={simulation}
          side={side}
          frameRef={frameRef}
        />
        <Frame
          title="This eye"
          caption={state.glasses ? 'With glasses' : 'Without glasses'}
          image={simulation.eye}
          simulation={simulation}
          side={side}
          hidden={
            simulation.outOfRange
              ? 'Out of range: this much blur spills past the edge of the simulation. Try a smaller pupil, glasses, or the Rays display.'
              : undefined
          }
        />
      </div>

      <div className="insight-row">
        <div className="insight">
          <p>{describeSharpness(simulation.strehl, !simulation.aliased)}</p>
          <p>{describeFocus(summary)}</p>
          <p>{describeHigherOrder(summary)}</p>
          {state.detail === 'advanced' && (
            <p className="insight-numbers">
              Pupil {state.pupilDiameter.toFixed(1)} mm · Strehl {simulation.strehl.toFixed(3)} · RMS{' '}
              {summary.totalRms.toFixed(3)} µm · higher-order RMS {summary.higherOrderRms.toFixed(3)} µm
            </p>
          )}
        </div>
        {state.detail === 'advanced' && <MtfChart mtf={simulation.mtf} pupil={state.pupilDiameter} />}
      </div>
      <p className="fine-print">
        Showing {what}, {simulation.viewField.toFixed(0)}′ across on a {GRID_SPACING}′ grid
        {zoom > 0 && <>, drawn about ×{Math.round(zoom)} larger than it would look from 60 cm</>}, at
        555 nm. {wording.method}
        {simulation.display !== chosen && ' This target is always traced as rays.'}{' '}
        <strong>An educational simulation, not a diagnosis or a forecast of surgery.</strong>
      </p>
    </section>
  );
}
