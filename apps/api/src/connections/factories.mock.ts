import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { AdapterSet, MailMessage } from '@pb/adapters';
import {
  FixtureMailSource,
  LocalFolderAccountingSystem,
  LocalFolderDocumentStore,
  LocalFolderDrop,
  LocalFolderLookThroughProvider,
  MockAiClient,
  MockIdentityProvider,
  SyntheticBenchmarkProvider,
} from '@pb/adapters/mocks';
import type { MockUser } from '@pb/adapters/mocks';
import { fixtureExtractor, fixtureSummarizer, keywordClassifier, parseTruth } from '@pb/ai';
import type { Truth } from '@pb/ai';
import { dropFolders, loadMockUsers } from '../composition.js';
import type { ApiConfig } from '../config.js';

/*
 * The one door to the stand-ins (decision 0028, D5; docs/17 section 6). This is the only source
 * file of the API that imports the mock entry point of the adapter package, and composition
 * loads it by dynamic import, never statically: an image built without this file and without
 * that entry point holds no stand-in at all. A source scan (test/stand-ins.test.ts) fails if any
 * other file imports the entry point, or loads this one in any other way.
 *
 * Everything a stand-in needs is done here: taking the made-up people, creating the folders the
 * folder stand-ins read, building one stand-in for each slot, loading the truth sidecars and
 * registering the prototype models. That holds for a stand-in a caller built too: its people and
 * its prototype models are asked for here (madeUpPeopleOf, prototypeModelsFor). Until slice S20
 * every slot of the adapter set is built here; from S5 the registry decides, slot by slot, which
 * ones are.
 */

/** A made-up person of the stand-in sign-in, for the files that may not import the mock entry point. */
export type { MockUser };

/** What composition gets through the door. */
export interface StandIns {
  /** One stand-in for every slot of the adapter set but the clock. */
  adapters: Omit<AdapterSet, 'clock'>;
  /** The made-up people, exactly as the stand-in sign-in lists them. */
  mockUsers: readonly MockUser[];
  /**
   * Loads the truth sidecars under the document root and registers the prototype models on the
   * AI client in use, when that client is the stand-in. Composition calls it after the
   * production guard, as it always has, and keeps the truths it answers.
   */
  prototypeModels(ai: AdapterSet['ai']): ReadonlyMap<string, Truth>;
}

const CONTENT_HASH_FILE = /^[0-9a-f]{64}\.json$/;

/**
 * The truth sidecars the synthetic document set wrote next to its inbox, keyed by content hash
 * (the file's base name): what the fixture-backed extractor answers for each document. A
 * missing folder means no fixtures, which is fine until documents are generated; a sidecar that
 * does not parse stops the process by name, since a half-read fixture would fail every run of
 * that document for no visible reason.
 */
