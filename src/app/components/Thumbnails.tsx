import type { ReactNode } from 'react';
import type { CoefficientSet } from '../../core/wavefront';
import { WavefrontCanvas } from './WavefrontCanvas';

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

export function Thumbnails({ coefficients }: { coefficients: CoefficientSet }) {
  return (
    <section className="thumbnails" aria-label="Underlying physics">
      <Thumbnail title="Point of light" caption="How the eye images a single star — stage 8" />
      <Thumbnail title="Wavefront" caption="Red runs ahead, blue lags behind">
        <WavefrontCanvas coefficients={coefficients} />
      </Thumbnail>
    </section>
  );
}
