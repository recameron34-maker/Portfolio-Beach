import { and, eq, inArray, isNull, ne } from 'drizzle-orm';
import type { DocumentStore } from '@pb/adapters';
import type { LabelTrial, PaperKind } from '@pb/contracts';
import { asSystemActor, schema } from '@pb/db';
import type { Tx } from '@pb/db';
import type { ApprovedRow, PaperOf, RememberedLabel, Tried } from '@pb/statements';
import type { BookLists } from '@pb/validation';
import { ownNames } from '../book/own-names.js';
import { BookFileRefusal } from '../book/reader.js';
import type { BookFileInput, BookFileReader, PaperAgain } from '../book/reader.js';
import { loadLists } from '../book/record.js';
import { inChunks } from '../common/batch.js';
import { storedBytes, storedDocumentProblem } from '../documents/read.js';
import { loadPaperRows } from './load.js';
import type { PaperFile } from './load.js';

/*
 * A label tried on the papers of its manager that are on record (docs/18 section 29): each is read
 * again without it and with it, and held against the figures that were approved. The papers are
 * looked up as the system, so that one behind a wall counts too: whoever may not open it is told
 * how many there are and never which. Nothing is written here, and no transaction is held while a
 * paper is read.
 */

/** A paper with the rows of it that were approved. */
export interface TrialPaper {
  file: PaperFile;
  rows: readonly ApprovedRow[];
  documentId: string;
  sourceItemId: string;
  /** Whether whoever asked for the trial may open it. */
  mayOpen: boolean;
}
export interface TrialPapers {
  papers: readonly TrialPaper[];
  /** Papers nobody kept, and older ones past the number a label is tried on. */
  unread: number;
  beyond: number;
  lists: BookLists;
  whose: Awaited<ReturnType<typeof ownNames>>;
  /** What is in use for the manager already. */
  inUse: readonly RememberedLabel[];
}
/** What a trial answers and the record keeps: a paper by its id alone, and no figure of it. */
export type KeptTrial = Omit<LabelTrial, 'more' | 'moreHidden'> & {
  more: { documentId: string; page: number | null; field: string }[];
};
export interface TrialOutcome {
  trial: KeptTrial;
  /** The papers it would read otherwise than they were approved, the newest first. */
  wrong: { paper: TrialPaper; tried: Extract<Tried, { as: 'wrong' }> }[];
}

/** What a label is tried for, and the file it was seen in, which stands first. */
export interface TrialOf {
  managerId: string;
  paperKind: PaperKind;
  seenIn?: string;
}

/** The papers of a manager and kind that are kept, the newest first, up to `most` of them. */
export async function loadTrialPapers(
  tx: Tx,
  { managerId, paperKind, seenIn }: TrialOf,
  most: number,
): Promise<TrialPapers> {
  const { document: d, rememberedLabel: label } = schema;
  const loaded = await asSystemActor(tx, async (stx) => {
    const rows = await loadPaperRows(stx, { managerId, paperKind });
    // A paper taken in twice is one paper: the way it was taken in last is the way it is read.
    const files = new Map<string, { file: PaperFile; rows: ApprovedRow[] }>();
    const ordered = [
      ...rows.filter(({ file }) => file.id === seenIn),
      ...rows.filter(({ file }) => file.id !== seenIn),
    ];
    for (const { file, approved } of ordered) {
      const key = file.hash ?? file.id;
      const one = files.get(key) ?? { file, rows: [] };
      if (one.file.id === file.id) one.rows.push(approved);
      files.set(key, one);
    }
    const documents = new Map<string, { id: string; sourceItemId: string }>();
    for (const hashes of inChunks([...files.keys()]))
      for (const { hash, ...kept } of await stx
        .selectDistinctOn([d.contentHash], {
          hash: d.contentHash,
          id: d.id,
          sourceItemId: d.sourceItemId,
        })
        .from(d)
        .where(
          and(
            inArray(d.contentHash, hashes),
            ne(d.reviewStatus, 'Duplicate'),
            isNull(d.opportunityId),
          ),
        )
        .orderBy(d.contentHash, d.indexedAt, d.id))
        documents.set(hash, kept);
    const inUse = await stx
      .select({ paperKind: label.paperKind, label: label.label, readsAs: label.readsAs })
      .from(label)
      .where(and(eq(label.state, 'in_use'), eq(label.sponsorId, managerId)));
    return { files, documents, inUse, lists: await loadLists(stx), whose: await ownNames(stx) };
  });
  const kept = [...loaded.files].flatMap(([hash, one]) => {
    const document = loaded.documents.get(hash);
    return document === undefined ? [] : [{ ...one, document }];
  });
  const taken = kept.slice(0, most);
  const ids = taken.map(({ document }) => document.id);
  const open = new Set(
    ids.length === 0
      ? []
      : (await tx.select({ id: d.id }).from(d).where(inArray(d.id, ids))).map(({ id }) => id),
  );
  return {
    papers: taken.map(({ file, rows, document }) => ({
      ...{ file, rows, documentId: document.id, sourceItemId: document.sourceItemId },
      mayOpen: open.has(document.id),
    })),
    unread: loaded.files.size - kept.length,
    beyond: kept.length - taken.length,
    ...{ lists: loaded.lists, whose: loaded.whose, inUse: loaded.inUse },
  };
}

