import type { Dispatch } from 'react';
import { modeName } from '../../core/zernike';
import {
  DEFAULT_LIGHT,
  INITIAL_PRESET,
  MAX_PUPIL_DIAMETER,
  PRESETS,
  PRESET_NAMES,
  accommodation,
  focusingReserve,
  type EyeAction,
  type EyeState,
} from '../state/eye';
import { MyEyeForm } from './MyEyeForm';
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
  const focused = accommodation(state);

  return (
    <aside className="controls" aria-label="Eye settings">
      <section className="control-group">
        <div className="group-head">
          <h2>Start from</h2>
          <button
            type="button"
            className="text-button"
            disabled={state.preset === INITIAL_PRESET && state.light === DEFAULT_LIGHT}
            onClick={() => dispatch({ type: 'reset' })}
            title="Back to a perfect eye and the starting lamp. The letter and the level of detail are kept."
          >
            Reset
          </button>
        </div>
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
        <MyEyeForm dispatch={dispatch} />
      </section>

      {state.target === 'Light' && (
        <section className="control-group">
          <h2>Light at night</h2>
          <Slider
            label="Distance"
            value={Math.log10(state.light.distance)}
            min={1}
            max={2.7}
            step={0.02}
            onChange={(v) => dispatch({ type: 'setLight', light: { distance: 10 ** v } })}
            format={(v) => `${(10 ** v).toFixed(0)} m`}
            ends={['Near', 'Far']}
          />
          <Slider
            label="Brightness"
            value={Math.log2(state.light.brightness)}
            min={0}
            max={12}
            step={0.25}
            onChange={(v) => dispatch({ type: 'setLight', light: { brightness: 2 ** v } })}
            format={(v) => `×${(2 ** v).toFixed(0)}`}
            ends={['Like a page', 'Dazzling']}
          />
          <Slider
            label="Lens ripple"
            value={state.light.ripple.amplitude}
            min={0}
            max={0.15}
            step={0.005}
            onChange={(amplitude) => dispatch({ type: 'setLight', light: { ripple: { ...state.light.ripple, amplitude } } })}
            format={(v) => `${v.toFixed(3)} µm`}
          />
          <Slider
            disabled={state.light.ripple.amplitude === 0}
            label="Lines"
            value={state.light.ripple.lines}
            min={8}
            max={60}
            step={1}
            onChange={(lines) => dispatch({ type: 'setLight', light: { ripple: { ...state.light.ripple, lines } } })}
            format={(v) => `${v}`}
          />
          <p className="hint">
            A headlight-sized lamp. Ghosts keep their angle as it moves away while the lamp shrinks,
            so they separate. Fine ripples in the eye’s lens gather light spread by spherical
            aberration into a starburst. Exams do not measure them, so set their strength and
            number by eye; the starburst’s size comes from your aberrations and pupil.
          </p>
        </section>
      )}

      <section className="control-group">
        <h2>Pupil</h2>
        <Slider
          label="Pupil size"
          value={state.pupilDiameter}
          min={2}
          max={MAX_PUPIL_DIAMETER}
          step={0.1}
          onChange={(value) => dispatch({ type: 'setPupil', value })}
          format={(v) => `${v.toFixed(1)} mm`}
          ends={['Bright day', 'Night']}
        />
        {state.pupilDiameter > state.measuredDiameter && state.higherOrder.some((c) => c !== 0) && (
          <p className="hint">
            An estimate: these aberrations were measured over {state.measuredDiameter} mm, and
            the rim of a wider pupil can differ.
          </p>
        )}
      </section>

      <section className="control-group">
        <h2>Glasses prescription</h2>
        <div className="segmented wide" role="group" aria-label="Glasses">
          <button
            type="button"
            aria-pressed={!state.glasses}
            onClick={() => dispatch({ type: 'setGlasses', glasses: false })}
          >
            Without glasses
          </button>
          <button
            type="button"
            aria-pressed={state.glasses}
            onClick={() => dispatch({ type: 'setGlasses', glasses: true })}
          >
            With glasses
          </button>
        </div>
        {state.glasses && (
          <p className="hint">
            The prescription below is corrected. What remains is what glasses cannot fix.
          </p>
        )}
        <Slider
          disabled={state.glasses}
          label="Near- or far-sighted"
          value={state.sphere}
          min={-10}
          max={10}
          step={0.25}
          onChange={(value) => dispatch({ type: 'setSphere', value })}
          format={signed('D')}
          ends={['Myopia', 'Hyperopia']}
        />
        <Slider
          disabled={state.glasses}
          label="Astigmatism"
          value={state.cylinder}
          min={-6}
          max={0}
          step={0.25}
          onChange={(value) => dispatch({ type: 'setCylinder', value })}
          format={signed('D')}
          ends={['Strong', 'None']}
        />
        <Slider
          disabled={state.glasses}
          label="Astigmatism axis"
          value={state.axis}
          min={1}
          max={180}
          step={1}
          onChange={(value) => dispatch({ type: 'setAxis', value })}
          format={(v) => `${v.toFixed(0)}°`}
        />
        <Slider
          label="Age"
          value={state.age}
          min={10}
          max={70}
          step={1}
          onChange={(value) => dispatch({ type: 'setAge', value })}
          format={(v) => `${v}`}
        />
        {focused >= 0.125 && (
          <p className="hint">
            This eye is focusing away {focused.toFixed(2)} D of far-sightedness by itself. At{' '}
            {state.age}, it can manage about {focusingReserve(state.age).toFixed(1)} D.
          </p>
        )}
      </section>

      {state.detail === 'advanced' && (
        <section className="control-group">
          <h2>Beyond glasses</h2>
          <p className="hint">
            The imperfections glasses cannot correct. Pick a pattern, then set its strength —
            measured over a {state.measuredDiameter} mm pupil, as an aberrometer reports it.
          </p>
          <ZernikePyramid
            higherOrder={state.higherOrder}
            selectedMode={selected}
            dispatch={dispatch}
          />
          <Slider
            label={`${modeName(selected)} (j = ${selected})`}
            value={state.higherOrder[selected]!}
            min={-3}
            max={3}
            step={0.01}
            onChange={(value) => dispatch({ type: 'setHigherOrder', j: selected, value })}
            format={signed('µm')}
          />
        </section>
      )}
    </aside>
  );
}
