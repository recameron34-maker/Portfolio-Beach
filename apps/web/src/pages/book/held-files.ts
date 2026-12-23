import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { keepPreviousData, queryOptions, useQuery } from '@tanstack/react-query';
import type {
  BookChoices,
  BookFile,
  BookKeepAs,
  BookPages,
  BookReading,
  BookTotalGiven,
  DocumentAddResult,
} from '@pb/contracts';
import { ApiError } from '../../api/client.js';
import { privateMode } from '../../app/env.js';
import { describeActionError } from '../../app/mutations.js';
import { getCredential } from '../../app/session.js';
import { bytesFrom, bytesOf } from '../../lib/file-bytes.js';
import { nameToSend } from '../../lib/file-name.js';
import { LARGEST_FILE_BYTES, sizeWords } from '../../lib/file-size.js';
import { base64Of, EMPTY_FILE_PROBLEM } from '../intake/intake.js';
import { withSubjects } from './about-paper.js';
import { ASKED_AT_ONCE, drawPages, readBook } from './api.js';
import {
  askedBy,
  isPaper,
  sentence,
  standingOfFile,
  takenWords,
  withMisreadColumns,
} from './book.js';
import type { FileStanding, SettleItem } from './book.js';
import { withOtherNames } from './other-names.js';
import { firstPageAsked } from './pointing.js';
import { withTotals } from './totals.js';
import type { TotalsSaid } from './totals.js';

/*
 * The files added on the page, held until they are taken in or removed. They live in the memory
 * of the page alone: going to another page and back keeps them, closing the tab lets them go, and
 * nothing of them is ever put in the browser's storage (decision 0041, D7).
 */

/** What became of a file that was taken in from here, as it stood when it was. */
export interface TakenIn extends FileStanding {
  fileId: string;
  /** "41 added, 1 to settle". */
  words: string;
}

/** What is being done with a file: its rows are added, or left for someone else to check first. */
export type Taking = 'add' | 'review';

/** What is said of a file meanwhile. */
export const TAKING_WORDS: Readonly<Record<Taking, string>> = {
  add: 'Its rows are being added to the book.',
  review: 'It is being sent for review.',
};

/** What a document can be kept with: a deal, an investment or a sponsor's fund. */
export type Home = NonNullable<BookKeepAs['about']>;

/** What a person says a file is, to keep it as a document. What is left out is as it was told. */
export interface SaidAs {
  docType?: string;
  /** Null when it is about none of the records; said of several at once, when nothing was. */
  home?: Home | null;
  periodEnd?: string;
}

export interface HeldFile {
  key: string;
  name: string;
  /**
   * opening: its bytes are being read. held: the API reads it. same: a second copy of a file
   * already held. refused: not sent, and `problem` says why. taken: taken in. kept: it has no
   * figures and is kept as a document.
   */
  status: 'opening' | 'held' | 'same' | 'refused' | 'taken' | 'kept';
  problem: string | null;
  choices: BookChoices;
  /** What its totals should be. They change nothing of how it is read, and are kept once it is in. */
  expected: readonly BookTotalGiven[];
  /** Everything the file has asked, in the order it did, so an answered question keeps its place. */
  asked: readonly SettleItem[];
  /** The papers of a pack that were checked, each as it was seen then (checked.ts). */
  checked: readonly string[];
  /** The last reading, shown while the file is read again. */
  reading: BookReading | null;
  /** Set while it is being taken in, which goes on when the person leaves the page. */
  taking: Taking | null;
  /** Why it was not taken in when that was last tried. */
  notTaken: string | null;
  /** Set on a file still held as well, when it was taken in with rows left to settle. */
  taken: TakenIn | null;
  /** What the person said of this file, to keep it as a document (decision 0041, D24). */
  saidAs: SaidAs;
  /** What was said once for all the files that were waiting to be kept, this one among them. */
  saidForAll: SaidAs;
  /** A workbook or a text file the person keeps as it is: its rows could still be read. */
  asDocument: boolean;
  /** It is being kept, which goes on when the person leaves the page. */
  isKeeping: boolean;
  /** Why it was not kept when that was last tried. */
  notKept: string | null;
  /** The document it is now, as the API answered. */
  kept: DocumentAddResult | null;
}

interface Entry extends HeldFile {
  /** Whose file it is. Someone else who signs in on this page does not see it. */
  owner: string | null;
}

