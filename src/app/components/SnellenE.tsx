/**
 * The Snellen letter E on its standard 5 by 5 grid: three bars and a spine, each
 * stroke one fifth of the letter's height. A 6/6 (20/20) letter is 5 arcminutes
 * tall, so each stroke is 1 arcminute.
 *
 * Only a placeholder for the shell: the real optotype is drawn on the PSF's
 * angular grid in stage 7 so that it can be blurred physically.
 */

interface SnellenEProps {
  /** Rendered height in CSS pixels. */
  size: number;
}

export function SnellenE({ size }: SnellenEProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 5 5" aria-label="Letter E" role="img">
      <rect x="0" y="0" width="1" height="5" fill="currentColor" />
      <rect x="0" y="0" width="5" height="1" fill="currentColor" />
      <rect x="0" y="2" width="5" height="1" fill="currentColor" />
      <rect x="0" y="4" width="5" height="1" fill="currentColor" />
    </svg>
  );
}
