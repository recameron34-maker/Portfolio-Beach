import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { D, ZERO, addDays, daysBetween, pooledFigures, pooledReturns } from '@pb/calc';
import { investmentPage, opportunityPage, problemDetails, weeklyReport } from '@pb/contracts';
import type { WeeklyPipeline, WeeklyReport } from '@pb/contracts';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

describe('weekly report (M12)', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness();
  });
  afterAll(async () => {
    await h.close();
  });

  const read = async (who: string, query = ''): Promise<WeeklyReport> =>
    weeklyReport.parse(
      (
        await h
          .http()
          .get(`/api/v1/reports/weekly${query}`)
          .set('authorization', h.as(who))
          .expect(200)
      ).body,
    );
  /** The report of a reader of the pipeline, whose section is there. */
  const get = async (
    who: string,
    query = '',
  ): Promise<WeeklyReport & { pipeline: WeeklyPipeline }> => {
    const report = await read(who, query);
    if (report.pipeline === null) throw new Error(`${who} reads no pipeline`);
    return { ...report, pipeline: report.pipeline };
  };
  const walled = (): Set<string> => new Set(h.dataset.scenarios.walled_deal ?? []);
  const visibleActive = () =>
    h.dataset.investments.filter((i) => i.isActive && !walled().has(i.id));

  it('defaults the as-of date from the clock, names the reader and pools the visible active positions', async () => {
    const report = await get('viewer');
    expect(report.asOf).toBe(h.dataset.asOf);
    expect(report.periodEnd).toBe('2025-06-30');
    const reader = h.dataset.users.find((u) => u.externalId === 'viewer.one')!;
    expect(report.preparedFor).toBe(reader.displayName);
    expect(report.summary.activeInvestments).toBe(visibleActive().length);
    expect(report.summary.count).toBe(visibleActive().length);
    // The pooled NAV and invested capital equal the sum of the grid's active rows for the same reader.
    const grid = investmentPage.parse(
      (
        await h
          .http()
          .get(`/api/v1/investments?limit=200&active=true&asOf=${h.dataset.asOf}`)
          .set('authorization', h.as('viewer'))
          .expect(200)
      ).body,
    );
    const sum = (key: 'nav' | 'invested') =>
      grid.items.reduce((acc, i) => (i[key] === null ? acc : acc.plus(i[key])), ZERO);
    expect(D(report.summary.nav!).equals(sum('nav'))).toBe(true);
    expect(D(report.summary.invested!).equals(sum('invested'))).toBe(true);
    expect(report.summary.grossMoic).not.toBeNull();
    expect(report.calcVersion).toBe('0.1.0');
    expect(report.footnotes[report.footnotes.length - 1]).toBe(
      'Figures are gross, before fees and carry.',
    );
  });

  it('honours an explicit as-of date for the period end', async () => {
    const report = await get('viewer', '?asOf=2025-05-15');
    expect(report.asOf).toBe('2025-05-15');
    expect(report.periodEnd).toBe('2025-03-31');
    await h
      .http()
      .get('/api/v1/reports/weekly?asOf=yesterday')
      .set('authorization', h.as('viewer'))
      .expect(400);
  });

  it('applies walls: a wall member sees one more active position, counted on its vehicle', async () => {
    const member = await get('deal.three');
    const viewer = await get('viewer');
    expect(member.summary.activeInvestments).toBe(viewer.summary.activeInvestments + 1);
    const sma = (r: WeeklyReport) =>
      r.byVehicle.find((v) => v.vehicleType === 'vehicle_type.client_sma');
    expect(sma(member)?.count).toBe(sma(viewer)!.count + 1);
    expect(D(sma(member)!.nav!).gt(D(sma(viewer)!.nav!))).toBe(true);
  });

  it('lists one row per vehicle with active positions, sorted by NAV descending', async () => {
    const report = await get('operations');
    const expected = new Set(visibleActive().map((i) => i.vehicleId));
    expect(new Set(report.byVehicle.map((v) => v.vehicleId))).toEqual(expected);
    expect(report.byVehicle.reduce((n, v) => n + v.count, 0)).toBe(
      report.summary.activeInvestments,
    );
    for (let i = 1; i < report.byVehicle.length; i++) {
      const a = report.byVehicle[i - 1]!.nav;
      const b = report.byVehicle[i]!.nav;
      if (a !== null && b !== null) expect(D(a).gte(D(b))).toBe(true);
      if (a === null) expect(b).toBeNull();
    }
    const primary = h.dataset.vehicles.find(
      (v) => v.vehicleType === 'vehicle_type.primary_program',
    )!;
    expect(report.byVehicle.some((v) => v.vehicleId === primary.id)).toBe(false);
    for (const v of report.byVehicle) {
      expect(v.invested).not.toBeNull();
      expect(v.grossMoic).not.toBeNull();
    }
  });

  it('ranks movers by Locked fair value change against the prior quarter end', async () => {
    const report = await get('operations');
    expect(report.movers.length).toBeGreaterThan(0);
    expect(report.movers.length).toBeLessThanOrEqual(5);
    // No mark for the period end (stale) or for the prior quarter end (roll-forward break): not a mover.
    expect(report.movers.map((m) => m.investmentId)).not.toContain(
      h.dataset.scenarios.stale_valuation![0]!,
    );
    expect(report.movers.map((m) => m.investmentId)).not.toContain(
      h.dataset.scenarios.roll_forward_break![0]!,
    );
    for (const m of report.movers) {
      expect(m.priorFairValue).not.toBeNull();
      const expected = D(m.fairValue).minus(m.priorFairValue!).div(m.priorFairValue!);
      expect(D(m.changePct!).toFixed(8)).toBe(expected.toFixed(8));
    }
    for (let i = 1; i < report.movers.length; i++) {
      expect(D(report.movers[i - 1]!.changePct!).gte(D(report.movers[i]!.changePct!))).toBe(true);
    }
    const sentence = report.commentary.paragraphs[2]!;
    expect(sentence).toMatch(
      /^Largest Locked valuation changes from Mar 31, 2025 to Jun 30, 2025: /,
    );
    for (const m of report.movers) expect(sentence).toContain(`(${m.investmentNumber}) `);
  });

  it('treats marks shifted a few days before the quarter end as that quarter', async () => {
    const report = await get('operations');
    const shifted = h.dataset.scenarios.period_end_shift![0]!;
    expect(report.staleValuations.map((s) => s.investmentId)).not.toContain(shifted);
    const mover = report.movers.find((m) => m.investmentId === shifted);
    if (mover !== undefined) expect(mover.periodEnd < '2025-06-30').toBe(true);
  });

  it('flags stale valuations with the configured footnote and both dates', async () => {
    const report = await get('operations');
    const stale = h.dataset.scenarios.stale_valuation![0]!;
    const entry = report.staleValuations.find((s) => s.investmentId === stale);
    expect(entry).toBeDefined();
    expect(entry!.latestLockedPeriodEnd).toBe('2025-03-31');
    expect(entry!.footnote).toBe(
      'Carried at the latest Locked valuation of Mar 31, 2025, with the cash paid in and received since; no Locked mark for Jun 30, 2025.',
    );
    expect(
      report.footnotes.some(
        (f) =>
          f.startsWith(`${entry!.investmentNumber} ${entry!.companyName}: `) &&
          f.endsWith(entry!.footnote),
      ),
    ).toBe(true);
    expect(report.commentary.paragraphs[3]).toContain(
      `${entry!.companyName} (${entry!.investmentNumber}, carried at Mar 31, 2025)`,
    );
    const numbers = report.staleValuations.map((s) => s.investmentNumber);
    expect(numbers).toEqual([...numbers].sort());
  });

  it('lists capital notices that are open or due within the window, sorted by due date then id', async () => {
    const report = await get('operations');
    const from = addDays(h.dataset.asOf, -30);
    const to = addDays(h.dataset.asOf, 30);
    const expected = h.dataset.capitalNotices
      .filter(
        (n) =>
          (n.state !== 'Reconciled' || (n.dueDate >= from && n.dueDate <= to)) &&
          !(n.investmentId !== null && walled().has(n.investmentId)),
      )
      .map((n) => n.id)
      .sort();
    expect([...report.capitalActivity.map((c) => c.id)].sort()).toEqual(expected);
    const keys = report.capitalActivity.map((c) => `${c.dueDate}|${c.id}`);
    expect(keys).toEqual([...keys].sort());
    for (const c of report.capitalActivity) {
      expect(c.daysToDue).toBe(daysBetween(h.dataset.asOf, c.dueDate));
      expect(c.vehicleName.length).toBeGreaterThan(0);
    }
    const wire = report.capitalActivity.find((c) => c.scenarioTag === 'wire_change');
    expect(wire?.state).toBe('Extracted');
    expect(wire?.daysToDue).toBeGreaterThan(0);
    expect(wire?.investmentNumber).not.toBeNull();
    const prepayment = report.capitalActivity.find((c) => c.scenarioTag === 'credit_prepayment');
    expect(prepayment?.state).toBe('Reviewed');
    expect(prepayment?.settledAmount).toBeNull();
    expect(Object.keys(prepayment!.split).sort()).toEqual(['premium', 'principal']);
    const amortization = report.capitalActivity.find(
      (c) => c.scenarioTag === 'credit_amortization' && c.state === 'Reconciled',
    );
    expect(amortization?.settledAmount).not.toBeNull();
    // "Reconciled" is a state's own name, and the private portal calls it "Paid".
    expect(report.commentary.paragraphs[4]).toMatch(
      /^Capital activity: \d+ notices are open or due within 30 days of Jun 30, 2025, of which \d+ are still open\.$/,
    );
  });

  /* ---- The pipeline section and the schedule of investments (decision 0031, As built: S38) ---- */

  const LIVE = ['Sourced', 'Screening', 'Prescreen', 'Diligence', 'IC', 'Approved', 'Closing'];
  const deals = () => h.dataset.opportunities ?? [];
  /** The day (UTC) a history row was made, as the live pipeline dates a stage. */
  const dayOf = (at: string): string => new Date(at).toISOString().slice(0, 10);
  const historyOf = (id: string) =>
    (h.dataset.opportunityStageHistory ?? [])
      .filter((r) => r.opportunityId === id)
      .sort((a, b) => Date.parse(a.changedAt) - Date.parse(b.changedAt));
  const wallOpportunity = (): string =>
    deals().find((o) => o.scenarioTag === 'walled_opportunity')!.id;
  /** Each deal's stage at the end of a day by its own history; none for a deal received after it. */
  const stagesOn = (asOf: string, member: boolean): Map<string, { stage: string; on: string }> => {
    const out = new Map<string, { stage: string; on: string }>();
    for (const o of deals()) {
      if (o.receivedDate > asOf || (!member && o.id === wallOpportunity())) continue;
      const rows = historyOf(o.id).filter((r) => dayOf(r.changedAt) <= asOf);
      const last = rows[rows.length - 1]!;
      out.set(o.id, { stage: last.toStage, on: dayOf(last.changedAt) });
    }
    return out;
  };
  const labels = async (): Promise<Map<string, string>> =>
    new Map(
      (
        await h.runtime.db.query<{ code: string; label: string }>(
          "select code, label from core.taxonomy_term where domain in ('deal_type', 'pass_reason')",
        )
      ).map((t) => [t.code, t.label]),
    );

  it('shows each deal in the stage its history gives on the as-of date: a later move is not known, a later deal is absent', async () => {
    const asOf = '2025-06-11';
    const report = await get('viewer', `?asOf=${asOf}`);
    const expected = [...stagesOn(asOf, false)]
      .filter(([, e]) => LIVE.includes(e.stage))
      .map(([id, e]) => [id, e.stage, e.on])
      .sort();
    expect(
      report.pipeline.opportunities.map((o) => [o.opportunityId, o.stage, o.stageEnteredOn]).sort(),
    ).toEqual(expected);
    // The deal now in Closing moved there after the as-of date, so it shows in Approved.
    const closing = deals().find((o) => o.scenarioTag === 'closing_open')!;
    expect(report.pipeline.opportunities.find((o) => o.opportunityId === closing.id)?.stage).toBe(
      'Approved',
    );
    // A deal received after the as-of date is in neither list.
    const sourced = deals().find((o) => o.scenarioTag === 'sourced_deal')!;
    expect(sourced.receivedDate > asOf).toBe(true);
    const named = [...report.pipeline.opportunities, ...report.pipeline.moves];
    expect(named.map((o) => o.opportunityId)).not.toContain(sourced.id);
    expect(report.pipeline.stages.map((s) => s.stage)).toEqual(LIVE);
  });

  it('lists the deals passed in the days of reporting.pipelineActivityDays that end on the as-of date, with the reason', async () => {
    const passed = deals().filter((o) => o.scenarioTag === 'passed_deal');
    const passedOn = dayOf(historyOf(passed[0]!.id).at(-1)!.changedAt);
    const named = await labels();
    const lastDay = await get('viewer', `?asOf=${addDays(passedOn, 6)}`);
    expect(lastDay.pipeline.activityDays).toBe(7);
    expect(lastDay.pipeline.moves.map((m) => m.opportunityId).sort()).toEqual(
      passed.map((o) => o.id).sort(),
    );
    for (const move of lastDay.pipeline.moves) {
      const deal = passed.find((o) => o.id === move.opportunityId)!;
      expect(move.toStage).toBe('Passed');
      expect(move.fromStage).toBe(historyOf(deal.id).at(-1)!.fromStage);
      expect(move.movedOn).toBe(passedOn);
      expect(move.passReason).toBe(named.get(deal.passReasonCode!));
    }
    // A day later the passes have left the window, and they were never live lines.
    const after = await get('viewer', `?asOf=${addDays(passedOn, 7)}`);
    expect(after.pipeline.moves).toEqual([]);
    const lines = after.pipeline.opportunities.map((o) => o.opportunityId);
    for (const deal of passed) expect(lines).not.toContain(deal.id);
  });

  it('counts every live stage and adds its recorded targets per currency; the wall holds', async () => {
    const config = h.runtime.definitions as {
      pipeline: { stageAgingDays: Record<string, number> };
    };
    for (const [who, member] of [
      ['viewer', false],
      ['deal.three', true],
    ] as const) {
      const report = await get(who);
      const on = stagesOn(h.dataset.asOf, member);
      for (const stage of report.pipeline.stages) {
        const inStage = deals().filter((o) => on.get(o.id)?.stage === stage.stage);
        const recorded = inStage.filter((o) => o.targetCommitment !== null);
        expect(stage.count, stage.stage).toBe(inStage.length);
        expect(stage.unrecorded, stage.stage).toBe(inStage.length - recorded.length);
        const total = recorded.reduce((acc, o) => acc.plus(o.targetCommitment!), ZERO);
        expect(stage.totals, stage.stage).toEqual(
          recorded.length === 0 ? [] : [{ currency: 'USD', total: total.toString() }],
        );
      }
      const lines = report.pipeline.opportunities.map((o) => o.opportunityId);
      expect(lines.includes(wallOpportunity())).toBe(member);
      for (const line of report.pipeline.opportunities)
        expect(line.aging).toBe(line.daysInStage > config.pipeline.stageAgingDays[line.stage]!);
    }
    const unrecorded = (await get('viewer')).pipeline.stages.find((s) => s.stage === 'Sourced')!;
    expect(unrecorded.unrecorded).toBe(1);
  });

  it('leaves the pipeline out for a platform admin, whose role reads no deal, and keeps the rest of the report (SEC-5.4)', async () => {
    const asOf = '2025-06-11';
    const admin = await read('platform_admin', `?asOf=${asOf}`);
    const viewer = await get('viewer', `?asOf=${asOf}`);
    expect(admin.pipeline).toBeNull();
    expect(viewer.pipeline.opportunities.length).toBeGreaterThan(0);
    // The positions and their schedule are the admin's as before: the section alone is left out.
    expect(admin.positions).toEqual(viewer.positions);
    expect(admin.schedule).toEqual(viewer.schedule);
    expect(admin.schedule.length).toBeGreaterThan(0);
  });

  it('says in a footnote what each flagged gross IRR of the schedule shows: the word, or not calculable this quarter', async () => {
    const word = (h.runtime.definitions as { irr: { displayShortPeriodAs: string } }).irr
      .displayShortPeriodAs;
    const report = await get('ops.one');
    const flagged = report.schedule.flatMap((v) => v.lines).filter((l) => l.irrFlag !== null);
    expect(flagged.length).toBeGreaterThan(0);
    const asWord = report.footnotes.find((f) => f.startsWith(`Gross IRR is shown as ${word} for `));
    const notCalculable = report.footnotes.find((f) =>
      f.startsWith('Gross IRR is not calculable this quarter for '),
    );
    for (const line of flagged) {
      const meaningless = line.irrFlag === 'short_period' || line.irrFlag === 'multiple_irr';
      const named = `${line.investmentNumber} (`;
      expect(asWord?.includes(named) ?? false, line.investmentNumber).toBe(meaningless);
      expect(notCalculable?.includes(named) ?? false, line.investmentNumber).toBe(!meaningless);
    }
  });

  it('puts each live deal on one line as the live pipeline reads it on the same day, with its labels', async () => {
    const report = await get('viewer');
    const board = opportunityPage.parse(
      (
        await h
          .http()
          .get('/api/v1/opportunities?limit=200')
          .set('authorization', h.as('viewer'))
          .expect(200)
      ).body,
    );
    const named = await labels();
    expect(report.pipeline.opportunities.length).toBeGreaterThan(0);
    for (const line of report.pipeline.opportunities) {
      const row = board.items.find((r) => r.id === line.opportunityId)!;
      expect(line).toMatchObject({
        name: row.name,
        companyName: row.companyName,
        sponsorName: row.sponsor.name,
        dealTypeLabel: named.get(row.dealType),
        stage: row.stage,
        targetCommitment: row.targetCommitment,
        currency: row.currency,
        stageEnteredOn: row.stageEnteredOn,
        daysInStage: row.daysInStage,
      });
      expect(line.dealTypeLabel.startsWith('deal_type.')).toBe(false);
    }
    // Ordered by stage in pipeline order, then by name.
    const keys = report.pipeline.opportunities.map((o) => [LIVE.indexOf(o.stage), o.name] as const);
    expect(keys).toEqual(
      [...keys].sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0)),
    );
  });

  it('puts one line per position held under its vehicle, tied to byVehicle by the calc rule and to the grid', async () => {
    // A position held with no Locked mark yet: on its entry date, its NAV is not known.
    const locked = (id: string): string[] =>
      h.dataset.valuations
        .filter((v) => v.investmentId === id && v.state === 'Locked')
        .map((v) => v.periodEnd)
        .sort();
    const unmarked = h.dataset.investments
      .filter((i) => !walled().has(i.id) && (locked(i.id)[0] ?? '9999-12-31') > i.entryDate)
      .sort((a, b) => (a.entryDate < b.entryDate ? 1 : a.entryDate > b.entryDate ? -1 : 0))[0]!;
    for (const asOf of [h.dataset.asOf, unmarked.entryDate]) {
      const report = await get('operations', `?asOf=${asOf}`);
      const grid = investmentPage.parse(
        (
          await h
            .http()
            .get(`/api/v1/investments?limit=200&active=true&asOf=${asOf}`)
            .set('authorization', h.as('operations'))
            .expect(200)
        ).body,
      );
      expect(report.schedule.map((v) => v.vehicleId)).toEqual(
        report.byVehicle.map((v) => v.vehicleId),
      );
      report.schedule.forEach((vehicle, index) => {
        const row = report.byVehicle[index]!;
        expect(vehicle.vehicleName).toBe(row.vehicleName);
        expect(vehicle.lines.length).toBe(row.count);
        const numbers = vehicle.lines.map((l) => l.investmentNumber);
        expect(numbers).toEqual([...numbers].sort());
        const sum = (key: 'invested' | 'distributions' | 'nav') =>
          vehicle.lines.reduce((acc, l) => (l[key] === null ? acc : acc.plus(l[key])), ZERO);
        // The calc's own rule, in decimals: one position with no NAV leaves the vehicle's missing.
        const pooled = pooledFigures(
          pooledReturns({
            count: vehicle.lines.length,
            contributions: sum('invested'),
            distributions: sum('distributions'),
            nav: vehicle.lines.some((l) => l.nav === null) ? null : sum('nav'),
            flows: [],
            // Every position of the made-up book has its payments on record.
            payments: 'dated',
          }),
        );
        expect([pooled.invested, pooled.distributions, pooled.nav], row.vehicleName).toEqual([
          row.invested,
          row.distributions,
          row.nav,
        ]);
        for (const line of vehicle.lines) {
          const g = grid.items.find((i) => i.id === line.investmentId)!;
          expect(line).toEqual({
            investmentId: g.id,
            investmentNumber: g.investmentNumber,
            companyName: g.companyName,
            invested: g.invested,
            distributions: g.distributions,
            nav: g.nav,
            grossMoic: g.grossMoic,
            grossIrr: g.grossIrr,
            irrFlag: g.irrFlag,
          });
        }
      });
      expect(report.schedule.flatMap((v) => v.lines).length).toBe(grid.items.length);
    }
    const early = await get('operations', `?asOf=${unmarked.entryDate}`);
    const line = early.schedule
      .flatMap((v) => v.lines)
      .find((l) => l.investmentId === unmarked.id)!;
    // A missing figure stays missing, never a zero, and so does its vehicle's.
    expect(line.nav).toBeNull();
    expect(line.grossMoic).toBeNull();
    expect(early.byVehicle.find((v) => v.vehicleId === unmarked.vehicleId)!.nav).toBeNull();
  });

  it('refuses to read the pipeline without reporting.pipelineActivityDays or an aging for every live stage', async () => {
    const definitions = h.runtime.definitions as {
      reporting: Record<string, unknown>;
      pipeline: { stageAgingDays: Record<string, unknown> };
    };
    const problemOf = async (): Promise<string> => {
      const res = await h
        .http()
        .get('/api/v1/reports/weekly')
        .set('authorization', h.as('viewer'))
        .expect(500);
      const problem = problemDetails.parse(res.body);
      expect(problem.type).toMatch(/\/configuration$/);
      return problem.detail ?? '';
    };
    const days = definitions.reporting.pipelineActivityDays;
    try {
      delete definitions.reporting.pipelineActivityDays;
      expect(await problemOf()).toContain('reporting.pipelineActivityDays');
      definitions.reporting.pipelineActivityDays = 2.5;
      expect(await problemOf()).toContain('reporting.pipelineActivityDays');
    } finally {
      definitions.reporting.pipelineActivityDays = days;
    }
    const aging = definitions.pipeline.stageAgingDays;
    try {
      const { IC: _ic, ...withoutIc } = aging;
      definitions.pipeline.stageAgingDays = withoutIc;
      expect(await problemOf()).toContain('pipeline.stageAgingDays.IC');
    } finally {
      definitions.pipeline.stageAgingDays = aging;
    }
  });

  it('writes template commentary from the figures, with no em dashes and no model call', async () => {
    const report = await get('operations');
    expect(report.commentary.source).toBe('template');
    expect(report.commentary.aiDraft).toBe(false);
    expect(report.commentary.paragraphs.length).toBe(5);
    expect(report.commentary.paragraphs[0]).toMatch(
      /^As of Jun 30, 2025 the portfolio holds \d+ active positions with NAV of \$[\d,]+\.\dM on \$[\d,]+\.\dM invested, a gross MOIC of \d+\.\d\dx\./,
    );
    expect(report.commentary.paragraphs[1]).toMatch(/^NAV by vehicle: /);
    for (const v of report.byVehicle)
      expect(report.commentary.paragraphs[1]).toContain(`${v.vehicleName} $`);
    expect(JSON.stringify(report)).not.toContain(String.fromCharCode(0x2014));
    // Reading the report is not a sensitive read, so nothing is audited.
    const audited = await h.runtime.db.query<{ n: number }>(
      "select count(*)::int as n from audit.event where action like 'report%'",
    );
    expect(audited[0]?.n).toBe(0);
  });
});
