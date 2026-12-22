import { eq, inArray, sql } from 'drizzle-orm';
import type { Principal } from '@pb/adapters';
import type { BookSheet, BookTotalKept, BookTotalsBody } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import {
  ControlTotals,
  ROW_COUNT,
  bookField,
  placeOfTotal,
  readTotal,
  totalKey,
} from '@pb/validation';
import type { ComparedTotal, TotalPlace } from '@pb/validation';
import { fmtDate } from '../common/dates.js';
import { fmtAmount } from '../common/format.js';
import { ProblemError } from '../common/problem.js';
import { systemStep } from '../common/system-step.js';
import type { AuditWriter } from '../db/db.service.js';
import type { LoadedBookFile } from './staged.js';

/*
 * What the totals of a file should be, by the source it was made from (decision 0041, D23). They
 * are kept with the reading of the file, so whoever opens it sees them held against what goes into
 * the book. Rows are approved while one differs only with a reason, which stays with the total,
 * the sum and the approval. Nobody has to give any. A person who is not shown every row of a file
 * is shown no total of it either: a difference would say what the hidden rows hold (SEC-5.3).
 */

/** The people of the totals by their names: they are stored by their ids. */
export async function withNames(
  tx: Tx,
  totals: readonly BookTotalKept[],
): Promise<BookTotalKept[]> {
  const ids = totals.flatMap(({ by, reason }) => [by ?? [], reason?.by ?? []].flat());
  if (ids.length === 0) return [...totals];
  const u = schema.appUser;
  const people = await tx
    .select({ id: u.id, name: u.displayName })
    .from(u)
    .where(inArray(u.id, [...new Set(ids)]));
  const names = new Map(people.map(({ id, name }) => [id, name]));
  const nameOf = (id: string | null): string | null => names.get(id ?? '') ?? null;
  return totals.map((total) => ({
    ...total,
    by: nameOf(total.by),
    reason: total.reason === null ? null : { ...total.reason, by: nameOf(total.reason.by) },
  }));
}

/** Refuses a total that is no number, each beside its own field. */
export function requireNumbers(totals: BookTotalsBody['totals'], at: 'totals' | 'expected'): void {
  const errors = totals.flatMap(({ given }, i) =>
    given === null || readTotal(given) !== null
      ? []
      : [
          {
            path: `${at}.${i}.given`,
            message: 'Write a total as a number: 412,000,000 or 412m.',
          },
        ],
  );
  if (errors.length > 0) throw new ProblemError(400, 'validation', errors[0]?.message, errors);
}

function requireSheets(totals: BookTotalsBody['totals'], sheets: readonly BookSheet[]): void {
  const names = new Set(sheets.map(({ name }) => name));
  const errors = totals.flatMap(({ sheet }, i) =>
    names.has(sheet)
      ? []
      : [{ path: `totals.${i}.sheet`, message: `This file has no sheet called ${sheet}.` }],
  );
  if (errors.length > 0) throw new ProblemError(400, 'validation', errors[0]?.message, errors);
}

/** Writes what is kept, as a step of the person's command: an approver writes no file. */
export async function saveTotals(
  tx: Tx,
  principal: Principal,
  fileId: string,
  totals: readonly BookTotalKept[],
): Promise<void> {
  const { reading } = schema.intakeFile;
  await systemStep(tx, principal, async () => {
    await tx
      .update(schema.intakeFile)
      .set({
        reading: sql`jsonb_set(coalesce(${reading}, '{}'::jsonb), '{expected}', ${JSON.stringify(totals)}::jsonb)`,
      })
      .where(eq(schema.intakeFile.id, fileId));
  });
}

/**
 * Keeps what lines of a file should be, line by line: what is not named stays as it is, so two
 * people can give the totals of two sheets at once. Answers every total of the file.
 */
export async function giveTotals(
  tx: Tx,
  audit: AuditWriter,
  principal: Principal,
  file: LoadedBookFile,
  given: BookTotalsBody['totals'],
  at: Date,
): Promise<BookTotalKept[]> {
  if (file.hidden > 0)
    throw new ProblemError(
      403,
      'forbidden',
      'Rows of this file are not shown to you, so its totals are given by someone who sees every row.',
    );
  requireNumbers(given, 'totals');
  requireSheets(given, file.book.sheets);
  const now = new Map(file.totals.map((total) => [totalKey(total), total]));
  const changes = given.flatMap((total) => {
    const key = totalKey(total);
    const place = placeOfTotal(total);
    const before = now.get(key)?.given ?? null;
    const after = total.given;
    if (before === after) return [];
    if (after === null) now.delete(key);
    // Another total is another question: the reason given for the last one does not answer it.
    else
      now.set(key, {
        ...place,
        given: after,
        by: principal.userId,
        at: at.toISOString(),
        reason: null,
      });
    return [{ ...place, before, after }];
  });
  if (changes.length === 0) return file.totals;
  const totals = [...now.values()];
  await saveTotals(tx, principal, file.book.id, totals);
  await audit({
    action: 'intake.totals',
    entity: 'stg.intake_file',
    entityId: file.book.id,
    details: { fileName: file.book.fileName, totals: changes },
  });
  return totals;
}

