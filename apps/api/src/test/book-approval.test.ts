import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { intakeFilePage, problemDetails } from '@pb/contracts';
import type { BookCommandBody, BookFile } from '@pb/contracts';
import { BookFileRefusal } from '../book/reader.js';
import type { BookFileReader } from '../book/reader.js';
import {
  CLIENT_FUND,
  CONTINUATION,
  CO_INVEST,
  CO_INVEST_TWO,
  FUND_THREE,
  PROGRAM,
  bookAs,
  changesOf,
  countOf,
  effectsOf,
  eventsOf,
  problemsOf,
  rowsReader,
  smallBook,
  takeAndApprove,
} from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * The approval of staged rows (decision 0041, D6): what a person was shown is what is written.
 * When the record has moved since, nothing is written and the rows are shown again.
 */

let h: Harness;
let ops: BookAs;
let deal: BookAs;
let head: BookAs;
/** What the reader answers a file it is told to refuse. */
let refuse: BookFileRefusal | null = null;
const reader: BookFileReader = {
  ...rowsReader,
  read: (input) => {
    if (refuse !== null) throw refuse;
    return rowsReader.read(input);
  },
};

beforeAll(async () => {
  h = await startHarness({ emptyBook: true, bookReader: reader });
  ops = bookAs(h, 'ops.one');
  deal = bookAs(h, 'deal_team');
  head = bookAs(h, 'head.one');
  await takeAndApprove(ops, smallBook);
});
afterAll(async () => {
  await h.close();
});

const told = async (
  who: BookAs,
  file: BookFile,
  body: BookCommandBody,
  status: number,
): Promise<string> => {
  const answer = await who.post(`files/${file.id}/commands`, body).expect(status);
  return problemDetails.parse(answer.body).detail ?? '';
};
const cost = (asOf: string, amount: string, vehicle = CO_INVEST): GivenRow => ({
  kind: 'holding',
  values: {
    investmentNumber: vehicle === CO_INVEST ? 'SB-003' : 'SB-004',
    company: 'Trial Fern Logistics',
    vehicle,
    asOf,
    cost: amount,
  },
});