/** Papers fetched from their store side by side. */
const AT_ONCE = 4;

/** Reads the papers of a manager again. */
export class PapersAgain {
  /** The paper a label was looked for on, which is tried on it as well. */
  private readonly opened = new Map<string, PaperAgain | null>();
  /** What each paper says of itself: whose it is, by the names printed on it. */
  private readonly named = new Map<string, PaperOf>();

  constructor(
    private readonly store: Pick<DocumentStore, 'read'>,
    private readonly reader: Pick<BookFileReader, 'again'>,
    private readonly input: TrialPapers,
    private readonly limits: Pick<BookFileInput, 'bookCurrency' | 'limits'>,
  ) {}

  /** One paper, read again. Null where it is not in the store any more, or reads no more. */
  async open(paper: TrialPaper): Promise<PaperAgain | null> {
    const again = await this.read(paper);
    this.opened.set(paper.sourceItemId, again);
    return again;
  }

  /** Whose paper it is by its own words, once something was asked of it. */
  namesOn({ sourceItemId }: TrialPaper): PaperOf | null {
    return this.named.get(sourceItemId) ?? null;
  }

  private async read({ file, sourceItemId }: TrialPaper): Promise<PaperAgain | null> {
    const { lists, whose, inUse } = this.input;
    try {
      return await this.reader.again({
        fileName: file.fileName,
        bytes: await this.bytesOf(sourceItemId),
        ...{ lists, whose, ...this.limits },
        remembered: (names) => {
          this.named.set(sourceItemId, names);
          return inUse.filter(({ paperKind }) => paperKind === names.kind);
        },
      });
    } catch (error) {
      if (error instanceof BookFileRefusal || error instanceof Gone) return null;
      throw error;
    }
  }

  private async bytesOf(sourceItemId: string): Promise<Uint8Array> {
    try {
      return await storedBytes(this.store, sourceItemId);
    } catch (error) {
      const problem = storedDocumentProblem(error);
      // A store that does not answer says nothing about its papers, and then nothing was tried.
      if (problem.getStatus() !== NOT_THERE) throw problem;
      throw new Gone();
    }
  }

  private async openedOrRead(paper: TrialPaper): Promise<PaperAgain | null> {
    const before = this.opened.get(paper.sourceItemId);
    return before === undefined ? this.read(paper) : before;
  }

  /** What came of a label on every paper. */
  async attempt(label: RememberedLabel, at: string): Promise<TrialOutcome> {
    const count = { silent: 0, right: 0, same: 0 };
    const more: KeptTrial['more'] = [];
    const wrong: TrialOutcome['wrong'] = [];
    let tried = 0;
    for (const papers of inChunks(this.input.papers, AT_ONCE)) {
      const opened = await Promise.all(papers.map((paper) => this.openedOrRead(paper)));
      for (const [index, paper] of papers.entries()) {
        const again = opened[index] ?? null;
        if (again === null) continue;
        tried += 1;
        const found = again.attempt(paper.rows, label);
        if (found.as === 'wrong') wrong.push({ paper, tried: found });
        else if (found.as === 'more')
          more.push({ documentId: paper.documentId, page: found.page, field: found.field });
        else count[found.as] += 1;
      }
    }
    const { papers, unread, beyond } = this.input;
    return {
      trial: { at, tried, ...count, more, unread: unread + papers.length - tried, beyond },
      wrong,
    };
  }
}

const NOT_THERE = 404;
/** The paper is not in its store any more. */
class Gone extends Error {}
