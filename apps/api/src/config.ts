import { CONNECTION_NAME, installationName } from '@pb/contracts';
import { z } from 'zod';

/** The name of an implementation in the registry; anything else is refused before it is echoed in a refusal. */
const implementationName = z.string().regex(CONNECTION_NAME);

/** Runtime configuration from the environment. No secrets are read here (SEC-4.6, docs/16). */
export const configSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(0).max(65535).default(3001),
  PB_DATABASE_URL: z.string().optional(),
  PB_PGLITE_DIR: z.string().default('.pglite/dev'),
  /** Prototype only. The production guard refuses 'true' when NODE_ENV is production. */
  PB_MOCK_IDENTITY: z.enum(['true', 'false']).default('true'),
  PB_MOCK_USERS: z.string().default('.synthetic/dataset.json'),
  PB_CONFIG_DIR: z.string().default('config'),
  PB_DOCUMENT_ROOT: z.string().default('.synthetic/documents'),
  PB_ACCOUNTING_ROOT: z.string().default('.synthetic/accounting'),
  /** Prototype only: where the stand-in mail adapter reads its mailbox of made-up messages (docs/14 section 5). */
  PB_MAIL_ROOT: z.string().default('.synthetic/mail'),
  /** Drop folders: weekly values under <root>/weekly, ops workbooks under <root>/ops-drop, look-through extracts under <root>/lookthrough. */
  PB_DROP_ROOT: z.string().default('.synthetic/drops'),
  PB_LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'silent']).default('info'),
  PB_VERSION: z.string().default('0.1.0'),
  /*
   * Which implementation each connection of config/connections.json uses (decision 0028, D2):
   * one setting per connection, named by connectionSettingName, unset for the registry's
   * default. No default here: the registry holds it. A test holds these names to the registry's
   * keys (connections/selection.test.ts).
   */
  /*
   * The installation's name in config/data_clearance.json (decision 0028, D24). Unset, or a name
   * the file does not hold, reads the top-level record: synthetic data only, every gate closed.
   */
  PB_INSTALLATION: installationName.optional(),
  PB_CONNECTION_SIGN_IN: implementationName.optional(),
  PB_CONNECTION_DOCUMENTS: implementationName.optional(),
  PB_CONNECTION_POWER_BI: implementationName.optional(),
  PB_CONNECTION_TEAM_WORKBOOKS: implementationName.optional(),
  PB_CONNECTION_TEAM_TABLES: implementationName.optional(),
});
export type ApiConfig = z.infer<typeof configSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ApiConfig {
  return configSchema.parse(env);
}
