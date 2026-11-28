/**
 * Layout of the simulator: one screen, the simulation on the left and the
 * controls always within reach on the right.
 *
 * All state lives here, in one reducer. Components receive the part they show
 * and `dispatch` to ask for changes; none of them keeps a copy of their own.
 */

import { useMemo, useReducer } from 'react';
import { eyeCoefficients, eyeReducer, initialEyeState } from './state/eye';
import { Header } from './components/Header';
import { SimulationView } from './components/SimulationView';
import { Thumbnails } from './components/Thumbnails';
import { ControlPanel } from './components/ControlPanel';

export function App() {
  const [state, dispatch] = useReducer(eyeReducer, initialEyeState);

  // Recomputed only when the state object changes, not on every render.
  const coefficients = useMemo(() => eyeCoefficients(state), [state]);

  return (
    <div className="app">
      <Header detail={state.detail} dispatch={dispatch} />
      <main className="viewer">
        <SimulationView state={state} coefficients={coefficients} dispatch={dispatch} />
        <Thumbnails coefficients={coefficients} />
      </main>
      <ControlPanel state={state} dispatch={dispatch} />
    </div>
  );
}
