import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { problemDetails } from '@pb/contracts';
import type { BookKind, TakeBack } from '@pb/contracts';
import {
  CO_INVEST,
  FUND_FOUR,
  PROGRAM,
  bookAs,
  rowsReader,
  smallBook,
  takeAndApprove,
} from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { doublesAs, settle } from './doubles-kit.js';
import type { Pair } from './doubles-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';
import { differences, takeBackAs, takeItBack, wholeBook } from './take-back-kit.js';
import type { Book, TakeBackAs } from './take-back-kit.js';

/*
 * A file whose records were joined with others since (decision 0041 D39, docs/18 section 28): what
 * the join holds on to waits until the join is undone, two records of the file itself leave with it
 * joined as they are, and a join of two others is no reason to keep a file.
 */

let h: Harness;
let ops: BookAs;
let back: TakeBackAs;
/** The book as it is before each of these, and after it once more. */
let before: Book;

const GROWTH = 'Example Growth Partners';
const GROWTH_LLC = 'Example Growth Partners LLC';
const PLACEHOLDER = 'Placeholder Capital';
const MEADOW = 'Trial Meadow Capital';
const MEADOW_LLC = 'Trial Meadow Capital LLC';
const MEADOW_LP = 'Trial Meadow Capital LP';

beforeAll(async () => {
  h = await startHarness({ emptyBook: true, bookReader: rowsReader });
  ops = bookAs(h, 'ops.one');
  back = takeBackAs(h, 'ops.one');
  await takeAndApprove(ops, smallBook);
}, 180_000);
afterAll(async () => {
  await h.close();
});
beforeEach(async () => {
  before = await wholeBook(h);
});

const sponsor = (name: string, more = {}): GivenRow => ({
  kind: 'sponsor',
  values: { sponsor: name, ...more },
});
const fund = (name: string, of: string, more = {}): GivenRow => ({
  kind: 'fund',
  values: { fund: name, sponsor: of, ...more },
});
/** These names are new ones, however close they are to others. */
const areNew = (party: 'sponsor' | 'fund', ...names: string[]) => ({
  names: names.map((name) => ({ party, name, recordId: null })),
});
async function idOf(kind: BookKind, name: string): Promise<string> {
  const { items } = await ops.records(kind, `?q=${encodeURIComponent(name)}&limit=200`);
  const found = items.find(({ values }) => values[kind] === name);
  if (found === undefined) throw new Error(`no ${kind} ${name}`);
  return found.id;
}
const pairOf = async (
  kind: Pair[0],
  [stays, leaves]: readonly [stays: string, leaves: string],
): Promise<Pair> => [kind, await idOf(kind, stays), await idOf(kind, leaves)];
const counted = (groups: TakeBack['leaves']): string =>
  groups.map(({ called, count }) => `${count} ${called}`).join(', ');
/** What stays, in short: why, and how many of what. */
const staysOf = ({ stays }: TakeBack): string[][] =>
  stays.map(({ because, rows }) => [because, counted(rows)]);
const refusal = async (fileId: string): Promise<string> => {
  const { digest } = await back.show(fileId);
  const answer = await back
    .send(fileId, { command: 'ask', reason: 'The wrong file', digest })
    .expect(422);
  return problemDetails.parse(answer.body).detail ?? '';
};