let entries: readonly Entry[] = [];
/** The files' content, as the API takes it. Apart from the entries, so it reaches no component. */
const contents = new Map<string, string>();
const listeners = new Set<() => void>();
let nextKey = 1;
/** The number of the newest request whose answer was kept: an older one that comes late is not. */
const newest = new Map<string, number>();
let requests = 0;

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
/** Has the browser ask before the tab is closed or loaded again: nothing else keeps the files. */
const askFirst = (event: BeforeUnloadEvent): void => {
  if (getCredential() !== null) event.preventDefault();
};
const publish = (next: readonly Entry[]): void => {
  entries = next;
  if (contents.size > 0) window.addEventListener('beforeunload', askFirst);
  else window.removeEventListener('beforeunload', askFirst);
  for (const listener of listeners) listener();
};
const change = (key: string, to: Partial<HeldFile>): void =>
  publish(entries.map((entry) => (entry.key === key ? { ...entry, ...to } : entry)));

/** One person has the whole private portal, whichever of their seats they are in. */
const personHere = (): string | null => (privateMode ? 'this page' : getCredential());

/** How a file that is too large is made smaller, by what sort of file it is. */
function howToCut(name: string): string {
  if (isPaper({ fileName: name }))
    return 'Print the pages you need to a PDF of their own, and add that.';
  if (/\.(?:doc|dot|ppt|pps|pot)[xm]?$/i.test(name))
    return 'Save the part you need as a file of its own, and add that.';
  return /\.(?:csv|tsv|txt)$/i.test(name)
    ? 'Split it into smaller files, and add those.'
    : 'Save the sheets you need as a workbook of their own, and add that.';
}

/** Why a file is not sent at all, or null when it may be. */
function sizeProblem({ name, size }: File): string | null {
  if (size === 0)
    return `${EMPTY_FILE_PROBLEM} Save it again where it was made, and add that copy.`;
  if (size <= LARGEST_FILE_BYTES) return null;
  return `This file is ${sizeWords(size)}; the limit is ${sizeWords(LARGEST_FILE_BYTES)}. ${howToCut(name)}`;
}

/** Lets go of the held files; tests start from none. */
export function forgetHeldFiles(): void {
  contents.clear();
  newest.clear();
  publish([]);
}

async function hold(file: File): Promise<void> {
  const key = `file-${nextKey++}`;
  const entry: Entry = {
    key,
    owner: personHere(),
    name: file.name,
    status: 'opening',
    problem: null,
    choices: {},
    expected: [],
    asked: [],
    checked: [],
    reading: null,
    taking: null,
    notTaken: null,
    taken: null,
    saidAs: {},
    saidForAll: {},
    asDocument: false,
    isKeeping: false,
    notKept: null,
    kept: null,
  };
  const problem = sizeProblem(file);
  if (problem !== null) {
    publish([...entries, { ...entry, status: 'refused', problem }]);
    return;
  }
  publish([...entries, entry]);
  try {
    const content = base64Of(await bytesOf(file));
    const same = entries.find(
      (one) => one.owner === entry.owner && contents.get(one.key) === content,
    );
    if (same !== undefined) {
      const problem = `It is the same file as ${same.name}, which is on this page already.`;
      change(key, { status: 'same', problem });
      return;
    }
    // Removed while it was being opened: nothing of it is kept.
    if (!entries.some((one) => one.key === key)) return;
    contents.set(key, content);
    change(key, { status: 'held' });
  } catch {
    change(key, {
      status: 'refused',
      problem:
        'It could not be opened. If it is a folder, add the files in it. If it is open in another program, close it there and add it again.',
    });
  }
}

export function holdFiles(files: Iterable<File>): void {
  for (const file of files) void hold(file);
}

export function letGo(key: string): void {
  contents.delete(key);
  newest.delete(key);
  publish(entries.filter((entry) => entry.key !== key));
}

/** Adds to what the person says about a file. The file is read again once they pause. */
export function say(key: string, next: (choices: BookChoices) => BookChoices): void {
  const entry = entries.find((one) => one.key === key);
  if (entry !== undefined) change(key, { choices: next(entry.choices), notTaken: null });
}

/** Holds what totals of a file should be. They stay when the file is read another way. */
export function sayTotals(key: string, said: TotalsSaid): void {
  const entry = entries.find((one) => one.key === key);
  if (entry !== undefined)
    change(key, { expected: withTotals(entry.expected, said), notTaken: null });
}

/** Holds which papers of a file were checked. How it is read stays as it is. */
export function sayChecked(key: string, checked: readonly string[]): void {
  change(key, { checked, notTaken: null });
}

/** Takes back everything said about a file, when it can no longer be read with it. */
export function startAgain(key: string): void {
  change(key, { choices: {}, asked: [], checked: [], notTaken: null });
}

