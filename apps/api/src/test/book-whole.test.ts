import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { alignedQuarterEnd } from '@pb/calc';
import { investmentPage } from '@pb/contracts';
import type { BookKind, BookValues } from '@pb/contracts';
import { BOOK_KIND_ORDER } from '@pb/validation';
import { bookAs, effectsOf, problemsOf, rowsReader, takeAndApprove } from './book-kit.js';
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

beforeAll(async () => {
  full = await startHarness({ bookReader: rowsReader });
  empty = await startHarness({ emptyBook: true, bookReader: rowsReader });
  from = bookAs(full, 'ops.one');
  to = bookAs(empty, 'ops.one');
  for (const kind of KINDS)
    given.push(...(await recordsOf(from, kind)).map((values) => ({ kind, sheet: kind, values })));
}, 120_000);
afterAll(async () => {
  await full.close();
  await empty.close();
});

describe('a whole portfolio put into an empty book', () => {
  it('goes in at once, and every record reads back as it was', async () => {
    expect(new Set(given.map(({ kind }) => kind)).size).toBeGreaterThan(13);
    const file = await takeAndApprove(to, given);
    expect(file.counts).toMatchObject({ new: given.length, problem: 0 });
    expect(new Set(file.rows.map(({ status }) => status))).toEqual(new Set(['promoted']));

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
  }, 60_000);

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
        .map(({ id: _id, vehicleId: _v, sponsorId: _s, hq: _hq, ...figures }) => figures)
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
