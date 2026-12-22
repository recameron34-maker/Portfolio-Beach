import pino from 'pino';
import { redactDeep } from '@pb/api/dist/common/logging.js';
import type { Logger } from '@pb/api/dist/common/logging.js';

/**
 * The engine's log in the browser: warnings and errors, in the console of the person's own page.
 * It leaves out what the API's own log leaves out (SEC-11.4), which pino's browser build would
 * not do from the API's settings.
 */
export const pageLogger = (): Logger =>
  pino({
    level: 'warn',
    browser: { write: (line) => console.warn(JSON.stringify(redactDeep(line))) },
  });