export function loadTruths(documentRoot: string): Map<string, Truth> {
  const folder = join(documentRoot, 'truth');
  const truths = new Map<string, Truth>();
  if (!existsSync(folder)) return truths;
  for (const name of readdirSync(folder).sort()) {
    if (!CONTENT_HASH_FILE.test(name)) continue;
    try {
      truths.set(
        name.slice(0, -5),
        parseTruth(JSON.parse(readFileSync(join(folder, name), 'utf8'))),
      );
    } catch (error) {
      throw new Error(
        `truth sidecar is not usable (truth/${name}): ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
  }
  return truths;
}

const mailMessage = z.strictObject({
  id: z.string().min(1),
  receivedAt: z.string().min(1),
  from: z.string().min(1),
  to: z.array(z.string().min(1)),
  subject: z.string(),
  body: z.string(),
  isInternalOnly: z.boolean(),
});

/** A file of the mailbox folder as parsed JSON, or undefined when the folder or the file is not there. */
function mailFile(mailRoot: string, name: string): unknown {
  const path = join(mailRoot, name);
  if (!existsSync(path)) return undefined;
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new Error(`mail fixture is not usable (${name})`, { cause: error });
  }
}

/**
 * The mailbox of made-up messages the synthetic generator wrote (docs/14 section 5): what the
 * stand-in mail adapter serves. Bodies stay in memory. A missing file means an empty mailbox; a
 * file that does not parse stops the process by name.
 */
export function loadMailbox(mailRoot: string): MailMessage[] {
  const raw = mailFile(mailRoot, 'messages.json');
  if (raw === undefined) return [];
  const parsed = z.array(mailMessage).safeParse(raw);
  if (!parsed.success) throw new Error('mail fixture is not usable (messages.json)');
  return parsed.data;
}

/** The summaries the prototype summarizer answers, by message key; none when the file is not there. */
export function loadSummaries(mailRoot: string): Map<string, string> {
  const raw = mailFile(mailRoot, 'summaries.json');
  if (raw === undefined) return new Map();
  const parsed = z.record(z.string(), z.string()).safeParse(raw);
  if (!parsed.success) throw new Error('mail fixture is not usable (summaries.json)');
  return new Map(Object.entries(parsed.data));
}

/**
 * The prototype models behind the mock client (decisions 0012 and 0023): the keyword classifier
 * answers the document_classifier prompt from the input, and the fixture extractor answers the
 * two extraction prompts (quarterly_extraction, capital_account_extraction) from the recorded
 * truth of the document's content hash. A client that is not the mock is left as it is.
 */
export function registerPrototypeModels(
  ai: AdapterSet['ai'],
  truths: ReadonlyMap<string, Truth>,
  summaries: ReadonlyMap<string, string> = new Map(),
): void {
  if (!(ai instanceof MockAiClient)) return;
  // The interaction summary (docs/04 M6): the recorded summary of the message key, never a guess.
  ai.register('interaction_summary', fixtureSummarizer(summaries));
  ai.register('document_classifier', keywordClassifier);
  ai.register('quarterly_extraction', fixtureExtractor(truths));
  ai.register('capital_account_extraction', fixtureExtractor(truths));
}

/**
 * The made-up people of a sign-in that this door did not build: its own list when a caller gave
 * the stand-in sign-in, and none for anything else. Composition asks here because no other file
 * of the API may name the stand-in's class.
 */
export function madeUpPeopleOf(identity: AdapterSet['identity']): readonly MockUser[] {
  return identity instanceof MockIdentityProvider ? identity.listUsers() : [];
}

/**
 * Loads the truth sidecars under the document root and registers the prototype models on the
 * client given, when that client is the stand-in: for the door's own client, and for a stand-in
 * client a caller built.
 */
export function prototypeModelsFor(
  config: ApiConfig,
  ai: AdapterSet['ai'],
): ReadonlyMap<string, Truth> {
  const truths = loadTruths(config.PB_DOCUMENT_ROOT);
  registerPrototypeModels(ai, truths, loadSummaries(config.PB_MAIL_ROOT));
  return truths;
}

/**
 * Builds the stand-ins of an installation. The made-up people are the ones given, else the users
 * block of the synthetic dataset at PB_MOCK_USERS, so the role switcher and the seeded database
 * agree. Outside production the folders the folder stand-ins read are created; in production
 * nothing is created, and the production guard refuses every stand-in built here.
 */
export function openStandIns(config: ApiConfig, given?: readonly MockUser[]): StandIns {
  const users = given ?? loadMockUsers(config.PB_MOCK_USERS);
  const drops = dropFolders(config.PB_DROP_ROOT);
  if (config.NODE_ENV !== 'production') {
    // Local folder mocks need their roots; creating them is harmless on a developer machine or in CI.
    for (const dir of [
      config.PB_DOCUMENT_ROOT,
      config.PB_ACCOUNTING_ROOT,
      join(drops.weekly, 'in'),
      join(drops.opsDrop, 'in'),
      drops.lookthrough,
    ])
      mkdirSync(dir, { recursive: true });
  }
  const identity = new MockIdentityProvider(users);
  return {
    adapters: {
      identity,
      documents: new LocalFolderDocumentStore(config.PB_DOCUMENT_ROOT),
      mail: new FixtureMailSource(loadMailbox(config.PB_MAIL_ROOT)),
      accounting: new LocalFolderAccountingSystem(config.PB_ACCOUNTING_ROOT),
      weeklyDrop: new LocalFolderDrop('weekly', drops.weekly, ['.csv']),
      opsDrop: new LocalFolderDrop('ops_drop', drops.opsDrop, ['.xlsx']),
      lookThrough: new LocalFolderLookThroughProvider(drops.lookthrough),
      ai: new MockAiClient(),
      benchmarks: new SyntheticBenchmarkProvider(),
    },
    mockUsers: identity.listUsers(),
    prototypeModels: (ai) => prototypeModelsFor(config, ai),
  };
}
