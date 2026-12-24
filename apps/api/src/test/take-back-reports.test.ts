import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { latestQuarterEndOnOrBefore } from '@pb/calc';
import { reportPackageDetail } from '@pb/contracts';
import type { BookFile, ReportPackageDetail } from '@pb/contracts';
import { bookAs, rowsReader, takeAndApprove } from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { approveStatistic, startHarness } from './harness.js';
import type { Harness } from './harness.js';
import { differences, takeBackAs, takeItBack, wholeBook } from './take-back-kit.js';

/*
 * What went out rests on what it shows (decision 0041 D39, docs/18 section 28): a position in a
 * client package, in a weekly report or in a figure about the firm is not taken back without a word.
 */

let h: Harness;
let ops: BookAs;
/** The vehicle of a client whose package ir.two prepares. */
let vehicle: string;
let clientId: string;

beforeAll(async () => {
  h = await startHarness({ bookReader: rowsReader });
  ops = bookAs(h, 'ops.one');
  const { users, lpCommitments, vehicles } = h.dataset;
  clientId = users.find(({ externalId }) => externalId === 'ir.two')?.clientIds[0] ?? '';
  const its = lpCommitments.filter((one) => one.clientId === clientId);
  vehicle =
    vehicles.find(
      ({ id, vehicleType }) =>
        vehicleType === 'vehicle_type.co_invest' && its.some((one) => one.vehicleId === id),
    )?.name ?? '';
  expect(vehicle).not.toBe('');
});
afterAll(async () => {
  await h.close();
});

const holding = (number: string, name: string, entryDate = '2024-01-31'): GivenRow => ({
  kind: 'holding',
  values: {
    investmentNumber: number,
    company: name,
    vehicle,
    sponsor: 'Sample Quay Partners',
    dealType: 'deal_type.co_invest_equity',
    entryDate,
    asOf: '2025-03-31',
    cost: '3000000.00',
  },
});
const post = (who: string, path: string, body: object) =>
  h
    .http()
    .post(`/api/v1/${path}`)
    .set('authorization', h.as(who))
    .set('idempotency-key', randomUUID())
    .send(body);
/** What rests on a file, as somebody reads it. */
const restingOn = async (fileId: string, who = 'head.one'): Promise<string[]> =>
  (await takeBackAs(h, who).show(fileId)).stays.map(({ because, words }) => `${because}: ${words}`);

