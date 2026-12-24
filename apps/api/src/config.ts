import { UTC, knowsZone } from '@pb/calc';
import { z } from 'zod';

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
  /** The time zone the server counts its days in, by its name (decision 0041, D47). */
  PB_TIME_ZONE: z
    .string()
    .refine(knowsZone, 'Give a time zone by its name, America/Chicago for one, or leave it out')
    .default(UTC),
  PB_LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'silent']).default('info'),
  PB_VERSION: z.string().default('0.1.0'),
});
export type ApiConfig = z.infer<typeof configSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ApiConfig {
  return configSchema.parse(env);
}
