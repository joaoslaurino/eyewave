/** Runs the simulator off the main thread, so sliders never wait for the optics. */

import { Simulator } from './simulation';

const simulator = new Simulator();

self.onmessage = ({ data }: MessageEvent<Parameters<Simulator['run']>>) => {
  self.postMessage(simulator.run(...data));
};
