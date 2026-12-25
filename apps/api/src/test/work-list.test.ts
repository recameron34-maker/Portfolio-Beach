import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ZodType } from 'zod';
import { FixedClock } from '@pb/adapters';
import { addDays, latestQuarterEndOnOrBefore } from '@pb/calc';
import {
  bookFile,
  capitalNoticePage,
  changeRequestPage,
  closingDetail,
  commentPage,
  commentRow,
  dataExceptionPage,
  disclosureLibrary,
  documentPage,
  extractionRunPage,
  intakeFilePage,
  lateDocuments,
  openNextStepList,
  opportunityDetail,
  opportunityPage,
  reportPackageList,
  statisticRegister,
  takeBack,
  takeBacksWaiting,
  taskPage,
  taskRow,
  underwritingRead,
  valuationPage,
  valuationRow,
  valuationSuggestionPage,
  watchlist,
  wireInstructionPage,
  workGroup,
  workKind,
  workPage,
  workStep,
} from '@pb/contracts';
import type { OpportunityDetail, RecordKey, WorkKind, WorkPage } from '@pb/contracts';
import { accountingExport } from '@pb/synthetic';
import { VALUATION_IN_FLIGHT_STATES, WORK_GROUPS, WORK_KINDS, WORK_STEPS } from '@pb/workflows';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/**
 * My work over the made-up book (decision 0041 D32, docs/18 section 26): each role's list against
 * the page of each area, a record behind a wall for somebody outside it, one position alone, the
 * values the watchlist misses, and the day the list is read on.
 */