/*
 * Taking a file in outlasts the page it was asked on: where it stands is kept with the file, so
 * whoever left meanwhile finds it on its line.
 */

/** From now until it is answered, the file is not taken in a second time and not removed. */
export function startTaking(key: string, taking: Taking): void {
  change(key, { taking, notTaken: null });
}

export function failTaking(key: string, why: string): void {
  change(key, { taking: null, notTaken: why });
}

/**
 * The file is in. Its line stays with a link to what became of it. Its content is let go, unless
 * rows are left to settle: then it waits on the page, with what was said, to be settled and added.
 */
export function markTaken(key: string, { id, rows }: Pick<BookFile, 'id' | 'rows'>): void {
  const taken = { fileId: id, words: takenWords(rows), ...standingOfFile(rows) };
  if (taken.counts.flagged > 0) {
    // What was checked is in the book now, or waits with the file itself.
    change(key, { taking: null, taken, checked: [] });
    return;
  }
  contents.delete(key);
  change(key, { status: 'taken', taking: null, taken, reading: null, asked: [] });
}

/* A file without figures is kept as a document (keep-as.ts). That outlasts the page as well. */

/** Keeps what the person says a file is. */
export function sayAs(key: string, said: SaidAs): void {
  const entry = entries.find((one) => one.key === key);
  if (entry !== undefined) change(key, { saidAs: { ...entry.saidAs, ...said }, notKept: null });
}

/** Keeps what is said once for several files. What was said of one of them itself stands. */
export function sayForAll(keys: readonly string[], said: SaidAs): void {
  publish(
    entries.map((entry) =>
      keys.includes(entry.key)
        ? { ...entry, saidForAll: { ...entry.saidForAll, ...said }, notKept: null }
        : entry,
    ),
  );
}

/** Puts a workbook or a text file among the files to keep, or back among those to add. */
export function treatAsDocument(key: string, asDocument: boolean): void {
  change(key, { asDocument, notKept: null });
}

/** From now until each is answered, they are not kept a second time and not removed. */
export function startKeeping(keys: readonly string[]): void {
  publish(
    entries.map((entry) =>
      keys.includes(entry.key) ? { ...entry, isKeeping: true, notKept: null } : entry,
    ),
  );
}

export function failKeeping(key: string, why: string): void {
  change(key, { isKeeping: false, notKept: why });
}

/** The file is a document now. Its line stays with a link to it, and its content is let go. */
export function markKept(key: string, kept: DocumentAddResult): void {
  contents.delete(key);
  change(key, { status: 'kept', isKeeping: false, kept, reading: null, asked: [] });
}

/** A held file as the API takes one, or null once its content has been let go. */
export function contentOf(
  file: Pick<HeldFile, 'key' | 'name'>,
): { fileName: string; contentBase64: string } | null {
  const contentBase64 = contents.get(file.key);
  return contentBase64 === undefined ? null : { fileName: nameToSend(file.name), contentBase64 };
}

/** A held file as it was chosen, for the person to look at. */
export function originalOf(file: Pick<HeldFile, 'key'>): Promise<Blob> {
  const content = contents.get(file.key);
  return content === undefined
    ? Promise.reject(new Error('This file is no longer on the page.'))
    : Promise.resolve(new Blob([bytesFrom(content) as BlobPart]));
}

/** What the API is sent to read a held file, or null once its content has been let go. */
export function bodyOf(
  file: Pick<HeldFile, 'key' | 'name'>,
  choices: BookChoices,
): { fileName: string; contentBase64: string; choices: BookChoices } | null {
  const content = contentOf(file);
  return content === null ? null : { ...content, choices };
}

/** Keeps the newest reading of a file, and adds what it asks to what was asked before. */
function keepReading(key: string, request: number, reading: BookReading): void {
  const entry = entries.find((one) => one.key === key);
  if (entry?.status !== 'held' || (newest.get(key) ?? 0) > request) return;
  newest.set(key, request);
  const known = new Set(entry.asked.map((item) => item.key));
  const asks = askedBy(reading);
  const now = new Map(asks.map((item) => [item.key, item]));
  change(key, {
    reading,
    // A question asked again may be worded by what the file says now.
    asked: [
      ...entry.asked.map((item) => now.get(item.key) ?? item),
      ...asks.filter((item) => !known.has(item.key)),
    ],
  });
}

/**
 * The page of a held paper as it is drawn to be pointed at, with the few after it. They are kept
 * while the paper is looked at: what a person says about a file changes nothing of its pages.
 */