describe('a record that moved between the reading and the approval', () => {
  it('is not written over: the row is compared again, shown, and then approved', async () => {
    const staged = await ops.take([cost('2025-03-31', '6000000.00')]);
    expect(changesOf(staged.rows[0])).toEqual(['Cost at Mar 31, 2025: 5000000.00 to 6000000.00']);
    // Somebody corrects the same figure in the meantime.
    const [held] = (await ops.records('holding', '?q=SB-003')).items;
    await deal.enter({ kind: 'holding', recordId: held?.id ?? '', values: { cost: '5500000.00' } });

    expect(await told(ops, staged, { command: 'approve' }, 422)).toBe(
      'Row 2 of Sheet 1: the record has changed since the file was read, so nothing was written. The rows now show what adding them would change. Look at them once more, then approve.',
    );
    expect((await ops.records('holding', '?q=SB-003')).items[0]?.values.cost).toBe('5500000.00');
    const again = await ops.file(staged.id);
    expect(again.rows[0]).toMatchObject({ status: 'validated', effect: 'changed' });
    expect(changesOf(again.rows[0])).toEqual(['Cost at Mar 31, 2025: 5500000.00 to 6000000.00']);

    const done = await ops.command(staged.id, { command: 'approve' });
    expect(done.rows[0]?.status).toBe('promoted');
    expect((await ops.records('holding', '?q=SB-003')).items[0]?.values.cost).toBe('6000000.00');
  });

  it('writes no row of the file when one of them has to be shown again', async () => {
    const staged = await ops.take([
      { kind: 'mark', values: { investmentNumber: 'SB-005', asOf: '2024-12-31', value: '7.00' } },
      cost('2025-03-31', '6200000.00'),
    ]);
    await deal.enter({
      kind: 'holding',
      recordId: (await ops.records('holding', '?q=SB-003')).items[0]?.id ?? '',
      values: { cost: '6100000.00' },
    });
    const before = await countOf(h, 'mon.valuation');
    await told(ops, staged, { command: 'approve' }, 422);
    expect(await countOf(h, 'mon.valuation')).toBe(before);
    // Only the row that moved is asked about again; the other can go in on its own.
    const mark = staged.rows[0]?.id ?? '';
    const part = await ops.command(staged.id, { command: 'approve', rowIds: [mark] });
    expect(part.rows.map((row) => row.status)).toEqual(['promoted', 'validated']);
  });

  it('is no reason to ask again when somebody wrote the same: there is nothing left to do', async () => {
    const rows = [cost('2024-12-31', '4900000.00', CO_INVEST_TWO)];
    const [first, second] = [await ops.take(rows), await ops.take(rows, undefined, 'again.xlsx')];
    expect(second?.id).toBe(first?.id);
    const other = await ops.take([
      ...rows,
      { kind: 'mark', values: { investmentNumber: 'SB-004', asOf: '2024-12-31', value: '8.00' } },
    ]);
    await ops.command(first?.id ?? '', { command: 'approve' });
    const statements = await countOf(h, 'mon.position_statement');
    const done = await ops.command(other.id, { command: 'approve' });
    expect(done.rows.map((row) => row.status)).toEqual(['promoted', 'promoted']);
    expect(await countOf(h, 'mon.position_statement')).toBe(statements);
  });

  it('goes to no vehicle the person was not shown', async () => {
    const quarter = (company: string): GivenRow => ({
      kind: 'quarter',
      values: { company, periodEnd: '2025-03-31', ev: '90000000.00' },
    });
    const holds = (company: string, investmentNumber: string, vehicle: string) =>
      ops.enter({
        kind: 'holding',
        values: {
          investmentNumber,
          company,
          vehicle,
          sponsor: 'Placeholder Capital',
          dealType: 'deal_type.co_invest_equity',
          entryDate: '2024-01-31',
          asOf: '2025-03-31',
          cost: '100.00',
        },
      });
    // Shown for the one vehicle that held the company: it stays that one's.
    const foods = await ops.take([quarter('Sample Harbor Foods')]);
    expect(foods.rows[0]?.title).toBe(`Sample Harbor Foods in ${CO_INVEST}, Mar 31, 2025`);
    await holds('Sample Harbor Foods', 'SB-009', CO_INVEST_TWO);
    await ops.command(foods.id, { command: 'approve' });
    expect((await ops.records('quarter', '?q=harbor')).items).toHaveLength(1);
    // Shown for every vehicle that held it, when there are more by now: it is shown again.
    const fern = await ops.take([quarter('Trial Fern Logistics')]);
    const vehiclesOf = (file: BookFile) =>
      (file.rows[0]?.links ?? []).flatMap((link) => (link.party === 'vehicle' ? link.name : []));
    expect(vehiclesOf(fern).sort()).toEqual([CO_INVEST, CO_INVEST_TWO]);
    await holds('Trial Fern Logistics', 'SB-010', CONTINUATION);
    await told(ops, fern, { command: 'approve' }, 422);
    expect(vehiclesOf(await ops.file(fern.id)).sort()).toEqual([
      CO_INVEST,
      CO_INVEST_TWO,
      CONTINUATION,
    ]);
    await ops.command(fern.id, { command: 'approve' });
    expect((await ops.records('quarter', '?q=fern')).items).toHaveLength(3);
  });

  it('goes to the investment or the account the person was shown, and to no other', async () => {
    const bakery = 'Sample Dune Bakery';
    const holds = (investmentNumber: string, company: string, entryDate: string) =>
      ops.enter({
        kind: 'holding',
        values: {
          investmentNumber,
          company,
          vehicle: CO_INVEST_TWO,
          sponsor: 'Placeholder Capital',
          dealType: 'deal_type.co_invest_equity',
          entryDate,
          asOf: '2025-03-31',
          cost: '100.00',
        },
        names: [{ party: 'investment', name: investmentNumber, recordId: null }],
      });
    const edit = async (investmentNumber: string, values: Record<string, string>) =>
      ops.enter({
        kind: 'holding',
        recordId:
          (await ops.records('holding', '?q=bakery')).items.find(
            (item) => item.values.investmentNumber === investmentNumber,
          )?.id ?? '',
        values,
      });
    /** What the row is on when it is read, and when the record has moved under it. */
    const onAfter = async (row: GivenRow, moves: () => Promise<unknown>): Promise<unknown[]> => {
      const on = (file: BookFile) => file.rows[0]?.links.at(-1)?.recordName;
      const staged = await ops.take([row]);
      await moves();
      expect(await told(ops, staged, { command: 'approve' }, 422)).toContain('has changed since');
      const again = await ops.file(staged.id);
      expect(again.rows[0]?.status).toBe('validated');
      return [on(staged), on(again)];
    };
    const flow = { date: '2024-07-31', flowType: 'flow_type.contribution', amount: '111.00' };
    await holds('SB-050', bakery, '2022-01-31');

    // The only account with the fund is a client's until the vehicle has its own.
    const account = `${CLIENT_FUND} for ${PROGRAM}`;
    expect(
      await onAfter(
        { kind: 'cash_flow', values: { ...flow, fund: CLIENT_FUND, vehicle: PROGRAM } },
        () =>
          ops.enter({
            kind: 'commitment',
            values: {
              vehicle: PROGRAM,
              fund: CLIENT_FUND,
              committed: '5000000.00',
              commitmentDate: '2024-06-28',
            },
          }),
      ),
    ).toEqual([`${account}, Example Pension Plan`, account]);
    // The first investment in a company ends before the date of the row, and a second one begins.
    const at = `${bakery} in ${CO_INVEST_TWO}`;
    const value = { company: bakery, vehicle: CO_INVEST_TWO, asOf: '2024-12-31', value: '700.00' };
    expect(
      await onAfter({ kind: 'mark', values: value }, async () => {
        await edit('SB-050', { exitDate: '2024-06-28' });
        await holds('SB-051', bakery, '2024-08-30');
      }),
    ).toEqual([`SB-050 ${at}`, `SB-051 ${at}`]);
    // A number is given to another investment.
    expect(
      await onAfter(
        { kind: 'cash_flow', values: { ...flow, investmentNumber: 'SB-051' } },
        async () => {
          await edit('SB-051', { investmentNumber: 'SB-052' });
          await edit('SB-050', { investmentNumber: 'SB-051' });
        },
      ),
    ).toEqual([`SB-051 ${at}`, `SB-051 ${at}`]);
    expect((await ops.records('cash_flow', '?q=bakery')).items).toEqual([]);
    expect((await ops.records('mark', '?q=bakery')).items).toEqual([]);
  });

  it('is shown again when what somebody added since decides whether a figure counts', async () => {
    const kelp = { investmentNumber: 'SB-055', company: 'Trial Kelp Storage', vehicle: CO_INVEST };
    await ops.enter({
      kind: 'holding',
      values: {
        ...kelp,
        sponsor: 'Placeholder Capital',
        dealType: 'deal_type.co_invest_equity',
        asOf: '2024-09-30',
        cost: '100.00',
      },
      names: [{ party: 'investment', name: 'SB-055', recordId: null }],
    });
    const recordId = (await ops.records('holding', '?q=kelp')).items[0]?.id ?? '';
    const edit = (values: Record<string, string>) =>
      ops.enter({ kind: 'holding', recordId, values });
    /** What the row says once the record has moved under it; told of it, the person decides. */
    const saysAfter = async (row: GivenRow, moves: () => Promise<unknown>) => {
      const staged = await ops.take([row]);
      expect(staged.rows[0]?.findings).toEqual([]);
      await moves();
      expect(await told(ops, staged, { command: 'approve' }, 422)).toContain('has changed since');
      const again = await ops.file(staged.id);
      expect(effectsOf((await ops.command(staged.id, { command: 'approve' })).rows)).toEqual([
        'new',
      ]);
      return again.rows[0]?.findings.map((f) => f.message);
    };
    const mark = (asOf: string): GivenRow => ({
      kind: 'mark',
      values: { ...kelp, asOf, value: '900.00' },
    });
    expect(await saysAfter(mark('2023-06-30'), () => edit({ entryDate: '2024-01-31' }))).toEqual([
      'Jun 30, 2023 is before the investment date, Jan 31, 2024. Check the two dates.',
    ]);
    expect(await saysAfter(mark('2025-03-31'), () => edit({ exitDate: '2024-10-31' }))).toEqual([
      'Mar 31, 2025 is after the exit date, Oct 31, 2024: the value counts as what is still owed for the sale. Check the two dates if the investment was still held.',
    ]);
    const commits = {
      vehicle: PROGRAM,
      fund: FUND_THREE,
      committed: '3000000.00',
      commitmentDate: '2024-06-28',
    };
    expect(
      await saysAfter({ kind: 'commitment', values: commits }, () =>
        ops.enter({ kind: 'commitment', values: { ...commits, client: 'Example Pension Plan' } }),
      ),
    ).toEqual([
      `${FUND_THREE} for ${PROGRAM} is on record too: Example Pension Plan, 3,000,000. Both are counted. If this row is about the same money, name the client.`,
    ]);
  });

  it('stays as it is when the row no longer reads well, and says why', async () => {
    const staged = await ops.take([
      { kind: 'mark', values: { investmentNumber: 'SB-002', asOf: '2023-12-29', value: '3.00' } },
    ]);
    // The value of the quarter is locked at another day of it by the time the row is approved.
    await takeAndApprove(ops, [
      { kind: 'mark', values: { investmentNumber: 'SB-002', asOf: '2023-12-31', value: '4.00' } },
    ]);
    expect(await told(ops, staged, { command: 'approve' }, 422)).toMatch(
      /^Row 2 of Sheet 1 cannot be added: /,
    );
    expect((await ops.file(staged.id)).rows[0]?.status).toBe('validated');
  });
});

