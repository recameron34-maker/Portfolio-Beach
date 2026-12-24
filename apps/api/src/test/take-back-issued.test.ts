import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { weeklyIssueDetail, weeklyIssueList } from '@pb/contracts';
import type { WeeklyIssueDetail } from '@pb/contracts';
import { addDays } from '@pb/calc';
import { bookAs, rowsReader, takeAndApprove } from './book-kit.js';
import type { BookAs } from './book-kit.js';
import { enterAsNew, idOf, settle } from './doubles-kit.js';
import type { Pair } from './doubles-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';
import { takeBackAs, takeItBack } from './take-back-kit.js';

/*
 * A weekly report that was issued is kept as it is, and is read by whoever reads everything it names
 * (docs/18 section 23): the positions, and also the deals and sponsors of its pipeline and the
 * commitments its notices are read through. Whatever becomes of one of those, the report can still
 * be opened (decision 0041 D39).
 */

let h: Harness;
let ops: BookAs;
const SPONSOR = 'Example Lantern Partners';
beforeAll(async () => {
  h = await startHarness({ bookReader: rowsReader });
  ops = bookAs(h, 'ops.one');
}, 240_000);
afterAll(async () => {
  await h.close();
});

const ISSUES = '/api/v1/reports/weekly/issues';
const issue = async (): Promise<WeeklyIssueDetail> =>
  weeklyIssueDetail.parse(
    (
      await h
        .http()
        .post(ISSUES)
        .set('authorization', h.as('ops.one'))
        .set('idempotency-key', randomUUID())
        .send({})
        .expect(201)
    ).body,
  );
const issuesOf = async (who = 'ops.one'): Promise<string[]> =>
  weeklyIssueList
    .parse((await h.http().get(ISSUES).set('authorization', h.as(who)).expect(200)).body)
    .items.map(({ id }) => id);
const WEEKLY = 'A weekly report was made with them since.';
/** What a weekly report issued since holds on to of a file, by the names of the records. */
const heldByReport = async (fileId: string): Promise<string[]> =>
  (await takeBackAs(h, 'ops.one').show(fileId)).stays
    .flatMap(({ words, rows }) => (words === WEEKLY ? rows.flatMap(({ titles }) => titles) : []))
    .sort();

describe('what an issued weekly report names', () => {
  const deal = (name: string, sponsor: string) =>
    ({
      kind: 'deal',
      values: {
        name,
        stage: 'deal_stage.sourced',
        receivedDate: addDays(h.dataset.asOf, -30),
        sponsor,
      },
    }) as const;

  it('keeps a deal of its pipeline with the sponsor it names', async () => {
    const file = await takeAndApprove(ops, [
      { kind: 'sponsor', values: { sponsor: SPONSOR } },
      deal('Example Lantern Bakery', SPONSOR),
      deal('Example Lantern Mill', SPONSOR),
    ]);
    expect(await heldByReport(file.id)).toEqual([]);
    const { id, report } = await issue();
    expect(report.pipeline?.opportunities.map(({ name }) => name)).toContain(
      'Example Lantern Bakery',
    );
    expect(await heldByReport(file.id)).toEqual([
      'Example Lantern Bakery',
      'Example Lantern Mill',
      SPONSOR,
    ]);
    // What the report does not name is taken back, and the report can still be opened.
    const later = await takeAndApprove(ops, [deal('Example Lantern Works', SPONSOR)]);
    expect(await heldByReport(later.id)).toEqual([]);
    await takeItBack(h, later.id);
    expect(await issuesOf()).toContain(id);
  });

  it('is found under the record that stays once two of them are joined', async () => {
    await enterAsNew(h, 'sponsor', { sponsor: `${SPONSOR} LLC` }, 'sponsor');
    const before = await issuesOf();
    expect(before).not.toEqual([]);
    const pair: Pair = [
      'sponsor',
      await idOf(h, 'sponsor', `${SPONSOR} LLC`),
      await idOf(h, 'sponsor', SPONSOR),
    ];
    expect((await settle(h, pair)).isJoined).toBe(true);
    // Also by somebody who reads no request to join two records.
    for (const who of ['ops.one', 'head.one', 'viewer.one'])
      expect(await issuesOf(who), who).toEqual(before);

    // Once the one that stays stands behind a wall, the report is read inside it alone.
    const wall = randomUUID();
    const inside = h.dataset.users.find(({ externalId }) => externalId === 'head.one')?.id;
    const { query } = h.runtime.db;
    await query("insert into core.wall (id, name) values ($1, 'Project Lantern')", [wall]);
    await query('insert into core.wall_member (wall_id, user_id) values ($1, $2)', [wall, inside]);
    await query(
      "insert into core.walled_record (wall_id, entity, entity_id) values ($1, 'sponsor', $2)",
      [wall, pair[1]],
    );
    expect(await issuesOf('head.one')).toEqual(before);
    expect(await issuesOf('viewer.one')).toEqual([]);
    await query('delete from core.walled_record where wall_id = $1', [wall]);

    // Parted again, it names a record that is in the book.
    expect((await settle(h, pair)).isJoined).toBe(false);
    expect(await issuesOf('viewer.one')).toEqual(before);
  });
});
