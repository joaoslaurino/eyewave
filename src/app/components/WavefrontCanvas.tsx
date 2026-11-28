import { useEffect, useMemo, useRef } from 'react';
import {
  createPupilGrid,
  createZernikeBasis,
  evaluateWavefront,
  expandToImage,
  type CoefficientSet,
} from '../../core/wavefront';
import { coolWarm } from '../../render/colormap';
import { paintField, symmetricRange } from '../../render/field';
import { MAX_ORDER } from '../state/eye';

const SIZE = 96;

/**
 * The wavefront error map, painted from the physics core.
 *
 * Canvas drawing is outside React's model: React describes elements, it does
 * not paint pixels. So the component renders an empty <canvas>, keeps a
 * reference to it, and paints in an effect after React has placed it on the page.
 */
export function WavefrontCanvas({ coefficients }: { coefficients: CoefficientSet }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // The basis depends only on the grid, which never changes: build it once.
  const sampling = useMemo(() => {
    const grid = createPupilGrid(SIZE);
    return {
      grid,
      basis: createZernikeBasis(grid, MAX_ORDER),
      packed: new Float64Array(grid.insideCount),
      image: new Float64Array(SIZE * SIZE),
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const { grid, basis, packed, image } = sampling;
    evaluateWavefront(basis, coefficients, packed);
    expandToImage(grid, packed, Number.NaN, image);
    paintField(canvas, image, SIZE, coolWarm, symmetricRange(image));
  }, [coefficients, sampling]);

  return <canvas ref={canvasRef} className="wavefront-canvas" aria-label="Wavefront error map" />;
}
