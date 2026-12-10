import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addDays,
  addMonths,
  containingQuarterEnd,
  dateWords,
  latestQuarterEndOnOrBefore,
} from '@pb/calc';
import {
  disclosureLibrary,
  disclosureVersion,
  problemDetails,
  reportPackageDetail,
  weeklyIssueDetail,
} from '@pb/contracts';
import type { DisclosureVersion, ReportPackageDetail } from '@pb/contracts';
import { approveStatistic, startHarness } from './harness.js';
import type { Harness } from './harness.js';

const PACKAGES = '/api/v1/report-packages';
const LIBRARY = '/api/v1/disclosures';
const ISSUES = '/api/v1/reports/weekly/issues';
const WORKBOOK = 'client_quarterly_workbook';

/**
 * A report cites the disclosure library (decision 0031, Group E, S28): a package's notes are the
 * Approved versions in effect at its period end, each kept in the content with its code, version
 * and text; a cited code with no version in effect refuses the generation by name, and no other
 * sentence stands in; a retirement changes no file already kept. A weekly issue reads its
 * sentence the same way on its as-of date. Each test moves its own code.
 */
describe('a report cites the disclosure library on its day', () => {
  let h: Harness;
  let period: string;
  let prior: string;
  let older: string;
  let clientA: string;

  beforeAll(async () => {
    h = await startHarness();
    period = latestQuarterEndOnOrBefore(h.dataset.asOf);
    prior = containingQuarterEnd(addMonths(period, -3));
    older = containingQuarterEnd(addMonths(prior, -3));
    // The vehicle document cites a statistic of the register: one as of the oldest quarter here.
    await approveStatistic(h, older);
    const id = h.dataset.users.find((u) => u.externalId === 'ir.one')?.clientIds[0];
    if (id === undefined) throw new Error('ir.one has no client');
    clientA = id;
  });
  afterAll(async () => {
    await h.close();
  });

  const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
  const get = (who: string, path: string) => h.http().get(path).set('authorization', h.as(who));
  const post = (who: string, path: string, body: object) =>
    h
      .http()
      .post(path)
      .set('authorization', h.as(who))
      .set('idempotency-key', randomUUID())
      .send(body);
  const detailOf = (body: unknown): ReportPackageDetail => reportPackageDetail.parse(body);

  /** The versions of a code, newest first, as an approver reads them. */
  const versionsOf = async (code: string): Promise<DisclosureVersion[]> =>
    disclosureLibrary
      .parse((await get('head.one', LIBRARY).expect(200)).body)
      .codes.find((c) => c.code === code)?.versions ?? [];
  const inEffect = async (code: string, day: string): Promise<DisclosureVersion> => {
    const found = (await versionsOf(code)).find(
      (v) =>
        v.state !== 'Draft' &&
        v.effectiveFrom <= day &&
        (v.effectiveTo === null || day <= v.effectiveTo),
    );
    if (found === undefined) throw new Error(`no version of ${code} on ${day}`);
    return found;
  };
  const retire = async (id: string, effectiveTo: string) =>
    post('head.one', `${LIBRARY}/${id}/commands`, { command: 'retire', effectiveTo }).expect(200);
  /** Investor relations write a version and another approver approves it. */
  const approved = async (code: string, text: string, effectiveFrom: string) => {
    const draft = disclosureVersion.parse(
      (await post('ir.one', LIBRARY, { code, text, effectiveFrom }).expect(201)).body,
    );
    return disclosureVersion.parse(
      (
        await post('head.one', `${LIBRARY}/${draft.id}/commands`, { command: 'approve' }).expect(
          200,
        )
      ).body,
    );
  };

  const started = async (periodEnd: string, basis: 'gross' | 'net') =>
    detailOf(
      (
        await post('ir.one', PACKAGES, {
          clientId: clientA,
          periodEnd,
          asOf: h.dataset.asOf,
          basis,
          label: 'preliminary',
        }).expect(201)
      ).body,
    );
  const generate = (id: string) =>
    post('ir.one', `${PACKAGES}/${id}/commands`, { command: 'generate' });
  const generated = async (periodEnd: string, basis: 'gross' | 'net') =>
    detailOf((await generate((await started(periodEnd, basis)).id).expect(200)).body);
  const noteOf = (d: ReportPackageDetail, code: string) =>
    d.content?.notes?.find((n) => n.code === code);

  it('generation takes the Approved version in effect at the period end', async () => {
    // Version 1 of the basis sentence ends with the quarter before last; version 2 starts the day after.
    const first = await inEffect('basis_gross', older);
    await retire(first.id, older);
    const second = await approved(
      'basis_gross',
      'Every figure in this package is gross of fees and carry.',
      addDays(older, 1),
    );

    const now = await generated(prior, 'gross');
    expect(now.content?.contentVersion).toBe(5);
    expect(noteOf(now, 'basis_gross')).toEqual({
      code: 'basis_gross',
      version: second.version,
      text: 'Every figure in this package is gross of fees and carry.',
    });
    const before = await generated(older, 'gross');
    expect(noteOf(before, 'basis_gross')).toEqual({
      code: 'basis_gross',
      version: first.version,
      text: first.text,
    });
    // Every note names the version it was cited at, as the library holds it on the period end.
    for (const note of now.content?.notes ?? []) {
      const held = await inEffect(note.code, prior);
      expect({ version: note.version, text: note.text }, note.code).toEqual({
        version: held.version,
        text: held.text,
      });
    }
  });

  it('a cited code with no Approved version in effect refuses generation by name', async () => {
    // The classification line ends with the quarter before last: none is in effect at the period end.
    const first = await inEffect('classification', older);
    await retire(first.id, older);
    const draft = await started(period, 'net');
    const res = await generate(draft.id).expect(422);
    const refused = problemDetails.parse(res.body);
    expect(refused.type).toBe('https://portfolio-beach.example/problems/workflow-precondition');
    expect(refused.detail).toBe(
      `No Approved version of classification is in effect on ${dateWords(period)}, so the package cannot cite it. An approver approves one in the disclosure library first.`,
    );
    // Nothing is written: no content, no run, no other sentence in its place.
    const after = detailOf((await get('ir.one', `${PACKAGES}/${draft.id}`).expect(200)).body);
    expect(after).toMatchObject({ state: 'Draft', content: null, rowVersion: 1, findings: [] });

    // Once an approver approves a version in effect then, the package generates with it.
    const second = await approved(
      'classification',
      'Highly Confidential: client data, prepared for the client named in this package alone.',
      addDays(older, 1),
    );
    const now = detailOf((await generate(draft.id).expect(200)).body);
    expect(noteOf(now, 'classification')).toEqual({
      code: 'classification',
      version: second.version,
      text: second.text,
    });
  });

  it('retiring a version does not change a Released file', async () => {
    let d = await generated(period, 'gross');
    if (d.state === 'QAFailed')
      await post('head.one', `${PACKAGES}/${d.id}/commands`, {
        command: 'overrideQa',
        reason: 'Reviewed with operations; the breaks are understood',
      }).expect(200);
    await post('ir.one', `${PACKAGES}/${d.id}/commands`, { command: 'submit' }).expect(200);
    await post('head.one', `${PACKAGES}/${d.id}/commands`, { command: 'approve' }).expect(200);
    d = detailOf(
      (await post('ops.one', `${PACKAGES}/${d.id}/commands`, { command: 'release' }).expect(200))
        .body,
    );
    expect(d.state).toBe('Released');
    const kept = d.files.find((f) => f.code === WORKBOOK);
    expect(kept).toBeDefined();
    const download = async () =>
      sha256(
        (
          await get('ir.one', `${PACKAGES}/${d.id}/files/${WORKBOOK}`)
            .responseType('blob')
            .expect(200)
        ).body as Uint8Array,
      );
    const bytes = await download();
    expect(bytes).toBe(kept?.sha256);

    // Retire the version of a note the package cites, to end long before its period end.
    const cited = noteOf(d, 'basis_gross');
    const version = (await versionsOf('basis_gross')).find((v) => v.version === cited?.version);
    expect(version?.state).toBe('Approved');
    await retire(version?.id ?? '', addDays(version?.effectiveFrom ?? period, 1));
    expect((await versionsOf('basis_gross')).find((v) => v.id === version?.id)?.state).toBe(
      'Retired',
    );

    // The kept file, its hash and the content it was made from are as they were.
    expect(await download()).toBe(bytes);
    const after = detailOf((await get('ir.one', `${PACKAGES}/${d.id}`).expect(200)).body);
    expect(after.content).toEqual(d.content);
    expect(after.files).toEqual(d.files);
  });

  // The weekly classification line, once: version 1 ends twenty days before the as-of date and
  // version 2 starts ten days before it, so the days between have no version in effect.
  let weekly: Promise<{ first: DisclosureVersion; second: DisclosureVersion }> | undefined;
  const weeklyLine = () =>
    (weekly ??= (async () => {
      const asOf = h.dataset.asOf;
      const first = await inEffect('weekly_classification', asOf);
      await retire(first.id, addDays(asOf, -20));
      const second = await approved(
        'weekly_classification',
        'Highly Confidential: internal report, prepared for the investment team alone.',
        addDays(asOf, -10),
      );
      return { first, second };
    })());
  const issueOn = (asOf: string) => post('ops.one', ISSUES, { asOf });
  /** The notes an issue's content keeps, as the table holds them. */
  const keptNotes = async (id: string): Promise<unknown> =>
    (
      await h.runtime.db.query<{ notes: unknown }>(
        `select content->'notes' as notes from rpt.weekly_issue where id = $1`,
        [id],
      )
    )[0]?.notes;

  it('a weekly issue takes the Approved version in effect on its as-of date', async () => {
    const { first, second } = await weeklyLine();
    const asOf = h.dataset.asOf;
    const now = weeklyIssueDetail.parse((await issueOn(asOf).expect(201)).body);
    // The issue's own code, which its content keeps, with the library's words on the day.
    expect(await keptNotes(now.id)).toEqual([{ code: 'classification', text: second.text }]);
    const before = weeklyIssueDetail.parse((await issueOn(addDays(asOf, -25)).expect(201)).body);
    expect(await keptNotes(before.id)).toEqual([{ code: 'classification', text: first.text }]);
  });

  it('a weekly issue with no Approved version in effect on its as-of date is refused by name', async () => {
    await weeklyLine();
    const asOf = addDays(h.dataset.asOf, -15);
    const res = await issueOn(asOf).expect(422);
    const refused = problemDetails.parse(res.body);
    expect(refused.type).toBe('https://portfolio-beach.example/problems/workflow-precondition');
    expect(refused.detail).toBe(
      `No Approved version of weekly_classification is in effect on ${dateWords(asOf)}, so the weekly report cannot cite it. An approver approves one in the disclosure library first.`,
    );
    // Nothing is kept for the day: no issue, and no other sentence in its place.
    const kept = await h.runtime.db.query<{ n: number }>(
      'select count(*)::int as n from rpt.weekly_issue where as_of = $1',
      [asOf],
    );
    expect(kept[0]?.n).toBe(0);
  });
});

