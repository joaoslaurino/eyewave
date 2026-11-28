import type { Dispatch } from 'react';
import { modeName } from '../../core/zernike';
import {
  PRESETS,
  PRESET_NAMES,
  REFERENCE_PUPIL_DIAMETER,
  type EyeAction,
  type EyeState,
} from '../state/eye';
import { Slider } from './Slider';
import { ZernikePyramid } from './ZernikePyramid';

interface ControlPanelProps {
  state: EyeState;
  dispatch: Dispatch<EyeAction>;
}

const signed = (unit: string) => (v: number) =>
  `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)} ${unit}`;

export function ControlPanel({ state, dispatch }: ControlPanelProps) {
  const selected = state.selectedMode;

  return (
    <aside className="controls" aria-label="Eye settings">
      <section className="control-group">
        <h2>Start from</h2>
        <div className="chips">
          {PRESET_NAMES.map((name) => (
            <button
              key={name}
              type="button"
              className="chip"
              aria-pressed={state.preset === name}
              title={PRESETS[name].description}
              onClick={() => dispatch({ type: 'applyPreset', name })}
            >
              {name}
            </button>
          ))}
        </div>
        <p className="hint">
          {state.preset ? PRESETS[state.preset].description : 'Your own settings.'}
        </p>
      </section>

      <section className="control-group">
        <h2>Pupil</h2>
        <Slider
          label="Pupil size"
          value={state.pupilDiameter}
          min={2}
          max={REFERENCE_PUPIL_DIAMETER}
          step={0.1}
          onChange={(value) => dispatch({ type: 'setPupil', value })}
          format={(v) => `${v.toFixed(1)} mm`}
          ends={['Bright day', 'Night']}
        />
      </section>

      <section className="control-group">
        <h2>Glasses prescription</h2>
        <Slider
          label="Near- or far-sighted"
          value={state.sphere}
          min={-6}
          max={6}
          step={0.25}
          onChange={(value) => dispatch({ type: 'setSphere', value })}
          format={signed('D')}
          ends={['Myopia', 'Hyperopia']}
        />
        <Slider
          label="Astigmatism"
          value={state.cylinder}
          min={-4}
          max={0}
          step={0.25}
          onChange={(value) => dispatch({ type: 'setCylinder', value })}
          format={signed('D')}
          ends={['Strong', 'None']}
        />
        <Slider
          label="Astigmatism axis"
          value={state.axis}
          min={1}
          max={180}
          step={1}
          onChange={(value) => dispatch({ type: 'setAxis', value })}
          format={(v) => `${v.toFixed(0)}°`}
        />
      </section>

      {state.detail === 'advanced' && (
        <section className="control-group">
          <h2>Beyond glasses</h2>
          <p className="hint">
            The imperfections glasses cannot correct. Pick a pattern, then set its strength —
            measured over a {REFERENCE_PUPIL_DIAMETER} mm pupil, as an aberrometer reports it.
          </p>
          <ZernikePyramid
            higherOrder={state.higherOrder}
            selectedMode={selected}
            dispatch={dispatch}
          />
          <Slider
            label={`${modeName(selected)} (j = ${selected})`}
            value={state.higherOrder[selected]!}
            min={-1.2}
            max={1.2}
            step={0.01}
            onChange={(value) => dispatch({ type: 'setHigherOrder', j: selected, value })}
            format={signed('µm')}
          />
        </section>
      )}
    </aside>
  );
}