describe('the rows a person names', () => {
  it('are decided on once, and belong to the file', async () => {
    const staged = await ops.take([
      { kind: 'mark', values: { investmentNumber: 'SB-005', asOf: '2024-03-31', value: '1.00' } },
      { kind: 'mark', values: { investmentNumber: 'SB-005', asOf: '2024-06-30', value: '2.00' } },
    ]);
    const other = await ops.take([
      { kind: 'mark', values: { investmentNumber: 'SB-005', asOf: '2024-09-30', value: '3.00' } },
    ]);
    const [one = '', two = ''] = staged.rows.map((row) => row.id ?? '');
    const foreign = other.rows[0]?.id ?? '';
    const refused = async (rowIds: string[]) =>
      problemDetails.parse(
        (await ops.post(`files/${staged.id}/commands`, { command: 'approve', rowIds }).expect(400))
          .body,
      ).errors;
    const each = [
      {
        path: 'rowIds',
        message: 'Every row must belong to this file and still wait for a decision',
      },
    ];
    expect(await refused([foreign])).toEqual(each);

    const turned = await deal.command(staged.id, {
      command: 'reject',
      rowIds: [one],
      reason: 'The sponsor restated it',
    });
    expect(turned.rows.map((row) => row.status)).toEqual(['rejected', 'validated']);
    expect(await refused([one])).toEqual(each);
    // "All" is every row that still waits; a row turned down stays down.
    const done = await ops.command(staged.id, { command: 'approve' });
    expect(done.rows.map((row) => row.status)).toEqual(['rejected', 'promoted']);
    expect(await refused([two])).toEqual(each);
    expect((await ops.records('mark', '?q=birch')).items.map((m) => m.values.asOf)).not.toContain(
      '2024-03-31',
    );
  });

  it('are turned down with a reason only', async () => {
    const staged = await ops.take([
      { kind: 'mark', values: { investmentNumber: 'SB-005', asOf: '2023-12-31', value: '1.00' } },
    ]);
    await told(ops, staged, { command: 'reject' }, 422);
    expect((await ops.file(staged.id)).rows[0]?.status).toBe('validated');
  });

  it('of a file nobody took in are none', async () => {
    await head
      .post('files/00000000-0000-4000-8000-000000000000/commands', { command: 'approve' })
      .expect(404);
    await h
      .http()
      .get('/api/v1/book/files/not-an-id')
      .set('authorization', h.as('ops.one'))
      .expect(404);
  });
});

