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
 * copy: null when it starts, else what stopped it. The copy leaves out config/local, which is
 * gitignored and holds an installation's own values and the deny-list of docs/10, so nothing of
 * it is ever copied out. The copy is `<root>/config` beside the scratch roots, and the whole root
 * is removed whatever happens.
 */
export async function startOverConfig(
  db: DbHandle,
  change: (configDir: string) => void,
  logger: Logger = createLogger('silent'),
): Promise<unknown> {
  const root = mkdtempSync(join(tmpdir(), 'pb-start-'));
  try {
    const dir = join(root, 'config');
    cpSync(CONFIG, dir, {
      recursive: true,
      filter: (source) => relative(CONFIG, source).split(sep)[0] !== 'local',
    });
    change(dir);
    return await buildRuntime(
      loadConfig({
        NODE_ENV: 'test',
        PB_LOG_LEVEL: 'silent',
        PB_CONFIG_DIR: dir,
        PB_DOCUMENT_ROOT: join(root, 'documents'),
        PB_ACCOUNTING_ROOT: join(root, 'accounting'),
        PB_DROP_ROOT: join(root, 'drops'),
        PB_MAIL_ROOT: join(root, 'mail'),
      }),
      { db, logger, mockUsers: [] },
    ).then(
      () => null,
      (error: unknown) => error,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