/**
 * The library judged again at a package's approval (decision 0031 D25, spec section 4.10: "by
 * dates and state at generation and again at approval"). A package generated while one version
 * was in effect is not approved once the library says another version, or none, is in effect at
 * its period end: the approval is refused by name, the package stays In review with no file kept,
 * and once sent back and generated again it cites the library as it stands. Its own harness, so
 * the library starts as the migration seeds it.
 */
describe("a package's approval cites the disclosure library again", () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness();
  });
  afterAll(async () => {
    await h.close();
  });

  const post = (who: string, path: string, body: object) =>
    h
      .http()
      .post(path)
      .set('authorization', h.as(who))
      .set('idempotency-key', randomUUID())
      .send(body);
  const detailOf = (body: unknown): ReportPackageDetail => reportPackageDetail.parse(body);
  const run = async (who: string, id: string, body: object) =>
    detailOf((await post(who, `${PACKAGES}/${id}/commands`, body).expect(200)).body);
  const inReview = async (id: string): Promise<ReportPackageDetail> => {
    const d = await run('ir.one', id, { command: 'generate' });
    if (d.state === 'QAFailed')
      await run('head.one', id, { command: 'overrideQa', reason: 'Reviewed with operations' });
    return run('ir.one', id, { command: 'submit' });
  };
  const keptFiles = async (id: string): Promise<number> =>
    (
      await h.runtime.db.query<{ n: number }>(
        'select count(*)::int as n from rpt.report_file where package_id = $1',
        [id],
      )
    )[0]?.n ?? -1;

  it('refuses the approval by name when the cited version is no longer in effect at the period end', async () => {
    const period = latestQuarterEndOnOrBefore(h.dataset.asOf);
    const older = containingQuarterEnd(addMonths(period, -6));
    const clientA = h.dataset.users.find((u) => u.externalId === 'ir.one')?.clientIds[0];
    const started = detailOf(
      (
        await post('ir.one', PACKAGES, {
          clientId: clientA,
          periodEnd: period,
          asOf: h.dataset.asOf,
          basis: 'gross',
          label: 'preliminary',
        }).expect(201)
      ).body,
    );
    const review = await inReview(started.id);
    expect(review.state).toBe('InReview');
    const cited = review.content?.notes?.find((n) => n.code === 'basis_gross');
    expect(cited?.version).toBe(1);
    const reference = disclosureLibrary
      .parse((await h.http().get(LIBRARY).set('authorization', h.as('head.one')).expect(200)).body)
      .codes.find((c) => c.code === 'basis_gross')
      ?.versions.find((v) => v.version === 1);

    // An approver retires the cited version to end before the period: none is in effect then.
    await post('head.one', `${LIBRARY}/${reference?.id ?? ''}/commands`, {
      command: 'retire',
      effectiveTo: older,
    }).expect(200);
    const approve = () =>
      post('head.one', `${PACKAGES}/${started.id}/commands`, { command: 'approve' });
    let refused = problemDetails.parse((await approve().expect(422)).body);
    expect(refused.type).toBe('https://portfolio-beach.example/problems/workflow-precondition');
    expect(refused.detail).toBe(
      `No Approved version of basis_gross is in effect on ${dateWords(period)}, so the package cannot cite it. An approver approves one in the disclosure library first.`,
    );

    // Investor relations write version 2 and another approver approves it: the package still
    // cites version 1, so its approval is refused by name all the same.
    const draft = disclosureVersion.parse(
      (
        await post('ir.one', LIBRARY, {
          code: 'basis_gross',
          text: 'Every figure in this package is gross of fees and carry.',
          effectiveFrom: addDays(older, 1),
        }).expect(201)
      ).body,
    );
    await post('head.one', `${LIBRARY}/${draft.id}/commands`, { command: 'approve' }).expect(200);
    refused = problemDetails.parse((await approve().expect(422)).body);
    expect(refused.detail).toBe(
      `The package cites version 1 of basis_gross, and version 2 is the one in effect on ${dateWords(period)}. Send the package back and generate it again to cite it.`,
    );
    const after = detailOf(
      (
        await h
          .http()
          .get(`${PACKAGES}/${started.id}`)
          .set('authorization', h.as('ir.one'))
          .expect(200)
      ).body,
    );
    expect(after).toMatchObject({ state: 'InReview', contentHash: null, files: [] });
    expect(after.rowVersion).toBe(review.rowVersion);
    expect(await keptFiles(started.id)).toBe(0);

    // Sent back and generated again, it cites version 2 and is approved with its files.
    await run('head.one', started.id, {
      command: 'sendBack',
      reason: 'The basis sentence has a new version',
    });
    await inReview(started.id);
    const approved = detailOf((await approve().expect(200)).body);
    expect(approved.state).toBe('Approved');
    expect(approved.content?.notes?.find((n) => n.code === 'basis_gross')).toEqual({
      code: 'basis_gross',
      version: 2,
      text: 'Every figure in this package is gross of fees and carry.',
    });
    expect(approved.files.length).toBeGreaterThan(0);
  });
});
