import type { Dispatch } from 'react';
import type { CoefficientSet } from '../../core/wavefront';
import { TARGETS, type EyeAction, type EyeState } from '../state/eye';
import { describeFocus, describeHigherOrder, summarise } from '../describe';
import { SnellenE } from './SnellenE';

interface SimulationViewProps {
  state: EyeState;
  coefficients: CoefficientSet;
  dispatch: Dispatch<EyeAction>;
}

/** One framed image with its caption. */
function Frame({ title, caption, placeholder }: { title: string; caption: string; placeholder?: boolean }) {
  return (
    <figure className="frame">
      <div className="frame-image">
        <SnellenE size={120} />
        {placeholder && <span className="badge">Simulation in stage 8</span>}
      </div>
      <figcaption>
        <strong>{title}</strong>
        <span>{caption}</span>
      </figcaption>
    </figure>
  );
}

export function SimulationView({ state, coefficients, dispatch }: SimulationViewProps) {
  const summary = summarise(coefficients);

  return (
    <section className="simulation" aria-labelledby="simulation-title">
      <div className="section-head">
        <h2 id="simulation-title">What this eye sees</h2>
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

      <div className="frames">
        <Frame title="Perfect eye" caption="Limited only by diffraction" />
        <Frame title="This eye" caption="Same pupil, with its aberrations" placeholder />
      </div>

      <div className="insight">
        <p>{describeFocus(summary)}</p>
        <p>{describeHigherOrder(summary)}</p>
        {state.detail === 'advanced' && (
          <p className="insight-numbers">
            Pupil {state.pupilDiameter.toFixed(1)} mm · RMS {summary.totalRms.toFixed(3)} µm ·
            higher-order RMS {summary.higherOrderRms.toFixed(3)} µm
          </p>
        )}
      </div>
      <p className="fine-print">
        Shown magnified: a 20/20 letter is 5 arcminutes tall, under a millimetre on this screen.
        The image is the optical image on the retina; the brain's own processing is not modelled.
      </p>
    </section>
  );
}