/** "Holdings, Paid in to date, USD, 30 Sep 2026": which line of a file, in one phrase. */
function lineWords(
  { sheet, measure, currency, type, date, vehicle }: TotalPlace,
  sheets: readonly BookSheet[],
): string {
  const kind = sheets.find(({ name }) => name === sheet)?.kind ?? null;
  const label = kind === null ? undefined : bookField(kind, measure)?.label;
  return [
    sheet,
    measure === ROW_COUNT ? 'Rows' : (label ?? measure),
    currency,
    type?.split('.').at(-1)?.replaceAll('_', ' '),
    date?.length === 10 ? fmtDate(date) : date,
    vehicle,
  ]
    .filter((word) => word !== undefined && word !== '')
    .join(', ');
}

/** What the approval keeps of the totals: said of each that differs, and counted of the rest. */
type TotalsAtApproval =
  | { notCompared: number }
  | {
      agree: number;
      differ: (TotalPlace & {
        given: string;
        inBook: string;
        apart: string;
        reason: string;
      })[];
    };

export interface HeldTotals {
  details: { totals?: TotalsAtApproval };
  /** What is kept from now on; null when nothing of it changed. */
  totals: BookTotalKept[] | null;
}

/** A reason answers the total it was given for, while what goes into the book is what it was. */
const isAnswered = ({ reason }: BookTotalKept, { inBook }: ComparedTotal): boolean =>
  reason !== null && reason.inBook === inBook;

/**
 * Holds every total of a file against what of it goes into the book, before rows are approved. One
 * that differs takes a reason, once for the same total and the same sum. One reason is said for
 * the approval as a whole, like the one for a figure that is locked.
 */
export function holdTotals(
  file: LoadedBookFile,
  reason: string | undefined,
  { userId }: Principal,
  at: Date,
): HeldTotals {
  const { totals: kept, book } = file;
  if (kept.length === 0) return { details: {}, totals: null };
  if (file.hidden > 0) return { details: { totals: { notCompared: kept.length } }, totals: null };
  const control = new ControlTotals(book);
  const held = kept.map((total) => ({ total, compared: control.compare(total) }));
  const differ = held.filter(({ compared }) => !compared.agrees);
  const open = differ.filter(({ total, compared }) => !isAnswered(total, compared));
  if (open.length > 0 && reason === undefined) throw reasonNeeded(open, book.sheets);
  const answers = new Map(
    open.map(({ total, compared: { inBook } }) => [
      total,
      { text: reason ?? '', by: userId, at: at.toISOString(), inBook },
    ]),
  );
  return {
    details: {
      totals: {
        agree: held.length - differ.length,
        differ: differ.map(({ total, compared: { inBook, apart } }) => ({
          ...placeOfTotal(total),
          given: total.given,
          inBook,
          apart,
          reason: (answers.get(total) ?? total.reason)?.text ?? '',
        })),
      },
    },
    totals:
      open.length === 0
        ? null
        : kept.map((total) => ({ ...total, reason: answers.get(total) ?? total.reason })),
  };
}

/** The most differences one refusal names; the page shows them all. */
const MOST_NAMED = 3;

function reasonNeeded(
  open: readonly { total: BookTotalKept; compared: ComparedTotal }[],
  sheets: readonly BookSheet[],
): ProblemError {
  const each = open.slice(0, MOST_NAMED).map(({ total, compared }) => {
    const { measure } = total;
    const sum = measure === ROW_COUNT ? compared.inBook : fmtAmount(compared.inBook);
    return `${lineWords(total, sheets)} should be ${total.given} and is ${sum} in this file`;
  });
  const more = open.length - each.length;
  const [only = ''] = each;
  const words =
    open.length === 1
      ? only
      : `${open.length} totals differ from what they should be: ${[...each, ...(more > 0 ? [`and ${more} more`] : [])].join('; ')}`;
  return new ProblemError(
    422,
    'workflow-precondition',
    `${words}. Say why it goes into the book as it is.`,
    [{ path: 'reason', message: 'Say why the rows are added although a total differs.' }],
  );
}
