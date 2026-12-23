import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { alignedQuarterEnd } from '@pb/calc';
import { investmentPage } from '@pb/contracts';
import type { BookKind, BookValues } from '@pb/contracts';
import { BOOK_KIND_ORDER } from '@pb/validation';
import { DEAL_ENTRY_STAGES, dealStageCode } from '@pb/workflows';
import { bookAs, confirmCases, effectsOf, problemsOf, rowsReader } from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * A whole portfolio, taken out of one book kind by kind and put into an empty one (decision 0041,
 * D6): nothing is asked, nothing is lost, and the pages show the same figures.
 */

/** The kinds operations keep: the names that are restricted are for an approver (docs/05 SEC-5.3). */
const KINDS = BOOK_KIND_ORDER.filter((kind) => kind !== 'restricted_name');

let full: Harness;
let empty: Harness;
let from: BookAs;
let to: BookAs;
/** What the first book holds, as its forms show it. */
let given: GivenRow[] = [];

const recordsOf = async (book: BookAs, kind: BookKind): Promise<BookValues[]> => {
  const { items, nextCursor } = await book.records(kind, '?limit=200');
  expect(nextCursor).toBeNull();
  return items.map(({ values }) => values);
};

/**
 * What the committee decided of a deal is not brought in from another book (docs/18 section 4):
 * one on its way from there comes in at IC, and is approved here. One that is over comes in as it
 * ended (section 4.5).
 */
const ENTRIES = new Set<string | null | undefined>(
  [...DEAL_ENTRY_STAGES, 'Closed' as const].map(dealStageCode),
);
const asBroughtIn = (kind: BookKind, values: BookValues): BookValues =>
  kind === 'deal' && !ENTRIES.has(values.stage)
    ? { ...values, stage: dealStageCode('IC') }
    : values;

/**
 * An investment has one draft of a base case at a time (docs/18 section 13), so a later case of
 * the same file waits, with its plan, until the first is confirmed.
 */
const laterCases = (rows: readonly GivenRow[]): GivenRow[] => {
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

beforeAll(async () => {
  full = await startHarness({ bookReader: rowsReader });
  empty = await startHarness({
    emptyBook: true,
    bookReader: rowsReader,
    // Who loads a whole book also records its base cases, as the owner of the private portal does.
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
  from = bookAs(full, 'ops.one');
  to = bookAs(empty, 'owner.one');
  for (const kind of KINDS)
    for (const values of await recordsOf(from, kind))
      given.push({ kind, sheet: kind, values: asBroughtIn(kind, values) });
}, 120_000);
afterAll(async () => {
  await full.close();
  await empty.close();
});

describe('a whole portfolio put into an empty book', () => {
  it('goes in at once but for a second base case, and every record reads back as it was', async () => {
    expect(new Set(given.map(({ kind }) => kind)).size).toBeGreaterThan(16);
    const later = laterCases(given).length;
    expect(later).toBeGreaterThan(0);
    const taken = await to.take(given);
    expect(taken.counts).toMatchObject({ new: given.length - later, problem: later });
    await to.command(taken.id, { command: 'approve' });
    await confirmCases(empty, 'head.one');
    // The same file again: what waited for the first case goes in now.
    const again = await to.take(given);
    expect(problemsOf(again.rows)).toEqual([]);
    const file = await to.command(again.id, { command: 'approve' });
    expect(new Set(file.rows.map(({ status }) => status))).toEqual(new Set(['promoted']));
    await confirmCases(empty, 'head.one');

    const asOne = (values: BookValues): string => JSON.stringify(Object.entries(values).sort());
    for (const kind of KINDS) {
      const before = given.filter((row) => row.kind === kind).map(({ values }) => values);
      const numbered = new Set(before.map((values) => values.investmentNumber ?? null));
      const back = (await recordsOf(to, kind)).map((values) =>
        // The older commitments of the first book have no position, so no number, beside them.
        'investmentNumber' in values && !numbered.has(values.investmentNumber ?? null)
          ? { ...values, investmentNumber: null }
          : values,
      );
      const expected = before.map(({ periodEnd, ...values }) =>
        // A company may close its books some days beside the quarter's end: the quarter is kept.
        kind === 'quarter' && typeof periodEnd === 'string'
          ? { ...values, periodEnd: alignedQuarterEnd(periodEnd, 7) }
          : { ...values, ...(periodEnd === undefined ? {} : { periodEnd }) },
      );
      const kept = new Set(back.map(asOne));
      expect(
        expected.map(asOne).filter((one) => !kept.has(one)),
        kind,
      ).toEqual([]);
      // A company behind a wall in the first book is still among what a fund holds there.
      if (kind !== 'company') expect(back, kind).toHaveLength(before.length);
    }
  }, 90_000);

  it('shows the same figures for every investment', async () => {
    const shown = async (h: Harness) => {
      const answer = await h
        .http()
        .get('/api/v1/investments?limit=100')
        .set('authorization', h.as('ops.one'))
        .expect(200);
      return investmentPage
        .parse(answer.body)
        .items.filter(({ dealType }) => dealType !== 'deal_type.primary_fund')
        .map(
          ({
            id: _id,
            vehicleId: _v,
            sponsorId: _s,
            sponsorFundId: _f,
            companyId: _c,
            ...rest
          }) => {
            const { hq: _hq, ...figures } = rest;
            return figures;
          },
        )
        .sort((a, b) => a.investmentNumber.localeCompare(b.investmentNumber));
    };
    const [before, after] = [await shown(full), await shown(empty)];
    expect(before.length).toBeGreaterThan(15);
    expect(after).toEqual(before);
  });

  it('changes nothing when it comes again, in whatever order', async () => {
    given = [...given].reverse();
    const { rows } = await to.read(given);
    expect(problemsOf(rows)).toEqual([]);
    expect(new Set(effectsOf(rows))).toEqual(new Set(['unchanged']));
  }, 30_000);
});
