import { z } from 'zod';

/*
 * A page's policy lets no text become a program, and zod tries that once, as the first object is
 * described to it. Told so before anything else runs, it does not try: this is the entry's first
 * import, as in the engine's worker.
 */
z.config({ jitless: true });
