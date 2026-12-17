/**
 * SHA-256 over text or bytes for the simulation (lock hashes, intake content hashes, workbook
 * template signatures): the web app's one hash (lib/sha256.ts), through SubtleCrypto. Browsers
 * offer it only in secure contexts (https or localhost); a route that needs it answers 503
 * elsewhere rather than inventing a hash.
 */
export { sha256Hex, subtleCrypto } from '../lib/sha256.js';
