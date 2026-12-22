import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { keepPreviousData, queryOptions, useQuery } from '@tanstack/react-query';
import type { BookChoices, BookReading } from '@pb/contracts';
import definitions from '../../../../../config/definitions.json';
import { ApiError } from '../../api/client.js';
import { privateMode } from '../../app/env.js';
import { getCredential } from '../../app/session.js';
import { bytesOf } from '../../lib/file-bytes.js';
import { base64Of, EMPTY_FILE_PROBLEM } from '../intake/intake.js';
import { withSubjects } from './about-paper.js';
import { readBook } from './api.js';
import { askedBy, isPaper, sentence, withMisreadColumns } from './book.js';
import type { SettleItem } from './book.js';
import { withOtherNames } from './other-names.js';

/*
 * The files added on the page, held until they are taken in or removed. They live in the memory
 * of the page alone: going to another page and back keeps them, closing the tab lets them go, and
 * nothing of them is ever put in the browser's storage (decision 0041, D7).
 */

/** What became of a file that was taken in from here. */
export interface TakenIn {
  fileId: string;
  /** "41 added, 1 to settle". */
  words: string;
}

export interface HeldFile {
  key: string;
  name: string;
  /**
   * opening: its bytes are being read. held: the API reads it. same: a second copy of a file
   * already held. refused: not sent, and `problem` says why. taken: taken in.
   */
  status: 'opening' | 'held' | 'same' | 'refused' | 'taken';
  problem: string | null;
  choices: BookChoices;
  /** Everything the file has asked, in the order it did, so an answered question keeps its place. */
  asked: readonly SettleItem[];
  /** The last reading, shown while the file is read again. */
  reading: BookReading | null;
  /** Set on a file still held as well, when it was taken in with rows left to settle. */
  taken: TakenIn | null;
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
const publish = (next: readonly Entry[]): void => {
  entries = next;
  for (const listener of listeners) listener();
};
const change = (key: string, to: Partial<HeldFile>): void =>
  publish(entries.map((entry) => (entry.key === key ? { ...entry, ...to } : entry)));

/** One person has the whole private portal, whichever of their seats they are in. */
const personHere = (): string | null => (privateMode ? 'this page' : getCredential());

/** The documents' own limit, by either name it goes by in the settings. */
const LIMITS: { maxFileBytes?: number; maxPdfBytes: number } = definitions.documents;

/** The largest file the API takes. The page refuses a larger one before it is sent. */
export const LARGEST_FILE_BYTES: number = LIMITS.maxFileBytes ?? LIMITS.maxPdfBytes;

/** A size as "20 MB", rounded up to a tenth: a file over the limit never reads as the limit itself. */
export const sizeWords = (bytes: number): string =>
  `${Math.ceil((bytes / 1024 ** 2) * 10) / 10} MB`;

/** How a file that is too large is made smaller, by what sort of file it is. */
function howToCut(name: string): string {
  if (isPaper({ fileName: name }))
    return 'Print the pages you need to a PDF of their own, and add that.';
  return /\.(?:csv|tsv|txt)$/i.test(name)
    ? 'Split it into smaller files, and add those.'
    : 'Save the sheets you need as a workbook of their own, and add that.';
}

/** Why a file is not sent at all, or null when it may be. */
function sizeProblem({ name, size }: File): string | null {
  if (size === 0) return EMPTY_FILE_PROBLEM;
  if (size <= LARGEST_FILE_BYTES) return null;
  return `This file is ${sizeWords(size)}; the limit is ${sizeWords(LARGEST_FILE_BYTES)}. ${howToCut(name)}`;
}

/** The longest file name the API takes. */
const LONGEST_NAME = 200;

/** A longer name cut in its middle: its start and its ending say what the file is. */
const nameToSend = (name: string): string =>
  name.length <= LONGEST_NAME ? name : `${name.slice(0, 150)}...${name.slice(153 - LONGEST_NAME)}`;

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
    asked: [],
    reading: null,
    taken: null,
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
  if (entry !== undefined) change(key, { choices: next(entry.choices) });
}

/** Takes back everything said about a file, when it can no longer be read with it. */
export function startAgain(key: string): void {
  change(key, { choices: {}, asked: [] });
}

/**
 * The file is in. Its line stays with a link to what became of it. Its content is let go, unless
 * rows are left to settle: then it waits on the page, with what was said, to be settled and added.
 */
export function markTaken(key: string, taken: TakenIn, leftToSettle: boolean): void {
  if (leftToSettle) {
    change(key, { taken });
    return;
  }
  contents.delete(key);
  change(key, { status: 'taken', taken, reading: null, asked: [] });
}

/** What the API is sent for a held file, or null once its content has been let go. */
export function bodyOf(
  file: Pick<HeldFile, 'key' | 'name'>,
  choices: BookChoices,
): { fileName: string; contentBase64: string; choices: BookChoices } | null {
  const contentBase64 = contents.get(file.key);
  return contentBase64 === undefined
    ? null
    : { fileName: nameToSend(file.name), contentBase64, choices };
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

export const readingKey = (key: string): readonly unknown[] => ['book-reading', key];

/**
 * One reading of a held file. A query, so that whatever refreshes the portal's pages refreshes it
 * too: another file taken in, a record from a form, a colleague's save.
 */
function readingQuery(file: HeldFile, choices: BookChoices) {
  return queryOptions({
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
    enabled: file.status === 'held',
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

export interface ReadingNow {
  /** The newest reading there is, or null before the first. */
  reading: BookReading | null;
  /** The reading holds everything the person has said, so what it shows is what would be taken in. */
  settled: boolean;
  /** Why the last attempt gave no reading, in words that say what to do. */
  problem: { words: string; canRetry: boolean } | null;
  again: () => void;
}

/** Why a file was not read, and whether trying again could change it. */
export function whyNotRead(error: unknown, name = ''): { words: string; canRetry: boolean } {
  if (!(error instanceof ApiError))
    return { words: 'The portal did not answer. Try again.', canRetry: true };
  if (error.status === 403)
    return { words: 'Files are read by operations and the deal team.', canRetry: false };
  if (error.status === 413)
    return { words: `This file is too large. ${howToCut(name)}`, canRetry: false };
  if (error.status >= 500)
    return { words: 'Something went wrong while the file was read. Try again.', canRetry: true };
  // What was sent was not taken: the answer names the part, and says in its words what is wrong.
  const [part] = error.status === 400 ? (error.problem.errors ?? []) : [];
  return { words: part === undefined ? error.message : sentence(part.message), canRetry: false };
}

export function useReading(file: HeldFile): ReadingNow {
  const choices = usePaused(file.choices, PAUSE_MS);
  const query = useQuery({ ...readingQuery(file, choices), placeholderData: keepPreviousData });
  return {
    reading: query.data ?? file.reading,
    settled:
      query.isSuccess && !query.isPlaceholderData && !query.isFetching && choices === file.choices,
    problem: query.isError && !query.isFetching ? whyNotRead(query.error, file.name) : null,
    again: () => void query.refetch(),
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
