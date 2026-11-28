import { useEffect, useState, type RefObject } from 'react';

/**
 * The shorter side of an element in CSS pixels, kept up to date as the window
 * is resized. A square image drawn with `object-fit: contain` fills exactly that
 * much, whichever way the box is stretched. ResizeObserver reports layout
 * changes without polling.
 */
export function useElementSide(ref: RefObject<HTMLElement | null>): number {
  const [side, setSide] = useState(0);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    setSide(Math.min(element.clientWidth, element.clientHeight));
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSide(Math.min(entry.contentRect.width, entry.contentRect.height));
    });
    observer.observe(element);
    // An effect may return a clean-up, run when the component goes away.
    return () => observer.disconnect();
  }, [ref]);

  return side;
}
