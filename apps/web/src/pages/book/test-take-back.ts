import type {
  BookFile,
  BookKind,
  BookOrigins,
  BookRecord,
  TakeBack,
  TakeBackCommandBody,
  TakeBackGroup,
  TakeBackRequest,
  TakeBackReturn,
  TakeBacksWaiting,
} from '@pb/contracts';
import { D } from '@pb/calc';
import { BOOK_KIND_SPECS, bookFieldsOf } from '@pb/validation';
import type { BookField } from '@pb/validation';
import type { StandInAnswer } from './test-api.js';

/*
 * Taking back what a file or a form wrote, as the API answers it (decision 0041 D39), for the tests
 * of its pages. The book as it stood before the first row of a file was added is kept, and taking
 * the file back brings that back: nothing here rests on anything, a test says so itself where it
 * is about that. A person is told by the roles they sign in with, for one of each is enough here.
 */

type Held = Map<BookKind, BookRecord[]>;

/**
 * A value as the API words it. No module of a page is asked: the browser journeys load this one as
 * it is, without what builds the pages.
 */
function worded(
  { type }: BookField,
  value: string | null,
  dayWords: (day: string) => string,
): string | null {
  if (value === null) return null;
  if (type === 'amount' || type === 'signed')
    return Number(D(value).toFixed(2)).toLocaleString('en-US', { minimumFractionDigits: 2 });
  return type === 'percent' ? `${D(value).times(100).toFixed(1)}%` : dayWords(value);
}

export interface TakeBacksOf {
  files: () => readonly BookFile[];
  held: Held;
  roles: () => readonly string[];
  /** Lets the same file be taken in again as a new one. */
  free: (file: BookFile) => void;
  problem: (status: number, detail: string) => StandInAnswer;
  /** A date in words, and any other text as it is. */
  dayWords: (day: string) => string;
  now: string;
}

type Kept = TakeBackRequest & { by: string };

const copyOf = (held: Held): Held =>
  new Map(
    [...held].map(([kind, records]) => [
      kind,
      records.map((record) => ({ ...record, values: { ...record.values } })),
    ]),
  );

