import { createHash } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Principal } from '@pb/adapters';
import { dealPaperKind, isPaperSection } from '@pb/contracts';
import type {
  ConflictCheck,
  DealMemory,
  DealOffer,
  DealPaperKind,
  DealPapers,
  DealPapersConfig,
  DealSplit,
  EarlierFunds,
  FitThresholds,
  PaperPartBody,
} from '@pb/contracts';
import { asSystemActor, schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { DOCX_MEDIA_TYPE, PPTX_MEDIA_TYPE, paperDeck, paperDocument } from '@pb/report-engine';
import type { DealPaper, PaperLook } from '@pb/report-engine';
import { icConditionTasks, isLiveStage } from '@pb/workflows';
import type { IcConditionTaskConfig } from '@pb/workflows';
import type { KeptFile } from '../common/attachment.js';
import { fmtDate } from '../common/dates.js';
import { isUniqueViolation } from '../common/pg-errors.js';
import { ProblemError } from '../common/problem.js';
import { requireUuid } from '../common/validate.js';
import type { AuditWriter } from '../db/db.service.js';
import { figuresInput } from '../portfolio/loaders.js';
import { pooledPositionMetrics } from '../portfolio/metrics.js';
import type { BookCurrency } from '../portfolio/money.js';
import { fitOf, loadFitBook } from '../pipeline/fit.js';
import { loadDecisionsInForce } from '../pipeline/ic.js';
import { NOT_VISIBLE, conflict, loadIcDecisions, loadTasks, person } from '../pipeline/rows.js';
import type { LoadedOpportunity } from '../pipeline/rows.js';
import { loadSentPapers } from '../pipeline/sent-papers.js';
import { namedIn, quiet, recordSection } from './paper-sections.js';
import type { ConditionLine, PaperFacts } from './paper-sections.js';

/*
 * The papers of a deal (docs/04 M5, decision 0041 D33): the paper for the committee as a Word file
 * and the first look as slides. The record fills what it can; what needs a person's judgement they
 * write on the deal's page, and the paper says so where nobody did. A paper that is sent is kept
 * with its bytes and their hash and never changes.
 *
 * Everybody who can open the deal can open its papers, so a paper holds nothing that one of them
 * may not read elsewhere: no client, no background check, and of the other deals, the positions
 * and the sponsor only what no wall covers, or what every wall on the deal covers too. A paper
 * that is kept says what it names, so a wall that goes up later closes it (migration 0108).
 */

const paper = schema.paper;
const part = schema.paperPart;
const writer = alias(schema.appUser, 'part_writer');

export interface PaperRules {
  config: DealPapersConfig;
  look: PaperLook;
  thresholds: FitThresholds;
  conditionTasks: IcConditionTaskConfig;
  /** The currency of what covers more than this deal: the book's. */
  asked: BookCurrency;
}

/** The deal as its page has read it: what every paper about it starts from. */
export interface DealOnRecord {
  asOf: string;
  /** The time zone the days of the portal are counted in. */
  zone: string;
  deal: LoadedOpportunity;
  offer: DealOffer;
  memory: DealMemory;
  earlierFunds: EarlierFunds | null;
  split: DealSplit;
  /** What was said of a conflict last, since the deal was last reopened. */
  conflict: ConflictCheck | null;
}

const NOT_FOUND = 'Paper not found';
const UNWRITTEN = 'Nobody has written this part yet.';
const KINDS: Record<DealPaperKind, { name: string; extension: string; mediaType: string; to: string }> =
  {
    committee: {
      name: 'committee-paper',
      extension: 'docx',
      mediaType: DOCX_MEDIA_TYPE,
      to: ' to the committee',
    },
    first_look: {
      name: 'first-look',
      extension: 'pptx',
      mediaType: PPTX_MEDIA_TYPE,
      to: '',
    },
  };

/** A name as the start of a file name: its letters and digits, with a hyphen between the words. */
export function fileStem(name: string): string {
  const words = name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .match(/[a-z0-9]+/g);
  return (words ?? ['deal']).join('-').slice(0, 60);
}

/** The label of every code a paper prints. */
export async function loadLabels(tx: Tx): Promise<ReadonlyMap<string, string>> {
  const t = schema.taxonomyTerm;
  const rows = await tx.select({ code: t.code, label: t.label }).from(t);
  return new Map(rows.map((row) => [row.code, row.label]));
}

/**
 * Whether everybody who can open a deal may read another record. The walls are read over all of
 * them, since the one who makes the paper may be inside a wall that another reader is not.
 */
async function loadSharedWithReaders(
  tx: Tx,
  opportunityId: string,
): Promise<(entity: 'investment' | 'opportunity' | 'sponsor', id: string) => boolean> {
  const w = schema.walledRecord;
  const rows = await asSystemActor(tx, (sys) =>
    sys.select({ wallId: w.wallId, entity: w.entity, entityId: w.entityId }).from(w),
  );
  const walls = new Map<string, Set<string>>();
  for (const { wallId, entity, entityId } of rows) {
    const key = `${entity}|${entityId}`;
    walls.set(key, (walls.get(key) ?? new Set()).add(wallId));
  }
  const own = [...(walls.get(`opportunity|${opportunityId}`) ?? [])];
  return (entity, id) => {
    const held = walls.get(`${entity}|${id}`);
    return held === undefined || (own.length > 0 && own.every((wall) => held.has(wall)));
  };
}

/** The conditions of a decision, each with the task that sees to it. */
export async function loadConditions(
  tx: Tx,
  opportunityId: string,
  conditions: readonly string[],
  config: IcConditionTaskConfig,
): Promise<ConditionLine[]> {
  if (conditions.length === 0) return [];
  const tasks = await loadTasks(tx, opportunityId);
  return conditions.map((text) => {
    const title = icConditionTasks({ decision: 'approved', conditions: [text] }, [], config)[0]
      ?.title;
    const task = tasks.find((t) => t.title === title);
    return {
      text,
      owner: task?.owner?.name ?? null,
      dueDate: task?.dueDate ?? null,
      status: task?.status ?? null,
    };
  });
}

/** What the record says of a deal, as far as everybody who can open it may read. */
async function loadFacts(tx: Tx, record: DealOnRecord, rules: PaperRules): Promise<PaperFacts> {
  const { asOf, zone, offer, split, conflict: said } = record;
  const isShared = await loadSharedWithReaders(tx, record.deal.id);
  const isSponsorShown = isShared('sponsor', record.deal.sponsorId);
  const deal = isSponsorShown ? record.deal : { ...record.deal, sponsorName: null };
  const seen = await loadFitBook(tx, asOf, rules.asked, [record.deal]);
  const isPooled = (c: { clientName: string | null; positionId: string | null }): boolean =>
    c.clientName === null && (c.positionId === null || isShared('investment', c.positionId));
  const book = {
    ...seen,
    // A position is read with its sponsor, on every page as here.
    positions: seen.positions.filter(
      ({ row }) => isShared('investment', row.id) && isShared('sponsor', row.sponsorId),
    ),
    commitments: seen.commitments.filter(isPooled),
  };
  const held = isSponsorShown
    ? book.positions.filter((p) => p.row.sponsorId === deal.sponsorId)
    : [];
  const decisions = await loadIcDecisions(tx, deal.id);
  const inForce = (await loadDecisionsInForce(tx, [deal.id])).get(deal.id);
  const decision = decisions.find((d) => d.id === inForce?.id) ?? decisions[0] ?? null;
  return {
    asOf,
    zone,
    deal,
    isSponsorShown,
    bookCurrency: rules.asked.currency,
    offer,
    fit: fitOf(book, deal, rules.thresholds),
    split,
    conflict: said,
    decision,
    conditions: await loadConditions(tx, deal.id, decision?.conditions ?? [], rules.conditionTasks),
    memory: {
      deals: record.memory.deals.filter(
        (d) =>
          isShared('opportunity', d.id) &&
          (isSponsorShown || d.sharedBy.some((by) => by !== 'sponsor')),
      ),
      positions: held.map((p) => p.summary),
      metrics: pooledPositionMetrics(held.map(figuresInput), asOf),
    },
    earlierFunds:
      record.earlierFunds === null
        ? null
        : {
            ...record.earlierFunds,
            funds: record.earlierFunds.funds.map((fund) => ({
              ...fund,
              commitments: fund.commitments.filter(isPooled),
            })),
          },
    labels: await loadLabels(tx),
  };
}

interface WrittenPart {
  words: string;
  rowVersion: number;
  writtenById: string | null;
  writtenByName: string | null;
  writtenAt: Date;
}

async function loadWritten(tx: Tx, opportunityId: string): Promise<Map<string, WrittenPart>> {
  const rows = await tx
    .select({
      part: part.part,
      words: part.words,
      rowVersion: part.rowVersion,
      writtenById: part.updatedBy,
      writtenByName: writer.displayName,
      writtenAt: part.updatedAt,
    })
    .from(part)
    .leftJoin(writer, eq(writer.id, part.updatedBy))
    .where(eq(part.opportunityId, opportunityId));
  return new Map(rows.map(({ part: key, ...row }) => [key, row]));
}

/**
 * The paper of one kind: what the record says and what people wrote, in the order of config, and
 * the records it names beside its deal.
 */
async function buildPaper(
  tx: Tx,
  record: DealOnRecord,
  kind: DealPaperKind,
  rules: PaperRules,
  says: string,
): Promise<{ model: DealPaper; names: schema.PaperName[] }> {
  const facts = await loadFacts(tx, record, rules);
  const written = await loadWritten(tx, record.deal.id);
  const { title, sections } = rules.config.papers[kind];
  const model: DealPaper = {
    title: `${title}: ${record.deal.name}`,
    lead: [
      says,
      `Every figure is from the record on ${fmtDate(record.asOf)}. What only some of the people who can open this deal may read is left out.`,
    ],
    sections: sections.flatMap((key) => {
      if (isPaperSection(key)) return recordSection(key, facts) ?? [];
      const words = written.get(key)?.words.trim() ?? '';
      return {
        heading: rules.config.parts[key]?.title ?? key,
        blocks: [words === '' ? quiet(UNWRITTEN) : { kind: 'text' as const, text: words }],
      };
    }),
  };
  return { model, names: namedIn(sections, facts) };
}

function setPaper(model: DealPaper, kind: DealPaperKind, look: PaperLook, name: string): KeptFile {
  const { extension, mediaType } = KINDS[kind];
  return {
    fileName: `${name}.${extension}`,
    mediaType,
    bytes: kind === 'committee' ? paperDocument(model, look.document) : paperDeck(model, look.deck),
  };
}

const sha256Of = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

/** The parts people write and the papers that were sent, for the page of the deal. */
export async function loadDealPapers(
  tx: Tx,
  opportunityId: string,
  config: DealPapersConfig,
): Promise<DealPapers> {
  const written = await loadWritten(tx, opportunityId);
  const versions = await loadSentPapers(tx, opportunityId);
  const open = await tx
    .select({ id: paper.id })
    .from(paper)
    .where(eq(paper.opportunityId, opportunityId));
  const readable = new Set(open.map((row) => row.id));
  return {
    parts: Object.entries(config.parts).map(([key, { title, help }]) => {
      const held = written.get(key);
      return {
        part: key,
        title,
        help,
        papers: dealPaperKind.options.filter((kind) => config.papers[kind].sections.includes(key)),
        words: held?.words ?? null,
        writtenBy: held === undefined ? null : person(held.writtenById, held.writtenByName),
        writtenAt: held?.writtenAt.toISOString() ?? null,
        rowVersion: held?.rowVersion ?? null,
      };
    }),
    versions: versions.map(({ sentById, sentByName, sentAt, kind, ...row }) => ({
      ...row,
      kind: dealPaperKind.parse(kind),
      sentBy: { id: sentById, name: sentByName ?? NOT_VISIBLE },
      sentAt: sentAt.toISOString(),
      mayOpen: readable.has(row.id),
    })),
  };
}

/**
 * Keeps what a person wrote for one part. Two people may have the same part open: the words are
 * taken only when they were written over the ones that are kept now. The audit event says how long
 * they are and never what they say.
 */
export async function writePaperPart(
  tx: Tx,
  audit: AuditWriter,
  opportunityId: string,
  key: string,
  body: PaperPartBody,
  config: DealPapersConfig,
): Promise<void> {
  if (!Object.hasOwn(config.parts, key))
    throw new ProblemError(404, 'not-found', 'No paper has a part of this name');
  const held = (
    await tx
      .select({ id: part.id, words: part.words, rowVersion: part.rowVersion })
      .from(part)
      .where(and(eq(part.opportunityId, opportunityId), eq(part.part, key)))
      .for('update')
  )[0];
  if ((held?.rowVersion ?? null) !== body.basedOn) throw conflict('paper part');
  if ((held?.words ?? '') === body.words) return;
  if (held === undefined) {
    try {
      await tx.insert(part).values({ opportunityId, part: key, words: body.words });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      throw conflict('paper part');
    }
  } else {
    await tx.update(part).set({ words: body.words }).where(eq(part.id, held.id));
  }
  await audit({
    action: 'paper_part.write',
    entity: 'deal.paper_part',
    entityId: held?.id ?? null,
    details: {
      opportunityId,
      part: key,
      characters: { before: held?.words.length ?? 0, after: body.words.length },
    },
  });
}

/** The paper as it would be sent now. Nothing is kept of it. */
export async function draftPaper(
  tx: Tx,
  principal: Principal,
  record: DealOnRecord,
  kind: DealPaperKind,
  rules: PaperRules,
): Promise<KeptFile> {
  const { model } = await buildPaper(
    tx,
    record,
    kind,
    rules,
    `Draft made by ${principal.displayName} on ${fmtDate(record.asOf)}. It was not sent.`,
  );
  return setPaper(
    model,
    kind,
    rules.look,
    `${fileStem(record.deal.name)}-${KINDS[kind].name}-draft`,
  );
}

/** Sends a paper: the next version of its kind, kept with its content, its bytes and their hash. */
export async function sendPaper(
  tx: Tx,
  audit: AuditWriter,
  principal: Principal,
  record: DealOnRecord,
  kind: DealPaperKind,
  rules: PaperRules,
): Promise<void> {
  const { deal } = record;
  if (!isLiveStage(deal.stage))
    throw new ProblemError(
      422,
      'workflow-precondition',
      'a deal that is closed or passed needs no new paper: the ones that were sent stay',
    );
  const last = (await loadSentPapers(tx, deal.id)).find((p) => p.kind === kind);
  const version = (last?.version ?? 0) + 1;
  const { name, to } = KINDS[kind];
  const { model, names } = await buildPaper(
    tx,
    record,
    kind,
    rules,
    `Version ${version}, sent${to} by ${principal.displayName} on ${fmtDate(record.asOf)}.`,
  );
  const file = setPaper(model, kind, rules.look, `${fileStem(deal.name)}-${name}-v${version}`);
  const sha256 = sha256Of(file.bytes);
  let id: string | undefined;
  try {
    id = (
      await tx
        .insert(paper)
        .values({
          opportunityId: deal.id,
          kind,
          version,
          fileName: file.fileName,
          mediaType: file.mediaType,
          byteSize: file.bytes.length,
          sha256,
          content: model,
          names,
          bytes: Buffer.from(file.bytes),
          sentBy: principal.userId,
        })
        .returning()
    )[0]?.id;
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    throw conflict('paper');
  }
  await audit({
    action: 'paper.send',
    entity: 'deal.paper',
    entityId: id ?? null,
    details: { opportunityId: deal.id, kind, version, byteSize: file.bytes.length, sha256 },
  });
}

/** A paper as it was sent. Bytes that no longer have their hash are not handed on as that paper. */
export async function loadPaperFile(
  tx: Tx,
  opportunityId: string,
  paperId: string,
): Promise<KeptFile> {
  requireUuid(paperId, NOT_FOUND);
  const row = (
    await tx
      .select({
        fileName: paper.fileName,
        mediaType: paper.mediaType,
        sha256: paper.sha256,
        bytes: paper.bytes,
      })
      .from(paper)
      .where(and(eq(paper.id, paperId), eq(paper.opportunityId, opportunityId)))
  )[0];
  if (row === undefined) throw new ProblemError(404, 'not-found', NOT_FOUND);
  if (sha256Of(row.bytes) !== row.sha256)
    throw new ProblemError(500, 'internal', 'paper: the file kept is not the one that was sent');
  return row;
}
