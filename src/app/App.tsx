/**
 * Layout of the simulator: one screen, the simulation on the left and the
 * controls always within reach on the right.
 *
 * All state lives here, in one reducer. Components receive the part they show
 * and `dispatch` to ask for changes; none of them keeps a copy of their own.
 */

import { useMemo, useReducer, useState } from 'react';
import { effectiveDisplay, eyeReducer, initialEyeState, viewedCoefficients } from './state/eye';
import { Simulator } from './simulation';
import { Header } from './components/Header';
import { SimulationView } from './components/SimulationView';
import { Thumbnails } from './components/Thumbnails';
import { ControlPanel } from './components/ControlPanel';

export function App() {
  const [state, dispatch] = useReducer(eyeReducer, initialEyeState);

  // One simulator for the lifetime of the page: it holds the caches. The
  // initialiser function runs once; a plain `new Simulator()` would run on
  // every render and be thrown away.
  const [simulator] = useState(() => new Simulator());

  // Recomputed only when what they depend on changes, not on every render.
  // What is actually looked through: with glasses, only the higher orders.
  const coefficients = useMemo(() => viewedCoefficients(state), [state]);
  const display = effectiveDisplay(state);
  const simulation = useMemo(
    () => simulator.run(state.target, coefficients, display, state.zoom),
    [simulator, state.target, coefficients, display, state.zoom],
  );

  return (
    <div className="app">
      <Header detail={state.detail} dispatch={dispatch} />
      <main className="viewer">
        <SimulationView
          state={state}
          coefficients={coefficients}
          simulation={simulation}
          dispatch={dispatch}
        />
        <Thumbnails coefficients={coefficients} simulation={simulation} />
      </main>
      <ControlPanel state={state} dispatch={dispatch} />
    </div>
  );
}
