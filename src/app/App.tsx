/**
 * Layout of the simulator: one screen, the simulation on the left and the
 * controls always within reach on the right.
 *
 * All state lives here, in one reducer. Components receive the part they show
 * and `dispatch` to ask for changes; none of them keeps a copy of their own.
 */

import { useMemo, useReducer } from 'react';
import { effectiveDisplay, eyeReducer, initialEyeState, viewedCoefficients } from './state/eye';
import { useSimulation } from './useSimulation';
import { Header } from './components/Header';
import { SimulationView } from './components/SimulationView';
import { Thumbnails } from './components/Thumbnails';
import { ControlPanel } from './components/ControlPanel';

export function App() {
  const [state, dispatch] = useReducer(eyeReducer, initialEyeState);

  // What is actually looked through: with glasses, only the higher orders.
  const coefficients = useMemo(() => viewedCoefficients(state), [state]);
  const simulation = useSimulation(state.target, coefficients, effectiveDisplay(state), state.zoom, state.light);

  return (
    <div className="app">
      <Header detail={state.detail} dispatch={dispatch} />
      <main className="viewer">
        {simulation && (
          <>
            <SimulationView
              state={state}
              coefficients={coefficients}
              simulation={simulation}
              dispatch={dispatch}
            />
            <Thumbnails coefficients={coefficients} simulation={simulation} />
          </>
        )}
      </main>
      <ControlPanel state={state} dispatch={dispatch} />
    </div>
  );
}