describe('a file added again', () => {
  const call = (investmentNumber: string, contribution: string): GivenRow => ({
    kind: 'cash_flow',
    values: { investmentNumber, date: '2025-02-14', contribution },
  });
  const rows = [call('SB-001', '1000.00'), call('SB-020', '2000.00'), call('SB-021', '3000.00')];
  const standing = (file: BookFile) => file.rows.map((row) => `${row.effect}, ${row.status}`);

  it('has what it lacked by now: its rows are compared again, and can be approved', async () => {
    const staged = await ops.take(rows);
    expect(standing(staged)).toEqual(['new, validated', 'problem, flagged', 'problem, flagged']);
    await ops.command(staged.id, { command: 'approve' });
    await ops.enter({
      kind: 'holding',
      values: {
        investmentNumber: 'SB-020',
        company: 'Trial Willow Freight',
        vehicle: CO_INVEST,
        sponsor: 'Placeholder Capital',
        dealType: 'deal_type.co_invest_equity',
        entryDate: '2025-01-31',
        asOf: '2025-03-31',
        cost: '2000.00',
      },
    });
    const again = await ops.take(rows);
    expect(again).toMatchObject({ id: staged.id, duplicate: true });
    expect(standing(again)).toEqual(['new, promoted', 'new, validated', 'problem, flagged']);
    expect(again.rows[1]?.title).toContain('Trial Willow Freight');
    expect(problemsOf(again.rows)).toEqual([
      'Sheet 1 4: Investment number SB-021 is not on record. Correct it, or add the investment as a holding first.',
    ]);
    expect((await eventsOf(h, staged.id)).at(-1)).toMatchObject({
      action: 'intake.revalidate',
      details: { fileName: 'holdings.xlsx', rows: 1 },
    });

    const done = await ops.command(staged.id, { command: 'approve' });
    expect(done.rows.map((row) => row.status)).toEqual(['promoted', 'promoted', 'flagged']);
    const flows = (await ops.records('cash_flow', '?q=willow')).items;
    expect(flows.map((flow) => flow.values.amount)).toEqual(['2000.00']);
  });

  it('changes nothing when nothing of it can be settled yet', async () => {
    const before = await countOf(h, 'mon.cash_flow');
    const again = await ops.take(rows);
    expect(again.duplicate).toBe(true);
    expect(again.rows.map((row) => row.status)).toEqual(['promoted', 'promoted', 'flagged']);
    await ops.command(again.id, { command: 'approve' });
    expect(await countOf(h, 'mon.cash_flow')).toBe(before);
  });

  it('and read better than it was then is taken in again, once: the figure is put right', async () => {
    const paper = (value: string): GivenRow[] => [
      { kind: 'mark', values: { investmentNumber: 'SB-005', asOf: '2022-12-31', value } },
    ];
    const valued = async () =>
      (await ops.records('mark', '?q=SB-005')).items
        .filter((mark) => mark.values.asOf === '2022-12-31')
        .map((mark) => mark.values.value);
    const then = await ops.take(paper('9000.00'));
    await head.command(then.id, { command: 'approve' });
    expect(await valued()).toEqual(['9000.00']);

    // The same bytes, read by a version that sees they are in thousands.
    const asItWas = { ...rowsReader };
    const better = vi.spyOn(rowsReader, 'read').mockImplementation((input) =>
      asItWas.read({
        ...input,
        bytes: Buffer.from(JSON.stringify({ rows: paper('9000000.00') })),
      }),
    );
    try {
      const now = await ops.take(paper('9000.00'));
      expect(now.duplicate).toBe(false);
      expect(now.id).not.toBe(then.id);
      expect(standing(now)).toEqual(['changed, validated']);
      await head.command(now.id, { command: 'approve', reason: 'The paper is in thousands' });
      expect(await valued()).toEqual(['9000000.00']);
      expect(await ops.take(paper('9000.00'))).toMatchObject({ id: now.id, duplicate: true });
    } finally {
      better.mockRestore();
    }
  });

  it('and taken in by a version that kept no word of its reading is taken in again, and changes nothing', async () => {
    const given = [call('SB-001', '4000.00')];
    const then = await ops.take(given);
    await ops.command(then.id, { command: 'approve' });
    const before = await countOf(h, 'mon.cash_flow');
    await h.runtime.db.exec(
      `update stg.intake_file set content_hash = md5(content_hash) || md5(id::text) where id = '${then.id}'`,
    );
    const now = await ops.take(given);
    expect(now.counts).toEqual({ new: 0, changed: 0, unchanged: 1, problem: 0 });
    await ops.command(now.id, { command: 'approve' });
    expect(await countOf(h, 'mon.cash_flow')).toBe(before);
  });
});

