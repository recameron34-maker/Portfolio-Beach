import type { AppRole } from '@pb/db';

/**
 * Every adapter says what it is. The production guard refuses `mock` (docs/17 section 6,
 * SEC-17.6). `absent` is nothing connected (decision 0028, D3): it holds no data and every call
 * fails with `not_connected`, so production allows it.
 */
export interface AdapterInfo {
  name: string;
  kind: 'mock' | 'real' | 'absent';
  /** Feature flag key that acts as this adapter's kill switch (docs/17 section 5). */
  killSwitch: string;
}

export interface HealthStatus {
  ok: boolean;
  detail?: string;
}

export interface Adapter {
  readonly info: AdapterInfo;
  healthCheck(): Promise<HealthStatus>;
}

export interface Principal {
  userId: string;
  externalId: string;
  displayName: string;
  roles: AppRole[];
  clientIds: string[];
}

export interface IdentityProvider extends Adapter {
  /** Resolves a bearer credential to a principal, or null when it is not valid. */
  authenticate(credential: string): Promise<Principal | null>;
}

export interface DocumentRef {
  id: string;
  name: string;
  folder: string;
  sizeBytes: number;
  contentHash: string;
  modifiedAt: string;
}

export interface DocumentStore extends Adapter {
  list(folder: string): Promise<DocumentRef[]>;
  read(id: string): Promise<Uint8Array>;
  put(folder: string, name: string, bytes: Uint8Array): Promise<DocumentRef>;
}

/** Mail metadata plus the body for in-memory processing only. The body is never persisted (SEC-6.4). */
export interface MailMessage {
  /**
   * The same id in every mailbox that holds the message (the message's own id, never one scoped
   * to a mailbox): capture stores one interaction per id, whoever captures it, and a removed
   * message is never captured again by anyone. An adapter whose source gives mailbox-scoped ids
   * maps them before it answers.
   */
  id: string;
  receivedAt: string;
  from: string;
  to: string[];
  subject: string;
  body: string;
  isInternalOnly: boolean;
}

/**
 * A prototype port, served by the fixture adapter alone. It names a mailbox by address, which
 * only mailbox-wide access can answer for a real mailbox; rule 3 and decision 0028 (D28) allow
 * delegated access only. The decision record of a real adapter replaces this call with one that
 * takes the signed-in person's delegated context and no address, before any route is built on it
 * (decision 0032).
 */
export interface MailSource extends Adapter {
  listMessages(mailbox: string, sinceIso: string): Promise<MailMessage[]>;
}

export interface FileRef {
  id: string;
  name: string;
  receivedAt: string;
}

export interface AccountingSystem extends Adapter {
  listExports(): Promise<FileRef[]>;
  readExport(id: string): Promise<string>;
  writeUpload(name: string, csv: string): Promise<FileRef>;
}

/**
 * A folder where files are dropped for an intake (the weekly report values, the operations
 * workbooks). The id is the adapter's own; a caller lists, then reads by id, as text for a CSV or
 * as bytes for a workbook.
 */
export interface FileDrop extends Adapter {
  listFiles(): Promise<FileRef[]>;
  readText(id: string): Promise<string>;
  readBytes(id: string): Promise<Uint8Array>;
}

export interface ExposureRow {
  investmentNumber: string | null;
  companyName: string;
  sector: string;
  geography: string;
  exposureAtCost: string;
  exposureAtNav: string;
  asOf: string;
}

export interface LookThroughProvider extends Adapter {
  fetchExposures(asOf: string): Promise<ExposureRow[]>;
}

export interface AiRequest {
  /** Prompt registry id and version (packages/ai). Logged; never the content. */
  promptId: string;
  promptVersion: string;
  /** Delimited, redacted input. Treated as data by the system prompt (SEC-8.3). */
  input: string;
  /** Tools are never offered for extraction (SEC-8.3). */
  tools?: never;
  maxTokens?: number;
}

export interface AiResponse<T> {
  output: T;
  modelId: string;
  tokensIn: number;
  tokensOut: number;
  latencyMs: number;
}

export interface OutputSchema<T> {
  parse(value: unknown): T;
}

export interface AiModelClient extends Adapter {
  complete<T>(request: AiRequest, schema: OutputSchema<T>): Promise<AiResponse<T>>;
}

export interface IndexPoint {
  date: string;
  level: string;
}

export interface BenchmarkProvider extends Adapter {
  indexSeries(code: string, from: string, to: string): Promise<IndexPoint[]>;
}

/** Reads kill switches (ops.feature_flag in the app). */
export interface KillSwitchReader {
  isEnabled(key: string): Promise<boolean>;
}
