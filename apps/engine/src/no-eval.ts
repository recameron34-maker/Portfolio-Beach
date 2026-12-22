import { z } from 'zod';

/*
 * The page's policy lets no text become a program, and zod tries that when it is first asked to
 * check something. Told so before anything else runs, it does not try: this is the worker's
 * first import.
 */
z.config({ jitless: true });