describe('a file that gives no rows', () => {
  it('is refused in the words of the reader, a file that is too large as such', async () => {
    refuse = new BookFileRefusal('This file has a password. Save it without one and add it again.');
    const locked = await ops.post('readings', ops.upload([])).expect(422);
    expect(problemDetails.parse(locked.body).detail).toBe(
      'This file has a password. Save it without one and add it again.',
    );
    refuse = new BookFileRefusal('This file is too large.', true);
    await ops.post('files', ops.upload([])).expect(413);
    refuse = null;
  });

  it('says so when it can be read and holds nothing', async () => {
    const reading = await ops.read([]);
    expect(reading.rows).toEqual([]);
    expect(reading.findings.map((f) => f.message)).toEqual([
      'No row of this file was read as a record. Say what its sheets hold, or add another file.',
    ]);
  });
});

describe('text that no database keeps', () => {
  // Half a character: what is left of one when a long text is cut in the middle of it.
  const half = '\ud83c';

  it('is marked where it stood, and the row that holds it is asked about', async () => {
    const given = {
      rows: [
        {
          kind: 'sponsor' as const,
          sheet: `Managers ${half}`,
          values: { sponsor: `Placeholder ${half} Capital` },
        },
        {
          kind: 'sponsor' as const,
          sheet: `Managers ${half}`,
          values: { sponsor: 'Sample Lantern Partners' },
          findings: [
            {
              code: 'odd',
              severity: 'note' as const,
              message: `The heading "Rating\u0000${half}" is not known.`,
              field: null,
              cell: null,
            },
          ],
        },
      ],
      findings: [
        {
          code: 'odd',
          severity: 'note' as const,
          message: `One cell holds "${half}".`,
          field: null,
          cell: null,
        },
      ],
    };
    const taken = await ops.take(given, { names: [] }, `managers ${half}.xlsx`);
    expect(taken.fileName).toBe('managers \ufffd.xlsx');
    expect(taken.sheets[0]?.name).toBe('Managers \ufffd');
    expect(taken.findings.map(({ message }) => message)).toEqual(['One cell holds "\ufffd".']);
    expect(problemsOf(taken.rows)).toEqual([
      'Managers \ufffd 2: Name: It holds characters that cannot be read. Type it again.',
    ]);
    expect(taken.rows[1]?.findings[0]?.message).toBe(
      'The heading "Rating\ufffd\ufffd" is not known.',
    );
    const done = await ops.command(taken.id, {
      command: 'approve',
      reason: `From the ${half} list`,
    });
    expect(done.rows.map(({ status }) => status)).toEqual(['flagged', 'promoted']);
  });

  it('is refused in a form, beside its field', async () => {
    const answer = await ops
      .post('entries', {
        kind: 'sponsor',
        values: { sponsor: `Sample Lamp ${half} Partners` },
        reason: `New ${half}`,
      })
      .expect(400);
    expect(problemDetails.parse(answer.body).errors).toEqual([
      {
        path: 'values.sponsor',
        message: 'Name: It holds characters that cannot be read. Type it again.',
      },
    ]);
    const saved = await ops.enter({
      kind: 'sponsor',
      values: { sponsor: 'Sample Lamp Partners' },
      reason: `New ${half}`,
    });
    expect(saved.rows[0]?.status).toBe('promoted');
    expect((await ops.records('sponsor', `?q=${encodeURIComponent('lamp\u0000')}`)).items).toEqual(
      [],
    );
  });
});