describe('My work', () => {
  let h: Harness;
  /** The records somebody was named on in a comment. */
  const spokenOf: RecordKey[] = [];
  beforeAll(async () => {
    h = await startHarness({ enableFlags: ['ai.extraction'] });
    await putWorkUnderWay();
  });
  afterAll(async () => {
    await h.close();
  });

  const PEOPLE = [
    'viewer.one',
    'deal.one',
    'deal.two',
    'deal.three',
    'ops.one',
    'head.one',
    'ir.one',
    'ir.two',
    'admin.one',
    'audit.one',
  ];
  const user = (externalId: string) => h.dataset.users.find((u) => u.externalId === externalId)!;
  const numbered = (n: string) => h.dataset.investments.find((i) => i.investmentNumber === n)!;
  const scenario = (name: string): string => h.dataset.scenarios[name]![0]!;
  const position = (id: string): RecordKey => ({ entity: 'core.investment', id });
  const query = <T extends object>(sql: string, params: unknown[] = []): Promise<T[]> =>
    h.runtime.db.query<T>(sql, params);
  const get = (who: string, path: string) =>
    h.http().get(`/api/v1${path}`).set('authorization', h.as(who));
  const post = (who: string, path: string, body: object) =>
    h
      .http()
      .post(`/api/v1${path}`)
      .set('authorization', h.as(who))
      .set('idempotency-key', randomUUID())
      .send(body);
  const work = async (who: string, asked = 'who=everyone'): Promise<WorkPage> =>
    workPage.parse((await get(who, `/work?${asked}`).expect(200)).body);

  /** One record of every kind the made-up book has none of, begun as people begin them. */
  async function putWorkUnderWay(): Promise<void> {
    const quarterEnd = latestQuarterEndOnOrBefore(h.dataset.asOf);
    const stale = scenario('stale_valuation');
    const walled = scenario('walled_deal');
    const clientId = user('ir.one').clientIds[0]!;
    const insider = h.dataset.users.find(
      (u) => u.roles.includes('deal_team') && h.dataset.walls[0]!.memberUserIds.includes(u.id),
    )!.externalId;

    await post('ops.one', '/documents/index', {}).expect(200);
    await post('ops.one', '/extraction/batches', {
      periodEnd: quarterEnd,
      docType: 'doc_type.quarterly_financials',
    }).expect(201);
    const { fileName, csv } = accountingExport(h.dataset, { scenario: 'defects' });
    await post('ops.one', '/intake/accounting', { fileName, csv }).expect(201);

    // A value somebody drafted, and one that waits for the deal team.
    const locked = h.dataset.valuations.find(
      (v) => v.investmentId === numbered('INV-0001').id && v.periodEnd === quarterEnd,
    )!;
    const reopen = { command: 'reopen', reason: 'The manager restated the quarter' };
    const again = valuationRow.parse(
      (await post('head.one', `/valuations/${locked.id}/commands`, reopen).expect(200)).body,
    );
    await post('ops.one', `/valuations/${again.id}/commands`, { command: 'prepare' }).expect(200);
    await post('ops.one', '/valuations', {
      investmentId: stale,
      periodEnd: quarterEnd,
      method: 'valuation_method.sponsor_mark',
      fairValue: '1250000.00',
    }).expect(201);

    // A value a statement gave, as the approval of its run writes it.
    for (const id of [stale, walled]) {
      const { sponsorId, sponsorFundId } = h.dataset.investments.find((i) => i.id === id)!;
      const [document, run] = [randomUUID(), randomUUID()];
      await query(
        `insert into doc.document (id, source_system, source_item_id, file_name, folder, title, doc_type, sponsor_id, sponsor_fund_id, investment_id, period_end, content_hash, size_bytes, page_count, received_at, review_status, classification_confidence)
         values ($1::uuid, 'local_folder', $1::text, 'statement.pdf', 'inbox', 'Capital account statement', 'doc_type.capital_account_statement', $2, $3, $4, $5, $1::text, 8192, 1, now(), 'Classified', 0.97)`,
        [document, sponsorId, sponsorFundId, id, quarterEnd],
      );
      await query(
        `insert into doc.extraction_run (id, document_id, investment_id, period_end, schema_id, prompt_id, prompt_version, model_id, state, requested_by, approved_by, approved_at)
         values ($1, $2, $3, $4, 'capital_account_statement', 'capital_account_extraction', '1', 'mock', 'Succeeded', $5, $5, now())`,
        [run, document, id, quarterEnd, user('ops.two').id],
      );
      await query(
        `insert into mon.valuation_suggestion (investment_id, period_end, basis, method, suggested_value, workings, source_document_id, extraction_run_id, source_page, source_reviewer_ids, prompt_version, model_id, calc_version)
         values ($1, $2, 'capital_account_balance', 'valuation_method.sponsor_mark', 38140000, '{"inputs": []}', $3, $4, 1, $5::uuid[], '1', 'mock', 'work-list-test')`,
        [id, quarterEnd, document, run, `{${user('ops.two').id}}`],
      );
    }

    await post('ir.one', '/report-packages', {
      clientId,
      periodEnd: quarterEnd,
      basis: 'gross',
      label: 'preliminary',
    }).expect(201);
    await post('ir.one', '/approved-statistics', {
      name: 'co_investments_completed',
      asOf: '2024-12-31',
      expiresAt: '2030-06-30',
    }).expect(201);
    await post('ir.one', '/disclosures', {
      code: 'no_mark',
      text: 'Not calculable: no locked mark at the quarter end.',
      effectiveFrom: '2026-01-01',
    }).expect(201);

    // A company that was typed in by mistake, asked to be taken back.
    const entered = bookFile.parse(
      (
        await post('ops.one', '/book/entries', {
          kind: 'company',
          values: { company: 'Sample Teasel Tools' },
        }).expect(201)
      ).body,
    );
    const back = `/book/files/${entered.id}/take-back`;
    const { digest } = takeBack.parse((await get('ops.one', back).expect(200)).body);
    await post('ops.one', `${back}/commands`, {
      command: 'ask',
      reason: 'Typed in by mistake',
      digest,
    }).expect(200);

    for (const [who, task] of [
      ['ops.one', { title: 'Ask for the budget', dueDate: h.dataset.asOf }],
      [
        'ops.one',
        { title: 'Read the terms', ownerId: user('deal.one').id, about: position(stale) },
      ],
      [insider, { title: 'Read the terms again', about: position(walled) }],
      [
        'ir.one',
        {
          title: 'What did the fund call this year?',
          about: { entity: 'core.client', id: clientId },
          question: { askedBy: 'Sample contact', askedOn: '2025-06-20' },
        },
      ],
    ] as const)
      await post(who, '/tasks', task).expect(201);
    // What a call asked for next: of a colleague, and behind the wall.
    for (const [record, writer, given] of [
      [stale, 'deal.two', 'deal.one'],
      [walled, insider, insider],
    ] as const)
      await post(writer, `/investments/${record}/interactions`, {
        type: 'call',
        occurredOn: h.dataset.asOf,
        contactIds: [],
        note: 'They will send the budget next week.',
        nextStep: {
          title: 'Read the budget',
          ownerId: user(given).id,
          dueDate: addDays(h.dataset.asOf, 7),
        },
      }).expect(201);
    for (const [record, named] of [
      [stale, 'deal.two'],
      [walled, 'head.one'],
    ] as const) {
      const about = position(record);
      const body = 'Please look at the last figures';
      commentRow.parse(
        (await post(insider, '/comments', { about, body, names: [user(named).id] }).expect(201))
          .body,
      );
      spokenOf.push(about);
    }
  }

  /** Every page of a list, or null when the caller's role does not open it. */
  async function all<T>(
    who: string,
    path: string,
    page: ZodType<{ items: T[]; nextCursor: string | null }>,
  ): Promise<T[] | null> {
    const items: T[] = [];
    for (let cursor: string | null = ''; cursor !== null;) {
      const next = cursor === '' ? '' : `&cursor=${encodeURIComponent(cursor)}`;
      const res = await get(who, `${path}${path.includes('?') ? '&' : '?'}limit=200${next}`);
      if (res.status === 403) return null;
      expect(res.status, path).toBe(200);
      const read = page.parse(res.body);
      items.push(...read.items);
      cursor = read.nextCursor;
    }
    return items;
  }
  const ids = (rows: readonly { id: string }[] | null): string[] | null =>
    rows?.map((row) => row.id) ?? null;
  /** The lists of several states as one, or null when they are closed to the caller. */
  async function together(
    paths: readonly string[],
    page: ZodType<{ items: { id: string }[]; nextCursor: string | null }>,
    who: string,
  ): Promise<string[] | null> {
    const found: string[] = [];
    for (const path of paths) {
      const list = await all(who, path, page);
      if (list === null) return null;
      found.push(...list.map((row) => row.id));
    }
    return found;
  }
  /** The deals somebody reads, asked for once: closings and diligence are both on them. */
  const read = new Map<string, OpportunityDetail[] | null>();
  async function deals(who: string): Promise<OpportunityDetail[] | null> {
    const known = read.get(who);
    if (known !== undefined) return known;
    const board = await all(who, '/opportunities', opportunityPage);
    const found: OpportunityDetail[] = [];
    for (const { id } of board ?? [])
      found.push(
        opportunityDetail.parse((await get(who, `/opportunities/${id}`).expect(200)).body),
      );
    read.set(who, board === null ? null : found);
    return board === null ? null : found;
  }

  /** What each area's own page says is open, by the records its lines name; null when it is closed to them. */
  type Area = (who: string) => Promise<string[] | null>;
  const AREAS: Record<Exclude<WorkKind, 'value_to_propose'>, Area> = {
    notice: async (who) =>
      ids(capitalNoticePage.parse((await get(who, '/capital-notices').expect(200)).body).attention),
    wire: async (who) =>
      ids(await all(who, '/wire-instructions?state=Proposed', wireInstructionPage)),
    valuation: (who) =>
      together(
        VALUATION_IN_FLIGHT_STATES.map((state) => `/valuations?state=${state}`),
        valuationPage,
        who,
      ),
    suggestion: async (who) =>
      ids(await all(who, '/valuation-suggestions?state=Open', valuationSuggestionPage)),
    base_case: async (who) => {
      const drafts: string[] = [];
      const drafted = await query<{ id: string }>(
        "select distinct investment_id as id from mon.underwriting_case where state = 'Draft'",
      );
      for (const { id } of drafted) {
        const res = await get(who, `/investments/${id}/underwriting`);
        if (res.status === 404) continue;
        const { versions } = underwritingRead.parse(res.body);
        drafts.push(...versions.filter(({ state }) => state === 'Draft').map((one) => one.id));
      }
      return drafts;
    },
    file: (who) =>
      together(
        ['/intake/files?status=validated', '/intake/files?status=flagged'],
        intakeFilePage,
        who,
      ),
    correction: async (who) => {
      const res = await get(who, '/book/take-backs');
      return res.status === 403
        ? null
        : takeBacksWaiting.parse(res.body).items.map(({ fileId }) => fileId);
    },
    extraction: async (who) =>
      ids(
        (await all(who, '/extraction/runs?state=Succeeded', extractionRunPage))?.filter(
          (run) => run.approvedAt === null,
        ) ?? null,
      ),
    document: async (who) => ids(await all(who, '/documents/review-queue', documentPage)),
    late_documents: async (who) => {
      const res = await get(who, '/expected-documents/late');
      if (res.status === 403) return null;
      return lateDocuments.parse(res.body).managers.map(({ sponsorId }) => sponsorId);
    },
    exception: (who) =>
      together(
        ['/data-exceptions?state=open', '/data-exceptions?state=acknowledged'],
        dataExceptionPage,
        who,
      ),
    change_request: async (who) =>
      ids(
        (await all(who, '/change-requests', changeRequestPage))?.filter(
          ({ state }) => state !== 'Applied' && state !== 'Rejected',
        ) ?? null,
      ),
    deal: async (who) => {
      const lines: string[] = [];
      const read = await deals(who);
      if (read === null) return null;
      for (const { id, stage, due, nextStep, gates, closing } of read) {
        if (stage === 'Closed' || stage === 'Passed') continue;
        // What our answer or its closing has settled asks for nothing more.
        const isSettled = due?.what === 'close' && (stage === 'Approved' || stage === 'Closing');
        if (nextStep !== null || (due !== null && !isSettled)) lines.push(id);
        if (due?.isParked === true) continue;
        const asks =
          stage === 'IC' ||
          stage === 'Approved' ||
          closing?.state === 'OpsConfirmed' ||
          (stage === 'Diligence' && gates.conflict.result === null);
        if (asks) lines.push(id);
      }
      return lines;
    },
    closing: async (who) => {
      const open = await deals(who);
      if (open === null) return null;
      const lines: string[] = [];
      for (const { closing, stage } of open) {
        if (closing?.state !== 'Open' || stage !== 'Closing') continue;
        const { items } = closingDetail.parse(
          (await get(who, `/closings/${closing.id}`).expect(200)).body,
        );
        const missing = items.filter((item) => item.required && item.status === 'open');
        lines.push(...(missing.length === 0 ? [closing.id] : missing.map((item) => item.id)));
      }
      return lines;
    },
    diligence: async (who) =>
      (await deals(who))
        ?.filter(({ stage }) => stage !== 'Passed')
        .flatMap(({ diligenceTasks }) => diligenceTasks.filter((task) => task.status === 'open'))
        .map((task) => task.id) ?? null,
    package: async (who) => {
      const res = await get(who, '/report-packages');
      if (res.status === 403) return null;
      return ids(
        reportPackageList.parse(res.body).items.filter(({ state }) => state !== 'Released'),
      );
    },
    disclosure: async (who) =>
      disclosureLibrary
        .parse((await get(who, '/disclosures').expect(200)).body)
        .codes.flatMap(({ versions }) => versions)
        .filter(({ state }) => state === 'Draft')
        .map(({ id }) => id),
    statistic: async (who) => {
      const res = await get(who, '/approved-statistics');
      // The register says 404 to whoever does not read it.
      if (res.status === 404) return null;
      return ids(
        statisticRegister.parse(res.body).statistics.filter(({ state }) => state === 'Proposed'),
      );
    },
    question: async (who) =>
      ids((await all(who, '/tasks', taskPage))?.filter((task) => task.question !== null) ?? null),
    task: async (who) =>
      ids((await all(who, '/tasks', taskPage))?.filter((task) => task.question === null) ?? null),
    next_step: async (who) => {
      const res = await get(who, '/next-steps');
      return res.status === 403 ? null : ids(openNextStepList.parse(res.body).items);
    },
    mention: async (who) => {
      const waiting: string[] = [];
      for (const { entity, id } of spokenOf) {
        const res = await get(who, `/comments?entity=${entity}&entityId=${id}`);
        if (res.status !== 200) continue;
        const { items } = commentPage.parse(res.body);
        waiting.push(...items.filter(({ waitsForYou }) => waitsForYou).map((said) => said.id));
      }
      return waiting;
    },
  };

  it('has the kinds, the steps and the groups of the rule', () => {
    expect(workKind.options).toEqual([...WORK_KINDS]);
    expect(workStep.options).toEqual([...WORK_STEPS]);
    expect(workGroup.options).toEqual([...WORK_GROUPS]);
  });

  it.each(PEOPLE)("is for %s what each area's own page says is open, none twice", async (who) => {
    const page = await work(who);
    const keys = page.lines.map((line) => line.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(page.more).toBe(0);
    expect(page.counts.everyone).toBe(page.lines.length);
    for (const [kind, area] of Object.entries(AREAS)) {
      const open = await area(who);
      const lines = page.lines.filter((line) => line.kind === kind);
      // A list their role does not open is named, and nothing is said of it.
      expect(page.hidden.includes(kind as WorkKind), kind).toBe(open === null);
      const listed = lines.map((line) => (kind === 'late_documents' ? line.about!.id : line.id));
      expect(listed.toSorted(), kind).toEqual((open ?? []).toSorted());
    }
  });

  it('holds every kind for somebody, so the comparison above is about something', async () => {
    const seen = new Set<string>();
    for (const who of ['ops.one', 'deal.two', 'deal.three', 'head.one', 'ir.one'])
      for (const { kind } of (await work(who)).kinds) seen.add(kind);
    // The made-up book has a value for every quarter that is due; the test below asks later on.
    expect(WORK_KINDS.filter((kind) => !seen.has(kind))).toEqual(['value_to_propose']);
  });

  it('is read by default for the reader alone, and by one kind when asked', async () => {
    const everything = await work('deal.one');
    const mine = await work('deal.one', '');
    expect(mine.lines).toEqual(everything.lines.filter((line) => line.mine !== null));
    expect(mine.counts).toEqual(everything.counts);
    expect(mine.counts.mine).toBe(mine.lines.length);
    expect(mine.lines.some((line) => line.kind === 'task' && line.mine === 'owner')).toBe(true);
    const diligence = await work('deal.one', 'who=everyone&kind=diligence');
    expect(diligence.lines).toEqual(everything.lines.filter((line) => line.kind === 'diligence'));
    // The filters still count everything, so a page can offer the others.
    expect(diligence.kinds).toEqual(everything.kinds);
    // Whoever may only look has nothing to do, whatever is open.
    expect((await work('viewer.one', '')).lines).toEqual([]);
  });

  it('proposes a value for each quarter that is due where the watchlist misses one', async () => {
    const { clock } = h.runtime.adapters;
    try {
      for (const day of ['2025-09-20', '2025-12-20']) {
        h.runtime.adapters.clock = new FixedClock(`${day}T12:00:00Z`);
        const { items, due } = watchlist.parse(
          (await get('deal.three', '/monitoring/watchlist').expect(200)).body,
        );
        const flagged = items
          .filter(({ flags }) =>
            flags.some(({ code }) => ['stale_valuation', 'no_locked_valuation'].includes(code)),
          )
          .map(({ investmentId }) => investmentId);
        const ofTheQuarter = (await work('deal.three')).lines.filter(
          ({ kind, facts }) =>
            ['value_to_propose', 'valuation', 'suggestion'].includes(kind) &&
            facts.periodEnd === due.valuation.quarterEnd,
        );
        const asked = (kinds: readonly string[]): string[] =>
          ofTheQuarter.filter(({ kind }) => kinds.includes(kind)).map(({ about }) => about!.id);
        expect(flagged.length, day).toBeGreaterThan(0);
        // A value is missing where nobody began one, where one is under way, and where a
        // statement gave one that nobody has decided on; nowhere else, but that a statement can
        // still give a value for a quarter that has a locked one.
        expect(asked(['value_to_propose', 'valuation', 'suggestion']), day).toEqual(
          expect.arrayContaining(flagged),
        );
        expect(flagged, day).toEqual(
          expect.arrayContaining(asked(['value_to_propose', 'valuation'])),
        );
        for (const line of ofTheQuarter.filter(({ kind }) => kind === 'value_to_propose'))
          expect(line).toMatchObject({
            when: 'overdue',
            due: due.valuation.since,
            step: 'propose_value',
            with: { person: null, roles: ['operations'] },
          });
      }
    } finally {
      h.runtime.adapters.clock = clock;
    }
  });

  describe('behind a wall', () => {
    it('says nothing at all of a walled position or deal to somebody outside it', async () => {
      const secrets = h.dataset.walls.flatMap(({ records }) => records.map((r) => r.entityId));
      const theirs = (await work('deal.three')).lines.filter((line) =>
        [line.about?.id, line.about?.under?.id].some((id) => secrets.includes(id ?? '')),
      );
      // Diligence, a task, a value a statement gave: they wait for those inside.
      expect([...new Set(theirs.map((line) => line.kind))].toSorted()).toEqual(
        expect.arrayContaining(['diligence', 'next_step', 'suggestion', 'task']),
      );
      const names = [...new Set(theirs.map((line) => line.about!.name))];
      const outside = PEOPLE.filter(
        (who) => !h.dataset.walls.some((wall) => wall.memberUserIds.includes(user(who).id)),
      );
      expect(outside).toContain('deal.one');
      for (const who of outside) {
        const text = JSON.stringify(await work(who));
        for (const secret of [...secrets, ...names]) expect(text, who).not.toContain(secret);
      }
    });

    it("keeps whatever is a walled manager's: positions, deals, commitments, papers and tasks", async () => {
      const wall = randomUUID();
      const { sponsorId } = numbered('INV-0001');
      const [owned] = await query<{ ids: string[] }>(
        `select array(
           select id::text from core.investment where sponsor_id = $1
           union select id::text from core.sponsor_fund where sponsor_id = $1
           union select id::text from deal.opportunity where sponsor_id = $1
           union select c.id::text from core.commitment c
             join core.sponsor_fund f on f.id = c.sponsor_fund_id where f.sponsor_id = $1
           union select $1::text) as ids`,
        [sponsorId],
      );
      const isTheirs = (line: WorkPage['lines'][number]): boolean =>
        [line.about?.id, line.about?.under?.id].some((id) => owned!.ids.includes(id ?? ''));
      const before = (await work('deal.one')).lines;
      expect(before.filter(isTheirs).length).toBeGreaterThan(0);
      await query('insert into core.wall (id, name) values ($1, $2)', [wall, 'Project Lantern']);
      await query('insert into core.wall_member (wall_id, user_id) values ($1, $2)', [
        wall,
        user('deal.three').id,
      ]);
      await query(
        "insert into core.walled_record (wall_id, entity, entity_id) values ($1, 'sponsor', $2)",
        [wall, sponsorId],
      );
      try {
        expect((await work('deal.one')).lines).toEqual(before.filter((line) => !isTheirs(line)));
        expect((await work('deal.three')).lines.filter(isTheirs).length).toBeGreaterThanOrEqual(
          before.filter(isTheirs).length,
        );
      } finally {
        await query('delete from core.walled_record where wall_id = $1', [wall]);
        await query('delete from core.wall_member where wall_id = $1', [wall]);
        await query('delete from core.wall where id = $1', [wall]);
      }
    });
  });

  describe('of one position', () => {
    it('is what the whole list says of it, with the deal it came from and the papers it waits for', async () => {
      const whole = (await work('deal.three')).lines;
      for (const number of ['INV-0001', 'INV-0002', 'INV-0006', 'INV-0007']) {
        const { id, sponsorId } = numbered(number);
        const records = [
          id,
          ...h.dataset.opportunities!.filter((o) => o.investmentId === id).map((o) => o.id),
        ];
        const alone = (await work('deal.three', `who=everyone&investmentId=${id}`)).lines;
        const keys = (lines: WorkPage['lines']) =>
          lines.filter((line) => line.kind !== 'late_documents').map((line) => line.key);
        expect(keys(alone), number).toEqual(
          keys(
            whole.filter((line) =>
              [line.about?.id, line.about?.under?.id].some((about) =>
                records.includes(about ?? ''),
              ),
            ),
          ),
        );
        // Its manager's papers, and of those only what the position itself waits for.
        for (const line of alone.filter((one) => one.kind === 'late_documents')) {
          expect(line.about?.id, number).toBe(sponsorId);
          const asked = whole.find((other) => other.key === line.key);
          expect(line.facts.count, number).toBeLessThanOrEqual(asked?.facts.count ?? 0);
        }
      }
    });

    it('is 404 for a position the caller does not see, and 400 for an id that is none', async () => {
      await get('deal.one', `/work?investmentId=${scenario('walled_deal')}`).expect(404);
      await get('deal.one', `/work?investmentId=${randomUUID()}`).expect(404);
      await get('deal.one', '/work?investmentId=one').expect(400);
      await h.http().get('/api/v1/work').expect(401);
    });
  });

  it("is overdue once the day has passed where the reader is, a day from the clock's at most", async () => {
    const budget = async (on: string): Promise<string | undefined> =>
      (await work('ops.one', `who=everyone&kind=task${on}`)).lines.find(
        (line) => line.facts.text === 'Ask for the budget',
      )?.when;
    const { asOf } = h.dataset;
    // The clock stands at noon of the day it is due.
    expect(await budget('')).toBe('this_week');
    expect(await budget(`&on=${addDays(asOf, -1)}`)).toBe('this_week');
    expect(await budget(`&on=${addDays(asOf, 1)}`)).toBe('overdue');
    // A day that no calendar on earth shows now is not believed.
    expect((await work('ops.one', `who=everyone&on=${addDays(asOf, 9)}`)).asOf).toBe(asOf);
    await get('ops.one', '/work?on=tomorrow').expect(400);
  });

  it('writes nothing: a read leaves the trail and the records as they were', async () => {
    const count = async (): Promise<number> =>
      (
        await query<{ n: number }>(
          `select ((select count(*) from audit.event) + (select count(*) from ops.task)
             + (select count(*) from doc.expected_document))::int as n`,
        )
      )[0]!.n;
    const before = await count();
    await work('ops.one');
    expect(await count()).toBe(before);
  });

  it('lets the next step of a note go once it is done, for whom it was given to', async () => {
    const steps = async (): Promise<WorkPage['lines']> =>
      (await work('deal.one', 'who=mine&kind=next_step')).lines;
    const [step] = await steps();
    expect(step).toMatchObject({
      mine: 'owner',
      step: 'finish_step',
      due: addDays(h.dataset.asOf, 7),
      facts: { text: 'Read the budget', code: 'call', on: h.dataset.asOf },
    });
    // It is no task of its own: the note keeps it.
    await post('deal.one', `/tasks/${step!.id}/commands`, { command: 'done' }).expect(404);
    await post('deal.one', `/next-steps/${step!.id}/commands`, { command: 'complete' }).expect(200);
    expect(await steps()).toEqual([]);
  });

  it('lets a task go once it is done', async () => {
    const task = taskRow.parse(
      (await post('deal.one', '/tasks', { title: 'Call the manager' }).expect(201)).body,
    );
    const waits = async (): Promise<boolean> =>
      (await work('deal.one', 'who=everyone&kind=task')).lines.some((line) => line.id === task.id);
    expect(await waits()).toBe(true);
    await post('deal.one', `/tasks/${task.id}/commands`, { command: 'done' }).expect(200);
    expect(await waits()).toBe(false);
  });
});
