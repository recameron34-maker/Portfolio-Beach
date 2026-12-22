import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { configFiles } from '../config-files.js';

/** A folder with the private portal's configuration, as the worker has it in memory. */
export function configFolder(): { path: string; remove: () => void } {
  const path = mkdtempSync(join(tmpdir(), 'pb-engine-config-'));
  for (const [name, text] of Object.entries(configFiles())) writeFileSync(join(path, name), text);
  return { path, remove: () => rmSync(path, { recursive: true, force: true }) };
}
