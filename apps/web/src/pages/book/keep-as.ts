import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { UseMutationResult } from '@tanstack/react-query';
import type { BookKeepAs, DocumentFacts } from '@pb/contracts';
import { hasPeriod } from '@pb/validation';
import { privateMode } from '../../app/env.js';
import { postDocument, refreshDocuments } from '../../app/mutations.js';
import { whyNotDone } from './api.js';
import { asksWhose } from './book.js';
import { contentOf, failKeeping, markKept, startKeeping } from './held-files.js';
import type { HeldFile, Home } from './held-files.js';

/*
 * A file no figure was found in: a memo, a letter, an agreement, a scan. It is offered to be kept
 * as a document (decision 0041, D24), with what its name and its first page say of it. The person
 * sees each of these before it is kept and can say otherwise; nothing is kept by itself.
 */

/** What a file would be kept as, from what was said of it and what it says itself. */
export interface KeptAs {
  docType: string | null;
  home: Home | null;
  /** Empty while none is given, and for a type that has none. */
  periodEnd: string;
  /** Who says what it is: a person, its first page, or its name alone, which is to be checked. */
  toldBy: 'person' | 'page' | 'name' | null;
  /** The file itself names what it is about, and nobody has said otherwise. */
  isNamed: boolean;
}

const NO_OFFER: BookKeepAs = {
  docType: null,
  sure: false,
  periodEnd: null,
  about: null,
  document: null,
};

/**
 * What a person said of the file itself comes first. What they said once for all of them is what
 * they are about, over what each names; and a type, only for those that do not say theirs.
 */
export function keptAs({
  saidAs,
  saidForAll,
  reading,
}: Pick<HeldFile, 'saidAs' | 'saidForAll' | 'reading'>): KeptAs {
  const offer = reading?.keepAs ?? NO_OFFER;
  const docType = saidAs.docType ?? offer.docType ?? saidForAll.docType ?? null;
  const toldBy =
    docType === null
      ? null
      : saidAs.docType !== undefined || offer.docType === null
        ? 'person'
        : offer.sure
          ? 'page'
          : 'name';
  const said = saidAs.home !== undefined ? saidAs.home : (saidForAll.home ?? undefined);
  return {
    docType,
    home: said === undefined ? offer.about : said,
    periodEnd: hasPeriod(docType) ? (saidAs.periodEnd ?? offer.periodEnd ?? '') : '',
    toldBy,
    isNamed: said === undefined && offer.about !== null,
  };
}

/**
 * Whether it would be kept behind no wall, because it is about nothing on record (SEC-5.3): whoever
 * keeps it is told. The private portal has no walls, so there is nothing to tell.
 */
export const isOpenToAll = ({ home }: KeptAs): boolean => home === null && !privateMode;

/** The link a document is kept with. A position's own fund and sponsor follow from it. */
function linkTo(home: Home | null): Partial<DocumentFacts> {
  switch (home?.kind) {
    case 'deal':
      return { opportunityId: home.id };
    case 'position':
      return { investmentId: home.id };
    case 'fund':
      return { sponsorFundId: home.id };
    case undefined:
      return {};
  }
}

/** Whether neither the person nor the file itself says what it is. */
export const isUntold = ({ saidAs, reading }: HeldFile): boolean =>
  saidAs.docType === undefined && (reading?.keepAs ?? NO_OFFER).docType === null;

/** What was said once for all of these files, as far as it is said of every one of them. */
export function saidOfAll(files: readonly HeldFile[]): {
  docType: string | null;
  home: Home | null;
} {
  const [first] = files;
  const home = first?.saidForAll.home ?? null;
  const docType = files.find(isUntold)?.saidForAll.docType ?? null;
  return {
    home: files.every(({ saidForAll }) => saidForAll.home?.id === home?.id) ? home : null,
    docType: files.every((file) => !isUntold(file) || file.saidForAll.docType === docType)
      ? docType
      : null,
  };
}

/** What the API is told of it, or null while nobody has said what it is. */
export const factsOf = ({ docType, home, periodEnd }: KeptAs): DocumentFacts | null =>
  docType === null
    ? null
    : { docType, ...linkTo(home), ...(periodEnd === '' ? {} : { periodEnd }) };

/** Files that are read page by page. The sheets of any other can still be said to hold rows. */
const isOfPages = (name: string): boolean => /\.(?:pdf|docx|pptx)$/i.test(name);

/**
 * What is offered for a file that adds nothing: one without rows, or a paper whose rows are all on
 * record. Null when it has something to add, or the hub keeps no such file.
 */
export const offerOf = ({ status, reading }: HeldFile): BookKeepAs | null =>
  status === 'held' ? (reading?.keepAs ?? null) : null;

/**
 * Whether it is a paper and no more, as far as is known: no row is read of it, and nobody has said
 * that it holds figures all the same. There is nothing to add then, and nothing to settle first.
 */
export const isPaperAlone = (file: HeldFile): boolean =>
  offerOf(file) !== null &&
  file.reading?.sheets.every((sheet) => !sheet.use || sheet.kind === null) === true &&
  !asksWhose(file.reading);

/** Whether a file stands among those to keep as documents, and not among those to add. */
export const isToKeep = (file: HeldFile): boolean =>
  file.status === 'kept' ||
  file.isKeeping ||
  (offerOf(file) !== null && (file.asDocument || (isOfPages(file.name) && isPaperAlone(file))));

/** Whether a file still waits to be kept: it is not a document, and not on its way to be one. */
export const waitsToBeKept = (file: HeldFile): boolean =>
  !file.isKeeping && offerOf(file)?.document === null;

/**
 * Keeps files as documents, one after another, each answered on its own: one that is refused says
 * why on its line, and the others go on. The same content is the same document, so asking again
 * after a lost answer keeps nothing twice.
 */
export function useKeepFiles(): UseMutationResult<void, Error, readonly HeldFile[]> {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: 'always',
    mutationFn: async (files: readonly HeldFile[]) => {
      startKeeping(files.map(({ key }) => key));
      for (const file of files) {
        const content = contentOf(file);
        const filedAs = factsOf(keptAs(file));
        try {
          if (content === null || filedAs === null)
            throw new Error('This file is no longer on the page.');
          markKept(file.key, await postDocument({ ...content, filedAs }));
        } catch (error) {
          failKeeping(file.key, whyNotDone(error, 'It was not kept.'));
        }
      }
    },
    onSettled: () => refreshDocuments(queryClient),
  });
}
