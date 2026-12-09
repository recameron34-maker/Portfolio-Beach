import { stampInline } from '../../scripts/lib/stamp.mjs';
import { trusted } from './html.js';
import type { Markup } from './html.js';

/**
 * The product's mark beside its name: the stamp (decisions 0029 and 0030), the web app's own tab
 * icon set inline (scripts/lib/stamp.mjs), in its own colours in both themes. Decorative: the name
 * beside it is what a reader hears. Each place on a page names its slot, so every id stays unique.
 */
export function mark(size: number, slot: string): Markup {
  return trusted(stampInline(size, slot));
}
