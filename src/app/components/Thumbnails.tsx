import type { ReactNode } from 'react';
import type { CoefficientSet } from '../../core/wavefront';
import type { SimulationResult } from '../simulation';
import { WavefrontCanvas } from './WavefrontCanvas';
import { SceneCanvas } from './SceneCanvas';

function Thumbnail({ title, caption, children }: { title: string; caption: string; children?: ReactNode }) {
  return (
    <div className="thumbnail">
      <span className="thumbnail-image">{children}</span>
      <span className="thumbnail-text">
        <strong>{title}</strong>
        <span>{caption}</span>
      </span>
    </div>
  );
}

interface ThumbnailsProps {
  coefficients: CoefficientSet;
  simulation: SimulationResult;
}

export function Thumbnails({ coefficients, simulation }: ThumbnailsProps) {
  return (
    <section className="thumbnails" aria-label="Underlying physics">
      <Thumbnail title="Point of light" caption="How this eye images a single star, 16′ across">
        {!simulation.outOfRange && (
          <SceneCanvas
            image={simulation.psf}
            size={Math.sqrt(simulation.psf.length)}
            label="Image of a point of light"
            className="thumbnail-canvas"
          />
        )}
      </Thumbnail>
      <Thumbnail title="Wavefront" caption="Red runs ahead, blue lags behind">
        <WavefrontCanvas coefficients={coefficients} />
      </Thumbnail>
    </section>
  );
}
