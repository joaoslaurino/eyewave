import { useEffect, useRef } from 'react';
import { luminance } from '../../render/colormap';
import { paintField } from '../../render/field';

interface SceneCanvasProps {
  /** Linear light in [0, 1], `size` by `size`, row 0 at the top. */
  image: Float64Array;
  size: number;
  label: string;
  className?: string;
}

/**
 * Paints a simulated scene as physical light, encoded for the screen.
 *
 * The canvas holds one pixel per sample and CSS scales it up; the browser's
 * smooth interpolation suits an optical image, which has no hard pixels.
 */
export function SceneCanvas({ image, size, label, className }: SceneCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas) paintField(canvas, image, size, luminance, { min: 0, max: 1 });
  }, [image, size]);

  return <canvas ref={canvasRef} className={className ?? 'scene-canvas'} role="img" aria-label={label} />;
}
