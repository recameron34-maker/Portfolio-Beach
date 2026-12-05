import type { CSSProperties, ReactNode } from 'react';
import { Stamp } from './marks/Stamp.js';

/**
 * The product's mark and name (docs/06 section 2, decision 0029): the stamp's small drawing, a
 * perforated stamp of the sun on the water, then "Portfolio Beach". The stamp is decoration, so the
 * name is what a reader hears. 20px in the rail and the sign-in bar, 24px at phone width; styles.css
 * reads the size (--pb-wordmark-stamp) to set the stamp's paper on the text edge.
 */
export function Wordmark({ size = 20 }: { size?: number }): ReactNode {
  return (
    <span
      className="pb-wordmark-lockup"
      style={{ '--pb-wordmark-stamp': `${size}px` } as CSSProperties}
    >
      <Stamp size={size} drawing="small" />
      <span className="pb-wordmark-name">Portfolio Beach</span>
    </span>
  );
}
