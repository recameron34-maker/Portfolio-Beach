import { z } from 'zod';

/**
 * A name an installation's values file gives: an empty value reads as unset (the registry's
 * default, or the top-level clearance record). Its shape is checked by the selection at start,
 * which refuses a malformed value in words beside every other offender and never echoes it
 * (connections/selection.ts).
 */
const settingName = z.preprocess(
  (value) => (value === '' ? undefined : value),
  z.string().optional(),
);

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
  PB_INSTALLATION: settingName,
  PB_CONNECTION_SIGN_IN: settingName,
  PB_CONNECTION_DOCUMENTS: settingName,
  PB_CONNECTION_POWER_BI: settingName,
  PB_CONNECTION_TEAM_WORKBOOKS: settingName,
  PB_CONNECTION_TEAM_TABLES: settingName,
});
export type ApiConfig = z.infer<typeof configSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ApiConfig {
  return configSchema.parse(env);
}
