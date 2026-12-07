import { createContext, useContext, useState, type ChangeEvent, type Dispatch, type SubmitEvent } from 'react';
import { fromOsaIndex, modeName, osaIndex } from '../../core/zernike';
import { EDITABLE_MODES, MAX_PUPIL_DIAMETER, type EyeAction } from '../state/eye';
import { fromSizeAndAngle, parseExam, withTypicalLens, type FilledForm } from '../state/exam';

/** Values an imported file gives the inputs, by input name. */
const Filled = createContext<FilledForm['values']>({});

interface NumberInputProps {
  name: string;
  min: number;
  max: number;
  required?: boolean;
  label?: string;
  placeholder?: string;
}

function NumberInput({ label, ...input }: NumberInputProps) {
  const value = useContext(Filled)[input.name];
  return (
    <input
      type="number"
      step="any"
      placeholder={input.required ? '' : '0'}
      defaultValue={value}
      aria-label={label}
      {...input}
    />
  );
}

function Field({ label, unit, ...input }: NumberInputProps & { label: string; unit: string }) {
  return (
    <label>
      <span>{label}</span>
      <span className="field">
        <NumberInput {...input} />
        {unit}
      </span>
    </label>
  );
}

function signedField(j: number) {
  const { n, m } = fromOsaIndex(j);
  return <Field key={j} name={`c${j}`} label={`${modeName(j)} Z(${n}, ${m})`} unit="µm" min={-10} max={10} />;
}

/** The terms of a "size @ angle" report, one per pair of modes, in the order it prints them. */
const PAIRS = EDITABLE_MODES.map(fromOsaIndex).filter(({ m }) => m >= 0);

function pairField({ n, m }: { n: number; m: number }) {
  const name = modeName(osaIndex(n, m)).replace(/^(Horizontal|Vertical) /, '');
  return (
    <div className="pair" key={`${n}-${m}`}>
      <span>
        {name} ({n}, {m})
      </span>
      <NumberInput name={`s${n}-${m}`} label={`${name}, size in µm`} placeholder="µm" min={-10} max={10} />
      {m > 0 ? <NumberInput name={`a${n}-${m}`} label={`${name}, angle in degrees`} placeholder="°" min={0} max={360} /> : <span />}
    </div>
  );
}

/** Values typed in from an eye exam. Blank fields count as zero. */
export function MyEyeForm({ dispatch }: { dispatch: Dispatch<EyeAction> }) {
  const [angles, setAngles] = useState(false);
  const [imported, setImported] = useState('');
  // Each import builds a new form, so its inputs start from the file's values.
  const [filled, setFilled] = useState<FilledForm & { key: number }>({ key: 0, angles: false, cornea: false, wavefrontGlasses: false, values: {} });

  async function importFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    if (!file) return;
    try {
      const { form, ...exam } = parseExam(await file.text());
      dispatch({ type: 'setEye', ...exam });
      setFilled(({ key }) => ({ key: key + 1, ...form }));
      setAngles(form.angles);
      setImported(`Showing ${file.name}.`);
    } catch (error) {
      setImported(`Could not read ${file.name}. ${error instanceof Error ? error.message : ''}`);
    }
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const value = (name: string) => Number(form.get(name));
    const measuredDiameter = value('measuredDiameter');
    const measured: Record<number, number> = angles
      ? Object.assign({}, ...PAIRS.map(({ n, m }) => fromSizeAndAngle(n, m, value(`s${n}-${m}`), value(`a${n}-${m}`))))
      : Object.fromEntries(EDITABLE_MODES.map((j) => [j, value(`c${j}`)]));
    dispatch({
      type: 'setEye',
      sphere: value('sphere'),
      cylinder: value('cylinder'),
      axis: value('axis'),
      wavefrontGlasses: form.has('wavefrontGlasses'),
      measuredDiameter,
      higherOrder: form.has('cornea') ? withTypicalLens(measured, measuredDiameter) : measured,
    });
  }

  const order = (j: number) => fromOsaIndex(j).n;
  return (
    <details className="my-eye">
      <summary>My eye: enter your exam</summary>
      <label className="import">
        <span>Import an exam file</span>
        <input
          type="file"
          accept=".txt,text/plain"
          onChange={importFile}
          // Forget the last choice, so the same file can be picked again after an edit.
          onClick={(event) => (event.currentTarget.value = '')}
        />
      </label>
      <p className="hint" role="status">
        {imported || (
          <>
            A text file in{' '}
            <a href="https://github.com/joaoslaurino/eyewave/blob/main/docs/interface.md#exam-files">this format</a>, or
            fill in the form:
          </>
        )}
      </p>
      <Filled value={filled.values}>
        <form key={filled.key} onSubmit={submit}>
          <p className="hint">Your prescription. Leave anything you do not have blank.</p>
          <Field name="sphere" label="Sphere" unit="D" min={-20} max={20} />
          <Field name="cylinder" label="Cylinder" unit="D" min={-10} max={10} />
          <Field name="axis" label="Axis" unit="°" min={0} max={180} />
          <label>
            <span>Wavefront-based glasses</span>
            <input type="checkbox" name="wavefrontGlasses" defaultChecked={filled.wavefrontGlasses} />
          </label>
          <p className="hint">
            Tick this for lenses such as i.Scription. They are computed for a wide pupil, so part of
            the prescription is night myopia. We assume 5 mm.
          </p>

          <p className="hint">
            From your aberrometry report. Enter one eye at a time, and copy the pupil it was measured
            over. To see your eye with another pupil, leave that field alone and move the{' '}
            <strong>Pupil size</strong> slider below.
          </p>
          <Field name="measuredDiameter" label="Pupil used in the exam" unit="mm" min={2} max={MAX_PUPIL_DIAMETER} required />
          <label>
            <span>Numbers printed as</span>
            <select value={angles ? 'angles' : 'signed'} onChange={(e) => setAngles(e.currentTarget.value === 'angles')}>
              <option value="signed">Signed terms</option>
              <option value="angles">Size @ angle</option>
            </select>
          </label>
          <label>
            <span>Report of the cornea only</span>
            <input type="checkbox" name="cornea" defaultChecked={filled.cornea} />
          </label>
          <p className="hint">
            Topographers such as Pentacam or Sirius measure only the cornea. Tick the box to add a
            typical lens, which cancels some spherical aberration.
          </p>

          {angles ? (
            <>
              <p className="hint">
                Size in µm, then angle in degrees. Each pair already holds both the horizontal and the
                vertical part: “0.50 µm @ 270°” goes in as 0.50 and 270. This follows CSO devices; other
                makers may measure the angle differently.
              </p>
              {PAIRS.map(pairField)}
            </>
          ) : (
            <>
              <p className="hint">In µm, OSA/ANSI convention. Others order the terms or their signs differently.</p>
              {EDITABLE_MODES.filter((j) => order(j) <= 4).map(signedField)}
              <details open={EDITABLE_MODES.some((j) => order(j) > 4 && filled.values[`c${j}`])}>
                <summary>5th and 6th order</summary>
                {EDITABLE_MODES.filter((j) => order(j) > 4).map(signedField)}
              </details>
            </>
          )}
          <button type="submit" className="chip">
            Show my eye
          </button>
          <p className="hint">Nothing you type leaves this page, and it is forgotten when you close it.</p>
        </form>
      </Filled>
    </details>
  );
}
