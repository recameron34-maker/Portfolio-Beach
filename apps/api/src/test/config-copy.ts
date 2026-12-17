import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DbHandle } from '@pb/db';
import { createLogger } from '../common/logging.js';
import type { Logger } from '../common/logging.js';
import { buildRuntime } from '../composition.js';
import { loadConfig } from '../config.js';

const CONFIG = fileURLToPath(new URL('../../../../config/', import.meta.url));

/**
 * Builds the runtime over a copy of the committed config folder, once `change` has edited the
 * copy, with the settings given on top of the scratch roots: null when it starts, else what
 * stopped it. The copy leaves out config/local, which is
 * gitignored and holds an installation's own values and the deny-list of docs/10, so nothing of
 * it is ever copied out. The copy is `<root>/config` beside the scratch roots, and the whole root
 * is removed whatever happens.
 */
export async function startOverConfig(
  db: DbHandle,
  change: (configDir: string) => void,
  logger: Logger = createLogger('silent'),
  settings: Readonly<Record<string, string>> = {},
): Promise<unknown> {
  const root = mkdtempSync(join(tmpdir(), 'pb-start-'));
  try {
    const dir = join(root, 'config');
    cpSync(CONFIG, dir, {
      recursive: true,
      filter: (source) => relative(CONFIG, source).split(sep)[0] !== 'local',
    });
    change(dir);
    const env = {
      NODE_ENV: 'test',
      PB_LOG_LEVEL: 'silent',
      PB_CONFIG_DIR: dir,
      PB_DOCUMENT_ROOT: join(root, 'documents'),
      PB_ACCOUNTING_ROOT: join(root, 'accounting'),
      PB_DROP_ROOT: join(root, 'drops'),
      PB_MAIL_ROOT: join(root, 'mail'),
      ...settings,
    };
    return await buildRuntime(loadConfig(env), {
      db,
      logger,
      mockUsers: [],
      // The settings a case gives are the whole environment the start reads, so nothing of the
      // process's own environment reaches it.
      ...(Object.keys(settings).length === 0 ? {} : { env }),
    }).then(
      () => null,
      (error: unknown) => error,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