export function standInTakeBacks({
  files,
  held,
  roles,
  free,
  problem,
  dayWords,
  now,
}: TakeBacksOf): {
  before: (file: BookFile) => void;
  answer: (method: string, path: string, body: unknown) => StandInAnswer | null;
} {
  const stood = new Map<string, Held>();
  const requests = new Map<string, Kept[]>();
  const me = (): string => roles().join(' ');
  const called = (kind: BookKind, n: number): string =>
    (n === 1 ? BOOK_KIND_SPECS[kind].label : BOOK_KIND_SPECS[kind].plural).toLowerCase();

  const was = (file: BookFile, kind: BookKind, id: string): BookRecord | undefined =>
    stood
      .get(file.id)
      ?.get(kind)
      ?.find((record) => record.id === id);
  const isIn = (file: BookFile): boolean => stood.has(file.id) && file.takenBack === undefined;

  const leavesOf = (file: BookFile): TakeBackGroup[] =>
    [...held].flatMap(([kind, records]) => {
      const left = isIn(file) ? records.filter(({ id }) => was(file, kind, id) === undefined) : [];
      const titles = left.map(({ title }) => title).sort();
      return left.length === 0
        ? []
        : [{ called: called(kind, left.length), count: left.length, titles: titles.slice(0, 6) }];
    });
  const returnsOf = (file: BookFile): TakeBackReturn[] =>
    [...held].flatMap(([kind, records]) =>
      records.flatMap(({ id, title, values }): TakeBackReturn[] => {
        const then = isIn(file) ? was(file, kind, id)?.values : undefined;
        if (then === undefined) return [];
        const changes = bookFieldsOf(kind).flatMap((field) => {
          const [is, before] = [values[field.key] ?? null, then[field.key] ?? null];
          if (is === before) return [];
          const words = (value: string | null): string | null => worded(field, value, dayWords);
          return [{ label: field.label, now: words(is), before: words(before) }];
        });
        return changes.length === 0
          ? []
          : [{ title: `${BOOK_KIND_SPECS[kind].label}: ${title}`, changes }];
      }),
    );

  const said = ({ by, ...request }: Kept): TakeBackRequest => ({ ...request, isOwn: by === me() });
  const show = (file: BookFile): TakeBack => {
    const [leaves, goesBack] = [leavesOf(file), returnsOf(file)];
    const all = requests.get(file.id) ?? [];
    const open = all.find(({ state }) => state === 'Asked');
    return {
      fileId: file.id,
      fileName: file.fileName,
      source: file.source,
      leaves,
      goesBack,
      goingBack: goesBack.length,
      stays: [],
      digest: `shown-${JSON.stringify([leaves, goesBack]).length}`,
      stops:
        file.takenBack !== undefined
          ? 'This file was taken back. Nothing of it is in the book.'
          : isIn(file)
            ? null
            : 'Nothing of this file is in the book yet. Turn its rows down instead.',
      open: open === undefined ? null : { ...said(open), changed: false },
      earlier: all
        .filter(({ state }) => state !== 'Asked')
        .map(said)
        .reverse(),
    };
  };

  const carryOut = (file: BookFile, request: Kept): void => {
    const counted = (groups: readonly TakeBackGroup[]): { called: string; count: number }[] =>
      groups.map(({ called: what, count }) => ({ called: what, count }));
    request.result = {
      left: counted(leavesOf(file)),
      wentBack: returnsOf(file).length,
      stayed: [],
    };
    const then = stood.get(file.id) ?? new Map<BookKind, BookRecord[]>();
    // The lists themselves are kept: the stand-in's other parts hold on to them.
    for (const [kind, records] of held)
      records.splice(0, records.length, ...(then.get(kind) ?? []));
    for (const row of file.rows)
      if (row.status === 'promoted') row.takenBack = true;
      else row.status = 'rejected';
    file.takenBack = { at: now, by: request.askedBy, reason: request.reason, isPart: false };
    delete file.figures;
    free(file);
  };

  const command = (file: BookFile, body: TakeBackCommandBody): StandInAnswer => {
    const { command: what, reason, digest, restOnly } = body;
    const all = requests.get(file.id) ?? [];
    const open = all.find(({ state }) => state === 'Asked');
    const name = me() === 'operations' ? 'Operations One' : 'Head One';
    if (what === 'ask') {
      if (reason === undefined || digest === undefined)
        return problem(400, 'Say why, and what was shown.');
      if (open !== undefined)
        return problem(
          409,
          'Taking this file back was asked for already, and waits for a decision.',
        );
      const request: Kept = {
        id: `00000000-0000-4000-8000-${String(900_000_000_000 + requests.size * 100 + all.length)}`,
        state: 'Asked',
        reason,
        restOnly: restOnly === true,
        askedBy: name,
        isOwn: true,
        askedAt: now,
        decidedBy: null,
        decidedAt: null,
        decisionReason: null,
        result: null,
        by: me(),
      };
      requests.set(file.id, [...all, request]);
      file.takeBackAsked = true;
      return { status: 200, body: show(file) };
    }
    if (open === undefined) return problem(409, 'Nothing waits for a decision here any more.');
    if (what === 'approve') {
      if (open.by === me() || !roles().includes('approver'))
        return problem(403, 'Another person approves it.');
      open.state = 'Done';
      carryOut(file, open);
    } else open.state = what === 'refuse' ? 'Refused' : 'Withdrawn';
    Object.assign(open, { decidedBy: name, decidedAt: now, decisionReason: reason ?? null });
    delete file.takeBackAsked;
    return { status: 200, body: show(file) };
  };

  const origins = (kind: BookKind, recordId: string): BookOrigins => ({
    kind,
    recordId,
    items: files()
      .filter(isIn)
      .filter(
        (file) =>
          was(file, kind, recordId) === undefined ||
          file.rows.some((row) => row.recordId === recordId && row.effect === 'changed'),
      )
      .map((file) => ({
        fileId: file.id,
        source: file.source,
        fileName: file.fileName,
        at: file.receivedAt,
        by: file.receivedBy,
        added: was(file, kind, recordId) === undefined,
        rows: file.rows.length,
      }))
      // It was not there before the file that added it, nor before any earlier one.
      .filter(({ added }, at, every) => !added || at === every.findLastIndex((one) => one.added))
      .reverse(),
  });

  return {
    before: (file) => {
      if (!stood.has(file.id)) stood.set(file.id, copyOf(held));
    },
    answer: (method, path, body) => {
      const about = /^\/book\/files\/([0-9a-f-]+)\/take-back(\/commands)?$/.exec(path);
      if (about !== null) {
        const file = files().find(({ id }) => id === about[1]);
        if (file === undefined) return problem(404, 'Not found');
        return about[2] === undefined
          ? { status: 200, body: show(file) }
          : command(file, body as TakeBackCommandBody);
      }
      if (method !== 'GET') return null;
      if (path === '/book/take-backs')
        return {
          status: 200,
          body: {
            items: files().flatMap((file) =>
              (requests.get(file.id) ?? [])
                .filter(({ state }) => state === 'Asked')
                .map(({ reason, askedBy, by, askedAt }) => ({
                  fileId: file.id,
                  source: file.source,
                  fileName: file.fileName,
                  reason,
                  askedBy,
                  isOwn: by === me(),
                  askedAt,
                })),
            ),
          } satisfies TakeBacksWaiting,
        };
      const from = /^\/book\/records\/([a-z_]+)\/([0-9a-f-]+)\/origins$/.exec(path);
      return from === null
        ? null
        : { status: 200, body: origins(from[1] as BookKind, from[2] ?? '') };
    },
  };
}
