import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { approvedStatistic } from '@pb/contracts';
import type { ApprovedStatistic, ReportTemplates, StatisticName } from '@pb/contracts';
import type { AppRole } from '@pb/db';
import { loadSyntheticDataset } from '@pb/db';
import { createTestDb } from '@pb/db/testing';
import { generateDataset, generateDocuments, generateMailbox, mailboxFiles } from '@pb/synthetic';
import type { DocumentSet, Mailbox, SyntheticDocument } from '@pb/synthetic';
import type { SyntheticDataset } from '@pb/db';
import { FixedClock } from '@pb/adapters';
import { createApp } from '../app.js';
import { buildRuntime } from '../composition.js';
import type { Runtime } from '../composition.js';
import type { BookFileReader } from '../book/reader.js';
import { createLogger } from '../common/logging.js';
import { loadConfig } from '../config.js';

export interface Harness {
  app: INestApplication;
  runtime: Runtime;
  dataset: SyntheticDataset;
  /** The synthetic document set written to PB_DOCUMENT_ROOT before the runtime was built; its expectations drive assertions. */
  documents: DocumentSet;
  /** The documents a test added to the inbox beside the set (HarnessOptions.extraDocuments); none by default. */
  extraDocuments: SyntheticDocument[];
  /** The mailbox of made-up messages written to PB_MAIL_ROOT before the runtime was built; the stand-in mail adapter serves it. */
  mailbox: Mailbox;
  http: () => request.Agent;
  /** Bearer credential for the first user holding a role (or the named external id). */
  as: (roleOrExternalId: string) => string;
  /** Closes the app and the database, then removes the scratch folder under the system temp folder. */
  close: () => Promise<void>;
}

export interface HarnessOptions {
  /** Top-level keys of config/definitions.json to leave out, to prove a missing key is a 500. */
  withoutDefinitions?: readonly string[];
  /** Replaces config/accounting_layout.json, to prove a malformed layout is a 500. */
  accountingLayout?: unknown;
  /** Feature flags switched on through the flags endpoint as platform_admin once the app is up (audited), such as 'ai.extraction'. */
  enableFlags?: readonly string[];
  /**
   * Documents written into the inbox beside the synthetic set, each with its truth sidecar,
   * before the runtime is built: statements the seed does not hold (lines that do not tie, a
   * name that does not link), written with the generator's own builder so the prototype
   * extractor answers them like any other document.
   */
  extraDocuments?: (dataset: SyntheticDataset) => SyntheticDocument[];
  /**
   * People added to the dataset before it is loaded, each with roles and client entitlements the
   * seed gives nobody: a person who holds two roles, say. They sign in like any other user.
   */
  extraUsers?: (dataset: SyntheticDataset) => SyntheticDataset['users'];
  /**
   * Changes the report templates as loaded and linted from config before the app is built: a
   * mark config does not hold yet, say, such as the element kind a template lets be overridden.
   */
  reportTemplates?: (templates: ReportTemplates) => ReportTemplates;
  /** The people and nothing else on record: no deal, document or message, as a team starts. */
  emptyBook?: boolean;
  /** Stands in for the reader of the team's own files: a test hands in rows, not a workbook. */
  bookReader?: BookFileReader;
  /** The moment it is and the time zone its days are counted in: noon of the as-of date, in UTC, when a test does not say. */
  clock?: (asOf: string) => FixedClock;
}

/** The dataset with its people alone, none of them entitled to a client that is not there. */
function peopleOnly(dataset: SyntheticDataset): SyntheticDataset {
  const alone = structuredClone(dataset);
  for (const [key, value] of Object.entries(alone))
    if (key !== 'users' && Array.isArray(value)) value.length = 0;
  for (const user of alone.users) user.clientIds = [];
  alone.scenarios = {};
  return alone;
}

/**
 * Writes a document set the way `pnpm synth:documents` does: every file under inbox/ (both names
 * of the duplicate pair) and one truth sidecar per content hash under truth/, so the composition
 * loads the truths and the local folder store lists the inbox.
 */
export function writeDocumentRoot(root: string, set: DocumentSet): void {
  const inbox = join(root, 'inbox');
  const truth = join(root, 'truth');
  mkdirSync(inbox, { recursive: true });
  mkdirSync(truth, { recursive: true });
  const written = new Set<string>();
  for (const doc of set.documents) {
    writeFileSync(join(inbox, doc.fileName), doc.bytes);
    if (written.has(doc.truth.contentHash)) continue;
    written.add(doc.truth.contentHash);
    writeFileSync(
      join(truth, `${doc.truth.contentHash}.json`),
      `${JSON.stringify(doc.truth, null, 2)}\n`,
    );
  }
}

