import { useEffect, useRef, useState } from 'react';
import type { SimulationResult, Simulator } from './simulation';

type Request = Parameters<Simulator['run']>;

/**
 * Simulates in a worker and returns the latest finished result, null at first.
 *
 * One frame is computed at a time. Requests made meanwhile replace each other,
 * so after a fast drag the worker jumps to where the slider is now.
 */
export function useSimulation(...request: Request): SimulationResult | null {
  const [result, setResult] = useState<SimulationResult | null>(null);
  const ask = useRef<(request: Request) => void>(null);

  useEffect(() => {
    const worker = new Worker(new URL('./simulation.worker.ts', import.meta.url), { type: 'module' });
    let busy = false;
    let next: Request | null = null;
    ask.current = (wanted) => {
      if (busy) next = wanted;
      else worker.postMessage(wanted);
      busy = true;
    };
    worker.onmessage = ({ data }: MessageEvent<SimulationResult>) => {
      setResult(data);
      busy = false;
      const waiting = next;
      next = null;
      if (waiting) ask.current?.(waiting);
    };
    worker.onerror = (event) => {
      // Surface it like any render error instead of freezing on the last image.
      setResult(() => {
        throw new Error(`Simulation failed: ${event.message}`);
      });
    };
    return () => worker.terminate();
  }, []);

  useEffect(() => ask.current?.(request), request);

  return result;
}