describe('a report made since', () => {
  const PACKAGE = 'report: A client package was made with them since.';
  const WEEKLY = 'report: A weekly report was made with them since.';
  const FIGURE =
    'A figure about the firm counts them. An approver can withdraw it, then these can be taken back.';
  const packageFor = async (periodEnd: string): Promise<ReportPackageDetail> =>
    reportPackageDetail.parse(
      (
        await post('ir.two', 'report-packages', {
          clientId,
          periodEnd,
          asOf: h.dataset.asOf,
          basis: 'gross',
          label: 'preliminary',
        }).expect(201)
      ).body,
    );
  const command = async (
    id: string,
    name: string,
    who = 'ir.two',
    reason?: string,
  ): Promise<ReportPackageDetail> =>
    reportPackageDetail.parse(
      (await post(who, `report-packages/${id}/commands`, { command: name, reason }).expect(200))
        .body,
    );

  it('keeps the positions a client package shows, also one that was made again', async () => {
    // The package cites a figure of the firm, which is older than the file and rests on nothing of it.
    await approveStatistic(h, '2024-06-30');
    const first = await takeAndApprove(ops, [holding('SB-901', 'Sample Quay Dental')]);
    expect(await restingOn(first.id)).toEqual([]);
    const { id } = await packageFor(latestQuarterEndOnOrBefore(h.dataset.asOf));
    // A position without a value fails the checks, so the package can be made again.
    const made = await command(id, 'generate');
    expect(made.state).toBe('QAFailed');
    expect(await restingOn(first.id)).toEqual([PACKAGE]);

    const second = await takeAndApprove(ops, [holding('SB-902', 'Sample Quay Foods')]);
    expect(await restingOn(second.id)).toEqual([]);
    const again = await command(id, 'regenerate');
    expect(again.content?.lines.map(({ ref }) => ref)).toEqual(
      expect.arrayContaining(['SB-901', 'SB-902']),
    );
    expect(await restingOn(second.id)).toEqual([PACKAGE]);
    // Who does not read client packages is told that something is there, and not what.
    expect(await restingOn(second.id, 'deal.one')).toEqual([
      'unseen: Something you do not have access to rests on them.',
    ]);

    // Released to the client, it shows what it showed, also once a later correction was taken back.
    await command(id, 'overrideQa', 'head.one', 'The value comes with the next report');
    await command(id, 'submit');
    await command(id, 'approve', 'head.one');
    const released = await command(id, 'release');
    expect(released.state).toBe('Released');
    const [held] = (await ops.records('holding', '?q=SB-902')).items;
    const before = await wholeBook(h);
    const later = await ops.enter({
      kind: 'holding',
      recordId: held?.id,
      values: { entryDate: '2024-02-29' },
    });
    expect(await restingOn(later.id)).toEqual([]);
    await takeItBack(h, later.id);
    expect(differences(before, await wholeBook(h))).toEqual([]);
    const now = await h
      .http()
      .get(`/api/v1/report-packages/${id}`)
      .set('authorization', h.as('ir.two'))
      .expect(200);
    expect(now.body).toEqual(released);
    expect(await restingOn(first.id)).toContain(PACKAGE);
  });

  it('keeps a client’s commitment that a package of the client was made with', async () => {
    const [sleeve] = h.dataset.vehicles.filter(
      ({ id, vehicleType }) =>
        vehicleType !== 'vehicle_type.primary_program' &&
        !h.dataset.lpCommitments.some((one) => one.clientId === clientId && one.vehicleId === id),
    );
    const client = h.dataset.clients.find(({ id }) => id === clientId)?.name ?? '';
    const file = await takeAndApprove(ops, [
      {
        kind: 'client_commitment',
        values: {
          client,
          vehicle: sleeve?.name ?? '',
          committed: '5000000.00',
          commitmentDate: '2024-01-31',
        },
      },
    ]);
    expect(await restingOn(file.id)).toEqual([]);
    const { id } = await packageFor('2025-03-31');
    await command(id, 'generate');
    expect(await restingOn(file.id)).toEqual([PACKAGE]);
  });

  it('keeps the positions a weekly report was issued with, whatever their number is by now', async () => {
    const file = await takeAndApprove(ops, [holding('SB-903', 'Sample Quay Works')]);
    const [held] = (await ops.records('holding', '?q=SB-903')).items;
    const later = await takeAndApprove(ops, [
      {
        kind: 'mark',
        values: {
          company: 'Sample Quay Works',
          vehicle,
          asOf: '2025-03-31',
          value: '3500000.00',
        },
      },
    ]);
    expect(await restingOn(later.id, 'ops.one')).toEqual([]);
    await post('ops.one', 'reports/weekly/issues', {}).expect(201);
    expect(await restingOn(file.id, 'ops.one')).toContain(WEEKLY);
    expect(await restingOn(later.id, 'ops.one')).toEqual([WEEKLY]);
    // An issue names a position by the number it had, and nobody opens it once that is another. It
    // is found all the same, and said to be there.
    await ops.enter({
      kind: 'holding',
      recordId: held?.id,
      values: { investmentNumber: 'SB-930' },
    });
    expect(await restingOn(later.id, 'ops.one')).toEqual([
      'unseen: Something you do not have access to rests on them.',
    ]);
  });

  it('keeps the positions a figure about the firm counts, until that is withdrawn', async () => {
    const file = await takeAndApprove(ops, [
      holding('SB-904', 'Sample Quay Marine', '2023-01-31'),
      holding('SB-905', 'Sample Quay Labs', '2023-05-31'),
    ]);
    const { id } = await approveStatistic(h, '2023-03-31');
    const { stays, leaves } = await takeBackAs(h, 'head.one').show(file.id);
    expect(stays.map(({ words }) => words)).toEqual([FIGURE]);
    const named = (groups: typeof leaves): string[] => groups.flatMap(({ titles }) => titles);
    expect(named(stays.flatMap(({ rows }) => rows))).toContain(`Sample Quay Marine in ${vehicle}`);
    // The other one was bought after the day of that figure.
    expect(named(leaves)).toContain(`Sample Quay Labs in ${vehicle}`);
    await post('head.one', `approved-statistics/${id}/commands`, {
      command: 'withdraw',
      reason: 'It counted a test position',
    }).expect(200);
    expect(await restingOn(file.id)).toEqual([]);
  });

  it('keeps a changed day of investment only where a figure about the firm would be another without it', async () => {
    const day = (number: string, name: string, entryDate: string): Promise<BookFile> =>
      takeAndApprove(ops, [holding(number, name, entryDate)]);
    const into = await day('SB-904', 'Sample Quay Marine', '2022-11-30');
    const within = await day('SB-905', 'Sample Quay Labs', '2023-06-30');
    await approveStatistic(h, '2022-12-31');
    // Counted by the end of that year only since the file: the other one is counted neither way.
    expect(await restingOn(into.id)).toEqual([`report: ${FIGURE}`]);
    expect(await restingOn(within.id)).toEqual([]);
  });

  it('says of no position behind a wall that a figure about the firm counts it', async () => {
    const file = await takeAndApprove(ops, [holding('SB-906', 'Sample Quay Ports', '2021-01-31')]);
    const [held] = (await ops.records('holding', '?q=SB-906')).items;
    const wall = randomUUID();
    const reader = h.dataset.users.find(({ externalId }) => externalId === 'head.one')?.id;
    const { query } = h.runtime.db;
    await query("insert into core.wall (id, name) values ($1, 'Project Jetty')", [wall]);
    await query('insert into core.wall_member (wall_id, user_id) values ($1, $2)', [wall, reader]);
    await query(
      "insert into core.walled_record (wall_id, entity, entity_id) values ($1, 'investment', $2)",
      [wall, held?.id],
    );
    await approveStatistic(h, '2021-03-31');
    expect(await restingOn(file.id)).toEqual([]);
  });
});