describe('a file with a record that was joined with one on file since', () => {
  const wrong = [
    sponsor(GROWTH_LLC, { description: 'Made up for a test' }),
    fund('Sample Orchard Fund I', GROWTH_LLC),
    {
      kind: 'contact',
      values: { fullName: 'Ada Example', sponsor: GROWTH_LLC, email: 'ada@growth.example' },
    },
  ] satisfies GivenRow[];

  it('is taken back once the join is undone, and the book is as if it had never come', async () => {
    const file = await takeAndApprove(ops, wrong, areNew('sponsor', GROWTH_LLC));
    const loaded = await wholeBook(h);
    const pair = await pairOf('sponsor', [GROWTH, GROWTH_LLC]);
    await settle(h, pair);

    const shown = await back.show(file.id);
    expect(staysOf(shown)).toEqual([['join', '1 sponsor']]);
    expect(shown.stays[0]).toMatchObject({
      words: `Two records were joined since (${GROWTH_LLC} is now ${GROWTH}). Undo that first to take these back too.`,
      pair: { kind: 'sponsor', stays: pair[1], leaves: pair[2] },
      rows: [{ titles: [GROWTH_LLC] }],
    });
    expect(counted(shown.leaves)).toBe('1 fund, 1 person');
    expect(await refusal(file.id)).toContain('rests on part of what this file added');

    await settle(h, pair);
    expect(differences(loaded, await wholeBook(h))).toEqual([]);
    const free = await back.show(file.id);
    expect([free.stays, counted(free.leaves)]).toEqual([[], '1 sponsor, 1 fund, 1 person']);
    await takeItBack(h, file.id);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });

  it('waits as well when the record of the file is the one that stayed', async () => {
    const file = await takeAndApprove(ops, wrong, areNew('sponsor', GROWTH_LLC));
    const pair = await pairOf('sponsor', [GROWTH_LLC, GROWTH]);
    await settle(h, pair);
    const shown = await back.show(file.id);
    expect(staysOf(shown)).toEqual([['join', '1 sponsor']]);
    expect(shown.stays[0]?.words).toContain(`${GROWTH} is now ${GROWTH_LLC}`);

    // The rest of it may go now, and the join can still be undone after it.
    await takeItBack(h, file.id, { restOnly: true });
    await settle(h, pair);
    await takeItBack(h, file.id);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });

  it('is asked for in vain once two people joined it in the meantime', async () => {
    const file = await takeAndApprove(ops, wrong, areNew('sponsor', GROWTH_LLC));
    await back.ask(file.id);
    const pair = await pairOf('sponsor', [GROWTH, GROWTH_LLC]);
    await settle(h, pair);
    const { open, digest } = await takeBackAs(h, 'head.one').show(file.id);
    expect(open?.changed).toBe(true);
    await takeBackAs(h, 'head.one').send(file.id, { command: 'approve', digest }).expect(422);
    await settle(h, pair);
    // Undone, it would do again what was asked for.
    await takeBackAs(h, 'head.one').approve(file.id);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });
});

