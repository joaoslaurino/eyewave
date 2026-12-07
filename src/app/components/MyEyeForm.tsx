import type { Dispatch, SubmitEvent } from 'react';
import { fromOsaIndex, modeName } from '../../core/zernike';
import { EDITABLE_MODES, MAX_PUPIL_DIAMETER, type EyeAction } from '../state/eye';

interface FieldProps {
  name: string;
  label: string;
  unit: string;
  min: number;
  max: number;
  required?: boolean;
}

function Field({ name, label, unit, ...limits }: FieldProps) {
  return (
    <label>
      <span>{label}</span>
      <span className="field">
        <input name={name} type="number" step="any" placeholder={limits.required ? '' : '0'} {...limits} />
        {unit}
      </span>
    </label>
  );
}

function modeField(j: number) {
  const { n, m } = fromOsaIndex(j);
  return <Field key={j} name={`c${j}`} label={`${modeName(j)} Z(${n}, ${m})`} unit="µm" min={-10} max={10} />;
}

/** Values typed in from an eye exam. Blank fields count as zero. */
export function MyEyeForm({ dispatch }: { dispatch: Dispatch<EyeAction> }) {
  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const value = (name: string) => Number(form.get(name));
    dispatch({
      type: 'setEye',
      sphere: value('sphere'),
      cylinder: value('cylinder'),
      axis: value('axis'),
      measuredDiameter: value('measuredDiameter'),
      higherOrder: Object.fromEntries(EDITABLE_MODES.map((j) => [j, value(`c${j}`)])),
    });
  }

  return (
    <details className="my-eye">
      <summary>My eye: enter your exam</summary>
      <form onSubmit={submit}>
        <p className="hint">Your prescription. Leave anything you do not have blank.</p>
        <Field name="sphere" label="Sphere" unit="D" min={-20} max={20} />
        <Field name="cylinder" label="Cylinder" unit="D" min={-10} max={10} />
        <Field name="axis" label="Axis" unit="°" min={0} max={180} />
        <p className="hint">
          From an aberrometry report of the whole eye: signed Zernike coefficients in µm, OSA/ANSI
          convention. Other conventions order the terms or their signs differently.
        </p>
        <Field name="measuredDiameter" label="Pupil used in the exam" unit="mm" min={2} max={MAX_PUPIL_DIAMETER} required />
        <p className="hint">
          Copy this from the report too. To see your eye with a smaller or larger pupil, leave it
          as it is and move the <strong>Pupil size</strong> slider below.
        </p>
        {EDITABLE_MODES.filter((j) => fromOsaIndex(j).n <= 4).map(modeField)}
        <details>
          <summary>5th and 6th order</summary>
          {EDITABLE_MODES.filter((j) => fromOsaIndex(j).n > 4).map(modeField)}
        </details>
        <button type="submit" className="chip">
          Show my eye
        </button>
        <p className="hint">Nothing you type leaves this page, and it is forgotten when you close it.</p>
      </form>
    </details>
  );
}
