import type { Dispatch } from 'react';
import type { Detail, EyeAction } from '../state/eye';

interface HeaderProps {
  detail: Detail;
  dispatch: Dispatch<EyeAction>;
}

const LEVELS: readonly { value: Detail; label: string }[] = [
  { value: 'simple', label: 'Simple' },
  { value: 'advanced', label: 'Advanced' },
];

export function Header({ detail, dispatch }: HeaderProps) {
  return (
    <header className="header">
      <div className="brand">
        <img className="brand-mark" src="./logo.svg" alt="" />
        <span className="brand-name">EyeWave</span>
        <span className="brand-tagline">How the optics of an eye shape what it sees</span>
      </div>

      <div className="segmented" role="group" aria-label="Level of detail">
        {LEVELS.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            aria-pressed={detail === value}
            onClick={() => dispatch({ type: 'setDetail', detail: value })}
          >
            {label}
          </button>
        ))}
      </div>
    </header>
  );
}