describe('a file whose own records were joined with each other', () => {
  const twice = [
    sponsor(MEADOW),
    sponsor(MEADOW_LLC, { tier: 'sponsor_tier.core', description: 'Said of the second alone' }),
    fund('Trial Meadow Fund I', MEADOW),
    fund('Trial Meadow Fund II', MEADOW_LLC),
    {
      kind: 'holding',
      values: {
        investmentNumber: 'SB-301',
        company: 'Trial Clover Works',
        vehicle: CO_INVEST,
        sponsor: MEADOW_LLC,
        asOf: '2025-03-31',
        cost: '2000000.00',
      },
    },
    {
      kind: 'contact',
      values: { fullName: 'Bo Sample', sponsor: MEADOW_LLC, email: 'bo@meadow.example' },
    },
  ] satisfies GivenRow[];

  it('is taken back with both, and the same file is new again', async () => {
    const file = await takeAndApprove(ops, twice, areNew('sponsor', MEADOW_LLC));
    await settle(h, await pairOf('sponsor', [MEADOW, MEADOW_LLC]));
    const shown = await back.show(file.id);
    expect(shown.stays).toEqual([]);
    // The name the join kept goes with the two, and both are named.
    expect(counted(shown.leaves)).toBe(
      '2 sponsors, 2 funds, 1 company, 1 investment, 1 person, 1 statement, 1 other name',
    );
    expect(shown.leaves[0]?.titles).toEqual([MEADOW, MEADOW_LLC]);
    await takeItBack(h, file.id);
    expect(differences(before, await wholeBook(h))).toEqual([]);

    const again = await takeAndApprove(ops, twice, areNew('sponsor', MEADOW_LLC));
    expect(again.rows.map(({ effect }) => effect)).toEqual(twice.map(() => 'new'));
    const pair = await pairOf('sponsor', [MEADOW, MEADOW_LLC]);
    expect((await doublesAs(h, 'ops.one').show(pair)).isJoined).toBe(false);
    await takeItBack(h, again.id);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });

  it('is taken back with three that became one, in whichever order they were joined', async () => {
    const third = [...twice, sponsor(MEADOW_LP), fund('Trial Meadow Fund III', MEADOW_LP)];
    for (const [first, second] of [
      [
        [MEADOW_LLC, MEADOW_LP],
        [MEADOW, MEADOW_LLC],
      ],
      [
        [MEADOW, MEADOW_LLC],
        [MEADOW, MEADOW_LP],
      ],
    ] as const) {
      const file = await takeAndApprove(ops, third, areNew('sponsor', MEADOW_LLC, MEADOW_LP));
      await settle(h, await pairOf('sponsor', first));
      await settle(h, await pairOf('sponsor', second));
      const shown = await back.show(file.id);
      expect([shown.stays, shown.leaves[0]]).toMatchObject([[], { called: 'sponsors', count: 3 }]);
      await takeItBack(h, file.id);
      expect(differences(before, await wholeBook(h))).toEqual([]);
    }
  });

  it('keeps both while a later file says something of the one', async () => {
    const file = await takeAndApprove(ops, twice, areNew('sponsor', MEADOW_LLC));
    const later = await takeAndApprove(ops, [fund('Trial Meadow Fund IV', MEADOW_LLC)]);
    const loaded = await wholeBook(h);
    const pair = await pairOf('sponsor', [MEADOW, MEADOW_LLC]);
    await settle(h, pair);
    const shown = await back.show(file.id);
    expect(shown.stays).toMatchObject([
      { because: 'file', fileId: later.id, rows: [{ called: 'sponsors', count: 2 }] },
    ]);

    await takeItBack(h, file.id, { restOnly: true });
    await takeItBack(h, later.id);
    // Both are still one, and can be two again.
    await settle(h, pair);
    expect(differences(loaded, await wholeBook(h)).filter((one) => one.includes('is new'))).toEqual(
      [],
    );
    await takeItBack(h, file.id);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });

  it('waits when a company was written for the join alone', async () => {
    const rows: GivenRow[] = [
      sponsor(MEADOW),
      fund('Trial Meadow Fund V', MEADOW),
      fund('Trial Meadow Fund V, L.P.', MEADOW),
      {
        kind: 'commitment',
        values: {
          vehicle: PROGRAM,
          fund: 'Trial Meadow Fund V, L.P.',
          sponsor: MEADOW,
          committed: '3000000.00',
          commitmentDate: '2024-03-15',
        },
      },
    ];
    const file = await takeAndApprove(ops, rows, areNew('fund', 'Trial Meadow Fund V, L.P.'));
    const loaded = await wholeBook(h);
    const pair = await pairOf('fund', ['Trial Meadow Fund V', 'Trial Meadow Fund V, L.P.']);
    await settle(h, pair);
    const shown = await back.show(file.id);
    expect(shown.stays.map(({ because }) => because)).toEqual(['join']);
    await settle(h, pair);
    expect(differences(loaded, await wholeBook(h))).toEqual([]);
    await takeItBack(h, file.id);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });
});

