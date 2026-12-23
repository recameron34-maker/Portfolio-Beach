import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { problemDetails } from '@pb/contracts';
import type { BookRecord, BookRow } from '@pb/contracts';
import {
  CLIENT,
  CO_INVEST,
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
 * The limits of a vehicle or a client, from a file or a form (docs/08 rule 27.5, decision 0041,
 * D27): one share in force for whose it is, what it is on and a day, with the document that says
 * so, and the one before it kept.
 */

let h: Harness;
let ops: BookAs;

beforeAll(async () => {
  h = await startHarness({ emptyBook: true, bookReader: rowsReader });
  ops = bookAs(h, 'ops.one');
  await takeAndApprove(ops, smallBook);
});
afterAll(async () => {
  await h.close();
});

const limitOf = (
  holder: GivenRow['values'],
  measure: string,
  limit: string,
  values: GivenRow['values'] = {},
): GivenRow => ({
  kind: 'limit',
  sheet: 'Limits',
  values: { asOf: '2025-01-01', measure: `limit_measure.${measure}`, limit, ...holder, ...values },
});
/** The same as its form sends it: a form has no sheet. */
const asForm = ({ kind, values }: GivenRow): Pick<GivenRow, 'kind' | 'values'> => ({
  kind,
  values,
});
const OF_VEHICLE = { vehicle: CO_INVEST };
const OF_CLIENT = { client: CLIENT };
const AGREEMENT = { document: 'Limited partnership agreement', page: '24' };

const said = (row: BookRow | undefined, severity: string): string[] =>
  (row?.findings ?? []).filter((f) => f.severity === severity).map((f) => f.message);
const inForce = (): Promise<{ id: string; line: string }[]> =>
  h.runtime.db.query(
    `select l.id, concat_ws(', ', coalesce(v.name, c.name), replace(l.measure, 'limit_measure.', ''),
            l.as_of::text, l.share::float8::text, l.document, l.page) as line
       from mon.exposure_limit l
       left join core.vehicle v on v.id = l.vehicle_id left join core.client c on c.id = l.client_id
      where l.status = 'record_status.approved' order by 2`,
  );
const kept = async (): Promise<string[]> => (await inForce()).map(({ line }) => line);
const own = async (title: string): Promise<BookRecord> => {
  const found = (await ops.records('limit')).items.find((one) => one.title === title);
  if (found === undefined) throw new Error(`no limit ${title}`);
  return found;
};
/** What a refused form says, by its field. */
const refusedBy = async (body: object): Promise<unknown> =>
  problemDetails.parse((await ops.post('entries', { kind: 'limit', ...body }).expect(400)).body)
    .errors;

describe('a limit from a file', () => {
  it('is a share for a vehicle or a client from a day on, with the document that says so', async () => {
    const file = [
      limitOf(OF_VEHICLE, 'company', '0.15', AGREEMENT),
      limitOf(OF_CLIENT, 'sponsor', '0.25', { document: 'Side letter', note: 'More with consent' }),
    ];
    const staged = await ops.take(file, undefined, 'opening.xlsx');
    expect(problemsOf(staged.rows)).toEqual([]);
    expect(effectsOf(staged.rows)).toEqual(['new', 'new']);
    expect(staged.rows.map((row) => row.title)).toEqual([
      `${CO_INVEST}, One company, Jan 1, 2025`,
      `${CLIENT}, One sponsor, Jan 1, 2025`,
    ]);
    // Nothing is a limit before somebody has approved it.
    expect(await kept()).toEqual([]);
    await ops.command(staged.id, { command: 'approve' });
    expect(await kept()).toEqual([
      `${CLIENT}, sponsor, 2025-01-01, 0.25, Side letter`,
      `${CO_INVEST}, company, 2025-01-01, 0.15, Limited partnership agreement, 24`,
    ]);
    expect((await ops.records('limit')).items).toMatchObject([
      {
        title: `${CLIENT}, One sponsor, Jan 1, 2025`,
        values: {
          vehicle: null,
          client: CLIENT,
          measure: 'limit_measure.sponsor',
          limit: '0.25',
          document: 'Side letter',
          page: null,
          note: 'More with consent',
        },
      },
      {
        title: `${CO_INVEST}, One company, Jan 1, 2025`,
        source: 'opening.xlsx, row 2 of Limits',
        values: {
          vehicle: CO_INVEST,
          client: null,
          limit: '0.15',
          asOf: '2025-01-01',
          ...AGREEMENT,
        },
      },
    ]);
    expect(await eventsOf(h, (await inForce())[1]?.id)).toMatchObject([
      {
        action: 'exposure_limit.create',
        entity: 'mon.exposure_limit',
        details: {
          about: CO_INVEST,
          measure: 'limit_measure.company',
          asOf: '2025-01-01',
          share: { before: null, after: '0.15' },
          document: { before: null, after: 'Limited partnership agreement' },
          fileName: 'opening.xlsx',
          sheet: 'Limits',
          row: 2,
        },
      },
    ]);
    expect(effectsOf((await ops.read(file)).rows)).toEqual(['unchanged', 'unchanged']);
  });

  it('takes the place of the one of its day, and a gap leaves where it is written as it was', async () => {
    const [, before] = await inForce();
    const staged = await ops.take([limitOf(OF_VEHICLE, 'company', '0.20')]);
    expect(effectsOf(staged.rows)).toEqual(['changed']);
    expect(changesOf(staged.rows[0])).toEqual(['At most: 0.15 to 0.2']);
    await ops.command(staged.id, { command: 'approve' });
    expect(await kept()).toContain(
      `${CO_INVEST}, company, 2025-01-01, 0.2, Limited partnership agreement, 24`,
    );
    expect(await countOf(h, 'mon.exposure_limit')).toBe(3);
    const [, now] = await inForce();
    expect((await eventsOf(h, now?.id))[0]).toMatchObject({
      details: { share: { before: '0.15', after: '0.2' }, supersedes: before?.id },
    });
  });

  it('asks about two shares for one thing, and counts one given twice once', async () => {
    const rows = [
      limitOf(OF_VEHICLE, 'fund', '0.3', { document: 'Agreement' }),
      limitOf(OF_VEHICLE, 'fund', '0.3', { document: 'Side letter' }),
      limitOf(OF_VEHICLE, 'fund', '0.35'),
      // Another thing it is on, and another day, are limits of their own.
      limitOf(OF_VEHICLE, 'region', '0.35'),
      limitOf(OF_VEHICLE, 'fund', '0.35', { asOf: '2026-01-01' }),
    ];
    const read = await ops.read(rows);
    expect(effectsOf(read.rows)).toEqual(['new', 'new', 'problem', 'new', 'new']);
    expect(said(read.rows[1], 'note')).toEqual([
      `Row 2 gives another document for one fund of ${CO_INVEST} from Jan 1, 2025: that one is kept.`,
      'Row 2 is about the same limit: the two are kept as one.',
    ]);
    expect(problemsOf(read.rows)).toEqual([
      `Limits 4: Row 2 gives another at most for one fund of ${CO_INVEST} from Jan 1, 2025. Correct one of the two.`,
    ]);
    const both = await ops.take(rows.slice(0, 2));
    await ops.command(both.id, { command: 'approve' });
    expect(await kept()).toContain(`${CO_INVEST}, fund, 2025-01-01, 0.3, Agreement`);
  });

  it('is of a vehicle or of a client, and a part of all: anything else waits', async () => {
    const read = await ops.read([
      limitOf({ ...OF_VEHICLE, ...OF_CLIENT }, 'company', '0.15'),
      limitOf({}, 'company', '0.15'),
      limitOf(OF_VEHICLE, 'sector', '15'),
      limitOf(OF_VEHICLE, 'sector', '0'),
      limitOf(OF_VEHICLE, 'sector', '1'),
    ]);
    expect(effectsOf(read.rows)).toEqual(['problem', 'problem', 'problem', 'problem', 'new']);
    expect(said(read.rows[0], 'error')).toEqual([
      'A limit is of a vehicle or of a client, and this names both. Leave one of them out.',
    ]);
    const share =
      'A limit is above 0% and at most 100%, and 100% says that it no longer holds. Correct it.';
    expect(said(read.rows[2], 'error')).toEqual([share]);
    expect(said(read.rows[3], 'error')).toEqual([share]);
  });
});

describe('the form of a limit', () => {
  it('changes the share, its day and where it is written, and keeps what it said before', async () => {
    const record = await own(`${CO_INVEST}, One company, Jan 1, 2025`);
    const changed = await ops.enter({
      kind: 'limit',
      recordId: record.id,
      values: { asOf: '2025-02-01', limit: '0.175', page: null, note: 'Amended' },
    });
    expect(changesOf(changed.rows[0])).toEqual([
      'Applies from: 2025-01-01 to 2025-02-01',
      'At most: 0.2 to 0.175',
      'Page: 24 to none',
      'Note: none to Amended',
    ]);
    // The one it was is no longer in force: its day was wrong, and nothing counts from it.
    expect((await kept()).filter((line) => line.includes('company'))).toEqual([
      `${CO_INVEST}, company, 2025-02-01, 0.175, Limited partnership agreement`,
    ]);
    const now = await own(`${CO_INVEST}, One company, Feb 1, 2025`);
    expect(now).toMatchObject({ source: 'Entered in the Limit form' });
    expect(await eventsOf(h, now.id)).toMatchObject([
      {
        action: 'exposure_limit.create',
        details: {
          asOf: { before: '2025-01-01', after: '2025-02-01' },
          page: { before: '24', after: null },
          supersedes: record.id,
        },
      },
    ]);
  });

  it('says that one no longer holds with all of it, from a day on', async () => {
    await ops.enter(asForm(limitOf(OF_CLIENT, 'sponsor', '1', { asOf: '2026-01-01' })));
    expect((await kept()).filter((line) => line.includes('sponsor'))).toEqual([
      `${CLIENT}, sponsor, 2025-01-01, 0.25, Side letter`,
      `${CLIENT}, sponsor, 2026-01-01, 1`,
    ]);
  });

  it('leaves another vehicle, another thing and a day that has one to those', async () => {
    const { id: recordId } = await own(`${CO_INVEST}, One fund, Jan 1, 2025`);
    const about = `This form is about the limit of ${CO_INVEST} on one fund. Add another one as a new one.`;
    expect(await refusedBy({ recordId, values: { vehicle: PROGRAM } })).toEqual([
      { path: 'values.vehicle', message: about },
    ]);
    expect(await refusedBy({ recordId, values: { measure: 'limit_measure.region' } })).toEqual([
      { path: 'values.measure', message: about },
    ]);
    await ops.enter(asForm(limitOf(OF_VEHICLE, 'fund', '0.35', { asOf: '2026-01-01' })));
    expect(await refusedBy({ recordId, values: { asOf: '2026-01-01' } })).toEqual([
      {
        path: 'values.asOf',
        message: `${CO_INVEST} has another limit on one fund from Jan 1, 2026. Change that one, or give this one its own day.`,
      },
    ]);
    expect(
      await refusedBy({
        values: { measure: 'limit_measure.fund', limit: '0.1', asOf: '2025-01-01' },
      }),
    ).toEqual([{ path: 'values', message: 'Give at least one of: vehicle or client.' }]);
  });

  it('stands on the pages of the records for the team, and for nobody else', async () => {
    const all = (await ops.records('limit')).items.length;
    for (const persona of ['deal.one', 'head.one'])
      expect((await bookAs(h, persona).records('limit')).items).toHaveLength(all);
    for (const persona of ['viewer.one', 'ir.one'])
      await h
        .http()
        .get('/api/v1/book/records/limit')
        .set('authorization', h.as(persona))
        .expect(403);
  });
});
