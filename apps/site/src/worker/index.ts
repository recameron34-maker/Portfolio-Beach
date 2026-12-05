/**
 * The website's Worker entry module (wrangler.toml, `main`). The runtime reads every export of
 * this module as a handler, so it exports the handler object and nothing else: a constant or a
 * helper exported here stops the Worker from starting. The logic and its constant are in
 * handler.ts.
 */
import { handleRequest } from './handler.js';

export default { fetch: handleRequest };