export function pagesQuery(file: Pick<HeldFile, 'key' | 'name'>, page: number) {
  const from = firstPageAsked(page);
  return queryOptions({
    ...ASKED_AT_ONCE,
    queryKey: ['book-pages', file.key, from],
    queryFn: (): Promise<BookPages> => {
      const content = contentOf(file);
      return content === null
        ? Promise.reject(new Error('This file is no longer on the page.'))
        : drawPages({ ...content, from });
    },
    staleTime: Infinity,
    retry: false,
  });
}

export const readingKey = (key: string): readonly unknown[] => ['book-reading', key];

/**
 * One reading of a held file. A query, so that whatever refreshes the portal's pages refreshes it
 * too: another file taken in, a record from a form, a colleague's save.
 */
function readingQuery(file: HeldFile, choices: BookChoices) {
  return queryOptions({
    ...ASKED_AT_ONCE,
    queryKey: [...readingKey(file.key), choices],
    queryFn: async () => {
      const body = bodyOf(file, choices);
      if (body === null) throw new Error('This file is no longer on the page.');
      const request = ++requests;
      const read = withSubjects(withMisreadColumns(await readBook(body)));
      const reading = await withOtherNames(read);
      keepReading(file.key, request, reading);
      return reading;
    },
    // While it is taken in or kept, the page keeps what the person pressed the button under.
    enabled: file.status === 'held' && file.taking === null && !file.isKeeping,
    staleTime: Infinity,
    // The last reading is kept with the file; the ones before it are large and not looked at again.
    gcTime: 30_000,
    retry: false,
  });
}

/** Long enough to take several answers given in a row as one, short enough not to be waited for. */
export const PAUSE_MS = 450;

/** A value once it has stood still for a moment. */
export function usePaused<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    if (settled === value) return undefined;
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [settled, value, ms]);
  return settled;
}

/** Why a file could not be read, in words that say what to do. */
export interface NotRead {
  words: string;
  /** What the page offers for it: to ask again, to take the answers back, or nothing. */
  help: 'again' | 'over' | null;
}

export interface ReadingNow {
  /** The newest reading there is, or null before the first. */
  reading: BookReading | null;
  /** The reading holds everything the person has said, so what it shows is what would be taken in. */
  settled: boolean;
  /** Why the last attempt gave no reading. It stands until the file has been read again. */
  problem: NotRead | null;
  /** The person asked to have it read again, and no answer is there yet. */
  isAgain: boolean;
  again: () => void;
}

/** Refusals that are about the moment and not about the file. */
const PASSING: ReadonlySet<number> = new Set([401, 408, 409, 429]);

export function whyNotRead(error: unknown, name = ''): NotRead {
  if (!(error instanceof ApiError)) return { words: describeActionError(error), help: 'again' };
  if (error.status >= 500)
    return { words: 'Something went wrong while the file was read. Try again.', help: 'again' };
  if (PASSING.has(error.status)) return { words: describeActionError(error), help: 'again' };
  if (error.status === 403)
    return { words: 'Files are read by operations and the deal team.', help: null };
  if (error.status === 413)
    return { words: `This file is too large. ${howToCut(name)}`, help: null };
  // What was sent was not taken: the answer names the part, and says in its words what is wrong.
  const [part] = error.status === 400 ? (error.problem.errors ?? []) : [];
  return { words: part === undefined ? error.message : sentence(part.message), help: 'over' };
}

export function useReading(file: HeldFile): ReadingNow {
  const choices = usePaused(file.choices, PAUSE_MS);
  const query = useQuery({ ...readingQuery(file, choices), placeholderData: keepPreviousData });
  const problem = query.isError && !query.isFetching ? whyNotRead(query.error, file.name) : null;
  const [asked, setAsked] = useState<{ choices: BookChoices; problem: NotRead | null }>();
  // What was pressed stays, and the words with it: gone for a moment, they would take the focus.
  const isAgain = query.isFetching && asked?.choices === choices && choices === file.choices;
  return {
    reading: query.data ?? file.reading,
    settled:
      query.isSuccess && !query.isPlaceholderData && !query.isFetching && choices === file.choices,
    problem: isAgain ? asked.problem : problem,
    isAgain,
    again: () => {
      setAsked({ choices, problem });
      void query.refetch();
    },
  };
}

/** The files the person who is signed in has added, in the order they did. */
export function useHeldFiles(): readonly HeldFile[] {
  const all = useSyncExternalStore(subscribe, () => entries);
  const owner = personHere();
  return useMemo(() => all.filter((entry) => entry.owner === owner), [all, owner]);
}

export function useHeldFile(key: string | undefined): HeldFile | undefined {
  return useHeldFiles().find((file) => file.key === key);
}