describe('a file with rows that a join of two others moved', () => {
  it('is taken back as it is, and the two are still one', async () => {
    const other = await takeAndApprove(ops, [sponsor(GROWTH_LLC)], areNew('sponsor', GROWTH_LLC));
    const [with_, pair] = [await wholeBook(h), await pairOf('sponsor', [GROWTH, GROWTH_LLC])];
    const file = await takeAndApprove(ops, [
      fund('Sample Orchard Fund I', GROWTH_LLC),
      {
        kind: 'deal',
        values: {
          name: 'Trial Orchard Deal',
          sponsor: GROWTH_LLC,
          receivedDate: '2025-02-03',
          stage: 'deal_stage.sourced',
        },
      },
    ]);
    await settle(h, pair);
    const shown = await back.show(file.id);
    expect([shown.stays, counted(shown.leaves)]).toEqual([[], '1 fund, 1 deal']);
    await takeItBack(h, file.id);
    expect((await doublesAs(h, 'ops.one').show(pair)).isJoined).toBe(true);
    await settle(h, pair);
    expect(differences(with_, await wholeBook(h))).toEqual([]);
    await takeItBack(h, other.id);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });

  it('gives an investment its sponsor back once the join that moved it is undone', async () => {
    const other = await takeAndApprove(ops, [sponsor(GROWTH_LLC)], areNew('sponsor', GROWTH_LLC));
    const file = await takeAndApprove(ops, [
      {
        kind: 'holding',
        values: {
          investmentNumber: 'SB-002',
          company: 'Sample Harbor Foods',
          vehicle: CO_INVEST,
          sponsor: GROWTH_LLC,
          asOf: '2025-03-31',
        },
      },
    ]);
    const pair = await pairOf('sponsor', [GROWTH, GROWTH_LLC]);
    await settle(h, pair);
    expect(staysOf(await back.show(file.id))).toEqual([['join', '1 investment']]);
    await settle(h, pair);
    const shown = await back.show(file.id);
    expect(shown.stays).toEqual([]);
    expect(shown.goesBack).toMatchObject([
      { changes: [{ label: 'Sponsor', now: GROWTH_LLC, before: PLACEHOLDER }] },
    ]);
    await takeItBack(h, file.id);
    await takeItBack(h, other.id);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });

  it('gives nothing back to a record that was closed since', async () => {
    const other = await takeAndApprove(
      ops,
      [sponsor('Placeholder Capital Partners')],
      areNew('sponsor', 'Placeholder Capital Partners'),
    );
    const file = await takeAndApprove(ops, [
      {
        kind: 'holding',
        values: {
          investmentNumber: 'SB-002',
          company: 'Sample Harbor Foods',
          vehicle: CO_INVEST,
          sponsor: GROWTH,
          asOf: '2025-03-31',
        },
      },
    ]);
    const pair = await pairOf('sponsor', ['Placeholder Capital Partners', PLACEHOLDER]);
    await settle(h, pair);
    expect(staysOf(await back.show(file.id))).toEqual([['join', '1 investment']]);
    await settle(h, pair);
    await takeItBack(h, file.id);
    await takeItBack(h, other.id);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });

  it('gives a deal its fund back once the join that moved it is undone', async () => {
    const [first, second, twice] = ['I', 'II', 'II, L.P.'].map((of) => `Sample Willow Fund ${of}`);
    const other = await takeAndApprove(
      ops,
      [first, second, twice].map((name) => fund(name ?? '', PLACEHOLDER)),
      areNew('fund', twice ?? ''),
    );
    const deal = await ops.enter({
      kind: 'deal',
      values: {
        name: 'Trial Willow Deal',
        sponsor: PLACEHOLDER,
        fund: first ?? '',
        receivedDate: '2025-02-03',
        stage: 'deal_stage.sourced',
      },
    });
    const loaded = await wholeBook(h);
    const file = await ops.enter({
      kind: 'deal',
      recordId: (await ops.records('deal', '?q=Trial%20Willow%20Deal')).items[0]?.id ?? '',
      values: { fund: twice ?? '' },
    });
    const pair = await pairOf('fund', [second ?? '', twice ?? '']);
    await settle(h, pair);
    expect(staysOf(await back.show(file.id))).toEqual([['join', '1 deal']]);
    await settle(h, pair);
    await takeItBack(h, file.id);
    expect(differences(loaded, await wholeBook(h))).toEqual([]);
    await takeItBack(h, deal.id);
    await takeItBack(h, other.id);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });

  it('keeps the sponsor of a fund that a join closed, for when that is undone', async () => {
    const file = await takeAndApprove(ops, [sponsor(MEADOW), fund('Trial Meadow Fund VI', MEADOW)]);
    const later = await takeAndApprove(
      ops,
      [fund('Trial Meadow Fund VI, L.P.', MEADOW)],
      areNew('fund', 'Trial Meadow Fund VI, L.P.'),
    );
    const pair = await pairOf('fund', ['Trial Meadow Fund VI', 'Trial Meadow Fund VI, L.P.']);
    await settle(h, pair);
    const shown = await back.show(file.id);
    expect(staysOf(shown)).toEqual([['join', '1 fund, 1 sponsor']]);
    await settle(h, pair);
    await takeItBack(h, later.id);
    await takeItBack(h, file.id);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });
});

it('leaves the rest of the book alone in all of these', async () => {
  // Nothing of the tests above is left: the fund and the sponsors of the small book are as they were.
  expect((await ops.records('fund')).items.map(({ values }) => values.fund)).toContain(FUND_FOUR);
  expect((await ops.records('sponsor')).items.map(({ values }) => values.sponsor)).not.toContain(
    GROWTH_LLC,
  );
});