describe('the list of everything taken in', () => {
  it('holds the files and the forms of the book beside the other intakes', async () => {
    const list = async (query: string) =>
      intakeFilePage.parse(
        (
          await h
            .http()
            .get(`/api/v1/intake/files${query}`)
            .set('authorization', h.as('ops.one'))
            .expect(200)
        ).body,
      ).items;
    const all = await list('?limit=100');
    expect(new Set(all.map((file) => file.source))).toEqual(new Set(['book', 'entry']));
    const files = await list('?limit=100&source=book');
    expect(files.length).toBeGreaterThan(0);
    expect(new Set(files.map((file) => file.source))).toEqual(new Set(['book']));
    const first = files.at(-1);
    expect(first).toMatchObject({ fileName: 'holdings.xlsx', status: 'promoted' });
    expect(first?.counts.promoted).toBe(smallBook.length);
    expect(effectsOf((await ops.read(smallBook)).rows)).not.toContain('new');
  });

  it('leaves a file of the book to the routes of the book', async () => {
    const staged = await ops.take([cost('2024-12-31', '4900000.00')]);
    const path = `/api/v1/intake/files/${staged.id}`;
    const auth = h.as('ops.one');
    await h.http().get(path).set('authorization', auth).expect(404);
    const approve = { command: 'approve' };
    await h.http().post(`${path}/commands`).set('authorization', auth).send(approve).expect(404);
    expect((await ops.file(staged.id)).rows[0]?.status).toBe('validated');
  });
});
