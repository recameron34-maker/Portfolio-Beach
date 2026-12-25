import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import type { BookKind, BookValues } from '@pb/contracts';
import { BOOK_KIND_ORDER } from '@pb/validation';
import { DEAL_ENTRY_STAGES, dealStageCode } from '@pb/workflows';
import type { BookAs, GivenRow } from './book-kit.js';
import { rowsReader } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/* A whole portfolio out of one book, kind by kind, as the rows of a file for another one. */

/** The restricted names are read by an approver and the auditor alone, so no such file has them. */
export const KINDS = BOOK_KIND_ORDER.filter((kind) => kind !== 'restricted_name');

export const recordsOf = async (book: BookAs, kind: BookKind): Promise<BookValues[]> => {
  const { items, nextCursor } = await book.records(kind, '?limit=200');
  expect(nextCursor).toBeNull();
  return items.map(({ values }) => values);
};

/**
 * What the committee decided of a deal is not brought in from another book (docs/18 section 4):
 * such a deal comes in at IC, and is approved here.
 */
const ENTRIES = new Set<string | null | undefined>(
  [...DEAL_ENTRY_STAGES, 'Closed' as const].map(dealStageCode),
);
const asBroughtIn = (kind: BookKind, values: BookValues): BookValues =>
  kind === 'deal' && !ENTRIES.has(values.stage)
    ? { ...values, stage: dealStageCode('IC') }
    : values;

/** What a book holds, as its forms show it, a sheet for each kind. */
export async function everythingOf(book: BookAs): Promise<GivenRow[]> {
  const out: GivenRow[] = [];
  for (const kind of KINDS)
    for (const values of await recordsOf(book, kind))
      out.push({ kind, sheet: kind, values: asBroughtIn(kind, values) });
  return out;
}

/**
 * An investment has one draft of a base case at a time (docs/18 section 13), so a later case of
 * the same file waits, with its plan, until the first is confirmed.
 */
export const laterCases = (rows: readonly GivenRow[]): GivenRow[] => {
  const of = ({ values }: GivenRow): string => `${values.company} in ${values.vehicle}`;
  const first = new Map<string, string>();
  for (const row of rows) {
    const [date, known] = [row.values.caseDate ?? '', first.get(of(row))];
    if (row.kind === 'base_case' && (known === undefined || date < known)) first.set(of(row), date);
  }
  return rows.filter(
    (row) =>
      (row.kind === 'base_case' || row.kind === 'base_case_year') &&
      row.values.caseDate !== first.get(of(row)),
  );
};

/** An empty book, and 'owner.one', who loads a whole one: its base cases as well, as the owner of the private portal does. */
export const startEmpty = (): Promise<Harness> =>
  startHarness({
    emptyBook: true,
    bookReader: rowsReader,
    extraUsers: () => [
      {
        id: randomUUID(),
        externalId: 'owner.one',
        displayName: 'Test owner',
        email: 'owner@portfolio-beach.example',
        roles: ['operations' as const, 'deal_team' as const],
        clientIds: [],
      },
    ],
  });