/** An API over a fresh in-memory database seeded with the small synthetic profile. */
export async function startHarness(options: HarnessOptions = {}): Promise<Harness> {
  const made = generateDataset({ profile: 'small', seed: 42 });
  const dataset = options.emptyBook === true ? peopleOnly(made) : made;
  // Added before the load, so the database and the sign-in both know them.
  dataset.users.push(...(options.extraUsers?.(dataset) ?? []));
  const db = await createTestDb();
  await loadSyntheticDataset(db, dataset);
  const scratch = mkdtempSync(join(tmpdir(), 'pb-api-'));
  const config = loadConfig({
    NODE_ENV: 'test',
    PB_LOG_LEVEL: 'silent',
    PB_CONFIG_DIR: new URL('../../../../config/', import.meta.url).pathname,
    PB_DOCUMENT_ROOT: join(scratch, 'documents'),
    PB_ACCOUNTING_ROOT: join(scratch, 'accounting'),
    PB_DROP_ROOT: join(scratch, 'drops'),
    PB_MAIL_ROOT: join(scratch, 'mail'),
  });
  // The document root is written before the runtime is built, so the composition loads the
  // truths and registers the prototype models over them.
  const documents = generateDocuments(made);
  if (options.emptyBook === true) documents.documents = [];
  const extraDocuments = options.extraDocuments?.(dataset) ?? [];
  writeDocumentRoot(config.PB_DOCUMENT_ROOT, {
    documents: [...documents.documents, ...extraDocuments],
    expectations: documents.expectations,
  });
  // The mailbox, the way `pnpm synth` writes it: the door to the stand-ins reads it at startup.
  const mailbox = generateMailbox(made);
  if (options.emptyBook === true) Object.assign(mailbox, { messages: [], summaries: {} });
  mkdirSync(config.PB_MAIL_ROOT, { recursive: true });
  for (const file of mailboxFiles(mailbox))
    writeFileSync(join(config.PB_MAIL_ROOT, file.fileName), file.json);
  const runtime = await buildRuntime(config, {
    db,
    logger: createLogger('silent'),
    clock: options.clock?.(dataset.asOf) ?? new FixedClock(`${dataset.asOf}T12:00:00Z`),
    ...(options.bookReader === undefined ? {} : { bookReader: options.bookReader }),
    mockUsers: dataset.users.map((u) => ({
      id: u.id,
      externalId: u.externalId,
      displayName: u.displayName,
      roles: u.roles,
      clientIds: u.clientIds,
    })),
  });
  const dropped = new Set(options.withoutDefinitions ?? []);
  runtime.definitions = Object.fromEntries(
    Object.entries(runtime.definitions).filter(([key]) => !dropped.has(key)),
  );
  if ('accountingLayout' in options) runtime.accountingLayout = options.accountingLayout;
  if (options.reportTemplates !== undefined)
    runtime.reportTemplates = options.reportTemplates(runtime.reportTemplates);
  const app = await createApp(runtime);
  const server = app.getHttpServer() as Parameters<typeof request>[0];
  const as = (roleOrExternalId: string): string => {
    const byId = dataset.users.find((u) => u.externalId === roleOrExternalId);
    const user = byId ?? dataset.users.find((u) => u.roles.includes(roleOrExternalId as AppRole));
    if (!user) throw new Error(`no user for ${roleOrExternalId}`);
    return `Bearer ${user.externalId}`;
  };
  for (const key of options.enableFlags ?? []) {
    await request(server)
      .patch(`/api/v1/flags/${key}`)
      .set('authorization', as('platform_admin'))
      .set('x-request-id', `req-harness-flag-${key}`)
      .send({ enabled: true, reason: 'enabled by the test harness' })
      .expect(200);
  }
  return {
    app,
    runtime,
    dataset,
    documents,
    extraDocuments,
    mailbox,
    http: () => request(server),
    as,
    close: async () => {
      await app.close();
      await db.close();
      rmSync(scratch, { recursive: true, force: true });
    },
  };
}

/**
 * An Approved statistic of the register (decision 0031, As built: Group E): investor relations
 * (ir.one) propose it as of a quarter end and an approver who did not propose it (head.one)
 * approves it, both through the API. Generation cites the latest Approved statistic not after a
 * package's period end and refuses without one, so a test that generates a package for a quarter
 * before the seeded statistic's approves one as of that quarter first.
 */
export async function approveStatistic(
  h: Harness,
  asOf: string,
  expiresAt = '2030-06-30',
  name: StatisticName = 'co_investments_completed',
): Promise<ApprovedStatistic> {
  const post = (who: string, path: string, body: object) =>
    h
      .http()
      .post(path)
      .set('authorization', h.as(who))
      .set('idempotency-key', randomUUID())
      .send(body);
  const register = '/api/v1/approved-statistics';
  const proposal = approvedStatistic.parse(
    (await post('ir.one', register, { name, asOf, expiresAt }).expect(201)).body,
  );
  return approvedStatistic.parse(
    (
      await post('head.one', `${register}/${proposal.id}/commands`, { command: 'approve' }).expect(
        200,
      )
    ).body,
  );
}
