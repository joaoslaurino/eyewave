import { useId } from 'react';

export interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  /** Formats the value shown beside the label. */
  format: (value: number) => string;
  /** Plain-language meaning of each end of the range. */
  ends?: readonly [string, string];
  disabled?: boolean;
}

/**
 * A labelled range input.
 *
 * Controlled: the position always comes from `value`, and moving the thumb only
 * asks the parent for a new one through `onChange`. The state therefore has a
 * single owner, and a preset can move every slider at once.
 */
export function Slider({ label, value, min, max, step, onChange, format, ends, disabled }: SliderProps) {
  // useId gives each instance a unique id, so the label is tied to its input.
  const id = useId();
  return (
    <div className={disabled ? 'slider disabled' : 'slider'}>
      <div className="slider-head">
        <label htmlFor={id}>{label}</label>
        <output htmlFor={id}>{format(value)}</output>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
      />
      {ends && (
        <div className="slider-ends" aria-hidden="true">
          <span>{ends[0]}</span>
          <span>{ends[1]}</span>
        </div>
      )}
    </div>
  );
}
