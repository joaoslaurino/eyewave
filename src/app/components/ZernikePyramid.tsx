import type { Dispatch } from 'react';
import { modeName, modesUpTo, osaIndex } from '../../core/zernike';
import { EDITABLE_MODES, MAX_ORDER, type EyeAction } from '../state/eye';

interface ZernikePyramidProps {
  higherOrder: readonly number[];
  selectedMode: number;
  dispatch: Dispatch<EyeAction>;
}

/**
 * The Zernike modes laid out as the classic pyramid: one row per radial order
 * n, azimuthal frequency m running from -n to +n across it.
 *
 * Built from the physics core rather than hard-coded, so it cannot disagree
 * with the indexing the rest of the simulator uses. A dot marks every mode the
 * eye currently has, so the shape of an aberration profile is visible at once.
 */
export function ZernikePyramid({ higherOrder, selectedMode, dispatch }: ZernikePyramidProps) {
  const modes = modesUpTo(MAX_ORDER);
  const rows = Array.from({ length: MAX_ORDER + 1 }, (_, n) => modes.filter((mode) => mode.n === n));

  return (
    <div className="pyramid" role="group" aria-label="Zernike modes">
      {rows.map((row, n) => (
        <div className="pyramid-row" key={n}>
          {row.map(({ n, m }) => {
            const j = osaIndex(n, m);
            // Orders 0-2 are position and the prescription: set elsewhere.
            const editable = EDITABLE_MODES.includes(j);
            const present = editable && higherOrder[j] !== 0;
            return (
              <button
                key={j}
                type="button"
                className={present ? 'pyramid-cell present' : 'pyramid-cell'}
                disabled={!editable}
                aria-pressed={j === selectedMode}
                title={`${modeName(j)} — Z(${n}, ${m}), OSA index ${j}`}
                onClick={() => dispatch({ type: 'selectMode', j })}
              >
                {j}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
