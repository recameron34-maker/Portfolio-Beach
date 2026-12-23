import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, addMonths } from '@pb/calc';
import {
  calendarPage,
  capitalNoticePage,
  expectedDocumentPage,
  opportunityPage,
  reportPackageList,
  taskRow,
} from '@pb/contracts';
import type { CalendarDay, CalendarEntry, CalendarPage } from '@pb/contracts';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/**
 * The calendar of what is due over the made-up book (decision 0041 D32, docs/18 section 26): each
 * kind of day against the page it is read from, the months joined without a gap, a record behind a
 * wall for somebody outside it, the days of columns that come with another migration, what a file
 * may call a record, and the day the calendar is read on.
 */
describe('the calendar', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness();
  });
  afterAll(async () => {
    await h.close();
  });

  const PEOPLE = ['viewer.one', 'deal.one', 'deal.three', 'ops.one', 'head.one', 'ir.one'];
  const user = (externalId: string) => h.dataset.users.find((u) => u.externalId === externalId)!;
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
  const calendar = async (who: string, asked = ''): Promise<CalendarPage> =>
    calendarPage.parse((await get(who, `/calendar?${asked}`).expect(200)).body);
  /** The years around the book, one at a time: every day the made-up record names. */
  const [FIRST, LAST] = [2014, 2033];
  const everything = async (who: string): Promise<CalendarEntry[]> => {
    const entries: CalendarEntry[] = [];
    for (let year = FIRST; year < LAST; year += 1)
      entries.push(...(await calendar(who, `month=${String(year)}-01&months=12`)).entries);
    return entries;
  };
  const of = (entries: readonly CalendarEntry[], ...what: CalendarDay[]): CalendarEntry[] =>
    entries.filter((entry) => what.includes(entry.what));
  const idsOf = (entries: readonly CalendarEntry[]): (string | null)[] =>
    entries.map(({ id }) => id).toSorted();

  describe('says what the page of each record says', () => {
    let all: CalendarEntry[];
    beforeAll(async () => {
      all = await everything('deal.three');
    }, 120_000);

    it('has every notice on its due date, settled or not', async () => {
      const notices = [];
      let cursor = '';
      do {
        const page = capitalNoticePage.parse(
          (await get('deal.three', `/capital-notices?limit=200${cursor}`).expect(200)).body,
        );
        notices.push(...page.items);
        cursor = page.nextCursor === null ? '' : `&cursor=${page.nextCursor}`;
      } while (cursor !== '');
      const found = of(all, 'notice_due');
      expect(idsOf(found)).toEqual(notices.map(({ id }) => id).toSorted());
      const byId = new Map(notices.map((notice) => [notice.id, notice]));
      for (const { id, on, facts, done } of found) {
        const notice = byId.get(id!)!;
        expect([on, facts.amount, facts.currency, facts.code]).toEqual([
          notice.dueDate,
          notice.amount,
          notice.currency,
          notice.noticeType,
        ]);
        expect(done).toBe(['Funded', 'Reconciled'].includes(notice.state));
      }
    });

    it('has the close of every deal that was not passed', async () => {
      const deals = opportunityPage.parse(
        (await get('deal.three', '/opportunities?limit=200').expect(200)).body,
      ).items;
      const passed = deals.filter(({ stage }) => stage === 'Passed').map(({ id }) => id);
      const closings = h.dataset.closings!.filter(
        ({ opportunityId }) => !passed.includes(opportunityId ?? ''),
      );
      const found = of(all, 'close');
      expect(idsOf(found)).toEqual(closings.map(({ id }) => id).toSorted());
      expect(found.map(({ id, on }) => [id, on]).toSorted()).toEqual(
        closings.map(({ id, closeDate }) => [id, closeDate]).toSorted(),
      );
    });

    it('has every dated task of a live deal, and every commitment whose day somebody gave', () => {
      const passed = h.dataset
        .opportunities!.filter(({ stage }) => stage === 'Passed')
        .map(({ id }) => id);
      expect(idsOf(of(all, 'diligence_due'))).toEqual(
        h.dataset
          .diligenceTasks!.filter(
            ({ dueDate, opportunityId }) => dueDate !== null && !passed.includes(opportunityId),
          )
          .map(({ id }) => id)
          .toSorted(),
      );
      // One a client directs is on the pages of the client and in no calendar.
      expect(idsOf(of(all, 'committed'))).toEqual(
        h.dataset.commitments
          .filter(({ clientId }) => clientId === null)
          .map(({ id }) => id)
          .toSorted(),
      );
      expect(JSON.stringify(all)).not.toContain('"entity":"core.client"');
    });

    it('has the planned exit of the base case in force of each position held', async () => {
      const [rows] = [
        await query<{ id: string; day: string }>(
          `select i.id, c.planned_exit_date::text as day from mon.underwriting_case c
             join core.investment i on i.id = c.investment_id
            where c.state = 'Confirmed' and (i.exit_date is null or i.exit_date > $1)`,
          [h.dataset.asOf],
        ),
      ];
      expect(rows.length).toBeGreaterThan(0);
      expect(
        of(all, 'planned_exit')
          .map(({ id, on }) => [id, on])
          .toSorted(),
      ).toEqual(
        rows
          .filter(({ day }) => day >= `${String(FIRST)}-01-01` && day < `${String(LAST)}-01-01`)
          .map(({ id, day }) => [id, day])
          .toSorted(),
      );
    });

    it('has the day every loan we hold matures, for whoever reads the position', async () => {
      const held = new Set(
        h.dataset.investments
          .filter(({ exitDate }) => exitDate === null || exitDate > h.dataset.asOf)
          .map(({ id }) => id),
      );
      const loans = h.dataset.creditTerms.filter(({ investmentId }) => held.has(investmentId));
      expect(loans.length).toBeGreaterThan(0);
      const days = (entries: readonly CalendarEntry[]): string[] =>
        of(entries, 'loan_matures')
          .map(({ id, on, about }) => `${String(id)} ${on} ${String(about?.id)}`)
          .toSorted();
      expect(days(all)).toEqual(
        loans
          .map((loan) => `${loan.investmentId} ${loan.maturityDate} ${loan.investmentId}`)
          .toSorted(),
      );
    });

    it('counts the papers of a quarter as Expected documents lists them', async () => {
      // The list asks for a quarter from the day after it ends; the calendar says what is ahead.
      const asked = 'periodEnd=2025-06-30&asOf=2025-07-01&limit=200';
      const { items } = expectedDocumentPage.parse(
        (await get('deal.three', `/expected-documents?${asked}`).expect(200)).body,
      );
      const days = new Map<string, { open: number; all: number }>();
      for (const { dueDate, docType, status } of items) {
        const key = `${dueDate} ${docType}`;
        const count = days.get(key) ?? { open: 0, all: 0 };
        days.set(key, {
          open: count.open + (status === 'received' ? 0 : 1),
          all: count.all + 1,
        });
      }
      expect(days.size).toBeGreaterThan(1);
      expect(
        Object.fromEntries(
          of(all, 'papers_due')
            .filter(({ facts }) => facts.periodEnd === '2025-06-30')
            .map(({ on, facts }) => [
              `${on} ${facts.code ?? ''}`,
              { open: facts.open, all: facts.all },
            ]),
        ),
      ).toEqual(Object.fromEntries(days));
    });

    it('counts the values a quarter still waits for, and says when they are due', () => {
      const { asOf, investments, valuations } = h.dataset;
      const held = investments.filter(({ exitDate }) => exitDate === null || exitDate > asOf);
      const lockedFrom = (quarterEnd: string) =>
        held.filter(({ id }) =>
          valuations.some(
            (v) =>
              v.investmentId === id &&
              v.state === 'Locked' &&
              v.periodEnd <= asOf &&
              v.periodEnd >= addDays(quarterEnd, -7),
          ),
        ).length;
      const due = of(all, 'values_due').filter(({ facts }) =>
        ['2025-03-31', '2025-06-30'].includes(facts.periodEnd ?? ''),
      );
      expect(due.map(({ on, facts }) => [on, facts.periodEnd, facts.open])).toEqual([
        ['2025-06-14', '2025-03-31', held.length - lockedFrom('2025-03-31')],
        ['2025-09-13', '2025-06-30', held.length - lockedFrom('2025-06-30')],
      ]);
      for (const { facts } of due) expect(facts.all).toBe(held.length);
      // A quarter to come waits for a value of all that is held today.
      expect(
        of(all, 'values_due').find(({ facts }) => facts.periodEnd === '2025-12-31'),
      ).toMatchObject({ on: '2026-03-16', done: false, facts: { open: held.length } });
      // Nothing is asked for from before the book was begun: the quarter last ended by then is the first.
      expect(of(all, 'values_due')[0]?.facts.periodEnd).toBe('2025-03-31');
    });

    it('counts the clients who are owed a report, by the packages that were released', async () => {
      const packages = reportPackageList.parse(
        (await get('deal.three', '/report-packages?limit=200').expect(200)).body,
      ).items;
      const released = new Set(
        packages
          .filter(({ state, periodEnd }) => state === 'Released' && periodEnd === '2025-03-31')
          .map(({ client }) => client.id),
      );
      const [entry] = of(all, 'client_reports_due');
      expect(entry).toMatchObject({
        on: '2025-06-29',
        facts: { periodEnd: '2025-03-31', all: 3, open: 3 - released.size },
      });
      // The last quarter of a year has longer.
      expect(
        of(all, 'client_reports_due').find(({ facts }) => facts.periodEnd === '2025-12-31')?.on,
      ).toBe('2026-04-30');
    });
  });

  it('joins its months without a gap and without a day twice', async () => {
    const year = await calendar('ops.one', 'month=2025-01&months=12');
    expect([year.from, year.to]).toEqual(['2025-01-01', '2025-12-31']);
    const months: CalendarEntry[] = [];
    for (let i = 0; i < 12; i += 1) {
      const month = addMonths('2025-01-01', i).slice(0, 7);
      const page = await calendar('ops.one', `month=${month}`);
      for (const { on } of page.entries) expect(on.startsWith(month)).toBe(true);
      months.push(...page.entries);
    }
    expect(months).toEqual(year.entries);
    expect(new Set(months.map(({ key }) => key)).size).toBe(months.length);
    expect(year.more).toBe(0);
  }, 120_000);

  describe('for each reader', () => {
    it('leaves out what their role does not open, and says which days that is', async () => {
      const admin = await calendar('admin.one', 'month=2025-01&months=12');
      expect(admin.hidden).toEqual([
        'answer_by',
        'expected_close',
        'close',
        'client_reports_due',
        'diligence_due',
        'step_due',
      ]);
      expect(admin.entries.filter(({ what }) => admin.hidden.includes(what))).toEqual([]);
      const viewer = await calendar('viewer.one', 'month=2025-01&months=12');
      expect(viewer.hidden).toEqual(['client_reports_due', 'step_due']);
      expect(of(viewer.entries, 'client_reports_due')).toEqual([]);
      expect(of(viewer.entries, 'close').length).toBeGreaterThan(0);
    });

    it('counts the clients they are shown', async () => {
      for (const who of ['ir.one', 'ir.two']) {
        const { entries } = await calendar(who, 'month=2025-09');
        expect(of(entries, 'client_reports_due')[0]?.facts.all, who).toBe(
          user(who).clientIds.length,
        );
      }
    });

    it('has nothing at all of a walled position or deal for somebody outside it', async () => {
      const secrets = h.dataset.walls.flatMap(({ records }) => records.map((r) => r.entityId));
      const theirs = (await everything('deal.three')).filter((entry) =>
        [entry.about?.id, entry.about?.under?.id].some((id) => secrets.includes(id ?? '')),
      );
      expect(new Set(theirs.map(({ what }) => what)).size).toBeGreaterThan(1);
      const names = new Set(theirs.flatMap(({ about, outside }) => [about!.name, outside!]));
      const outside = PEOPLE.filter(
        (who) => !h.dataset.walls.some((wall) => wall.memberUserIds.includes(user(who).id)),
      );
      expect(outside).toContain('deal.one');
      for (const who of outside) {
        const text = JSON.stringify(await everything(who));
        for (const secret of [...secrets, ...names]) expect(text, who).not.toContain(secret);
      }
    }, 240_000);

    it("has none of a walled manager's days, though a fund and a vehicle say when they end", async () => {
      const { sponsorId } = h.dataset.investments.find((i) => i.investmentNumber === 'INV-0001')!;
      const wall = randomUUID();
      const owned = await query<{ id: string }>(
        `select id::text from core.investment where sponsor_id = $1
         union select id::text from core.sponsor_fund where sponsor_id = $1
         union select id::text from deal.opportunity where sponsor_id = $1
         union select c.id::text from core.commitment c
           join core.sponsor_fund f on f.id = c.sponsor_fund_id where f.sponsor_id = $1`,
        [sponsorId],
      );
      const ids = owned.map(({ id }) => id);
      const isTheirs = ({ about }: CalendarEntry): boolean =>
        [about?.id, about?.under?.id].some((id) => ids.includes(id ?? '') || id === sponsorId);
      const counted = ({ kind }: CalendarEntry): boolean =>
        kind === 'documents' || kind === 'quarter';
      const before = (await everything('deal.one')).filter((entry) => !counted(entry));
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
        expect((await everything('deal.one')).filter((entry) => !counted(entry))).toEqual(
          before.filter((entry) => !isTheirs(entry)),
        );
      } finally {
        await query('delete from core.walled_record where wall_id = $1', [wall]);
        await query('delete from core.wall_member where wall_id = $1', [wall]);
        await query('delete from core.wall where id = $1', [wall]);
      }
    }, 240_000);
  });

  it('says for whom a task is, a task of a deal and the next step of a note, and when that is dropped', async () => {
    const position = h.dataset.investments.find((i) => i.investmentNumber === 'INV-0002')!;
    const day = '2031-09-09';
    const given = user('deal.two').id;
    await post('ops.one', '/tasks', { title: 'Ask for it', ownerId: given, dueDate: day }).expect(
      201,
    );
    await post('ops.one', '/tasks', { title: 'For somebody', ownerId: null, dueDate: day }).expect(
      201,
    );
    await post('deal.two', `/investments/${position.id}/interactions`, {
      type: 'meeting',
      occurredOn: h.dataset.asOf,
      contactIds: [],
      note: 'They will send the plan.',
      nextStep: { title: 'Read the plan', ownerId: given, dueDate: day },
    }).expect(201);
    const due = async (who: string) => (await calendar(who, 'month=2031-09')).entries;
    const found = await due('deal.one');
    expect(
      found.map(({ what, facts, people, wholeTeam }) => [what, facts.text, people, wholeTeam]),
    ).toEqual(
      expect.arrayContaining([
        ['task_due', 'Ask for it', [given], false],
        ['task_due', 'For somebody', [], false],
        ['step_due', 'Read the plan', [given], false],
      ]),
    );
    const step = found.find(({ what }) => what === 'step_due')!;
    expect(step.about?.id).toBe(position.id);
    expect(of(await due('viewer.one'), 'step_due')).toEqual([]);
    await post('deal.two', `/next-steps/${step.id!}/commands`, { command: 'cancel' }).expect(200);
    expect(of(await due('deal.one'), 'step_due')).toEqual([]);
  });

  describe('the dates other parts keep', () => {
    it('are there once their columns are: a deal to answer, a close expected, a term that ends', async () => {
      // The columns of migration 0071, which this one does not wait for.
      for (const column of ['answer_by', 'expected_close'])
        await query(`alter table deal.opportunity add column if not exists ${column} date`);
      const live = h.dataset.opportunities!.find(
        ({ stage, id }) =>
          stage === 'Diligence' &&
          !h.dataset.closings!.some(({ opportunityId }) => opportunityId === id),
      )!;
      const vehicle = h.dataset.vehicles[0]!;
      const fund = h.dataset.sponsorFunds[0]!;
      await query('update deal.opportunity set answer_by = $2, expected_close = $3 where id = $1', [
        live.id,
        '2031-05-06',
        '2031-06-30',
      ]);
      await query('update core.vehicle set term_end = $2 where id = $1', [
        vehicle.id,
        '2031-05-31',
      ]);
      await query(
        'update core.sponsor_fund set investment_period_end = $2, term_end = $3 where id = $1',
        [fund.id, '2031-05-15', '2041-05-15'],
      );
      const { entries } = await calendar('deal.three', 'month=2031-05&months=2');
      expect(
        entries
          .filter(({ kind }) => kind === 'deal' || kind === 'term')
          .map(({ on, what, about, outside }) => [on, what, about?.name, outside]),
      ).toEqual([
        ['2031-05-06', 'answer_by', live.name, live.companyName],
        ['2031-05-15', 'investment_period_end', fund.name, fund.name],
        // A vehicle of ours can carry the name of a client, so a file does not name it.
        ['2031-05-31', 'term_end', vehicle.name, null],
        ['2031-06-30', 'expected_close', live.name, live.companyName],
      ]);
    });
  });

  describe('what a file may call a record', () => {
    it('is the company, the fund or the manager, and never a client', async () => {
      const client = h.dataset.clients.find(({ id }) => user('ir.one').clientIds.includes(id))!;
      const position = h.dataset.investments.find((i) => i.investmentNumber === 'INV-0002')!;
      const company = h.dataset.portfolioCompanies.find(
        ({ id }) => id === position.portfolioCompanyId,
      )!;
      const task = async (title: string, about: object | null, question?: object) =>
        taskRow.parse(
          (
            await post('ir.one', '/tasks', {
              title,
              about,
              dueDate: '2031-08-05',
              ...(question === undefined ? {} : { question }),
            }).expect(201)
          ).body,
        );
      const asked = await task(
        `Send ${client.name} the fee table`,
        { entity: 'core.client', id: client.id },
        { askedBy: 'Their controller', askedOn: '2025-06-27' },
      );
      const held = await task('Ask for the budget', { entity: 'core.investment', id: position.id });
      const loose = await task(`Lunch with ${client.name}`, null);
      const entries = new Map(
        (await calendar('ir.one', 'month=2031-08')).entries.map((entry) => [entry.id, entry]),
      );
      expect(entries.get(asked.id)).toMatchObject({
        what: 'question_due',
        about: { name: client.name },
        outside: null,
      });
      expect(entries.get(held.id)).toMatchObject({ what: 'task_due', outside: company.name });
      expect(entries.get(loose.id)).toMatchObject({ about: null, outside: null });

      // A company that goes by the name of a client is not named either.
      await query('update core.portfolio_company set name = $2 where id = $1', [
        company.id,
        `${client.name.toUpperCase()} (Holdings)`,
      ]);
      try {
        const again = (await calendar('ir.one', 'month=2031-08')).entries;
        expect(again.find(({ id }) => id === held.id)?.outside).toBeNull();
      } finally {
        await query('update core.portfolio_company set name = $2 where id = $1', [
          company.id,
          company.name,
        ]);
      }
    });
  });

  it("opens on the month of the reader's day, and judges a day by it", async () => {
    const { asOf } = h.dataset;
    const today = await calendar('ops.one');
    expect([today.asOf, today.from, today.to]).toEqual([asOf, '2025-06-01', '2025-06-30']);
    // The quarter ends today, so it has not ended yet.
    const ends = (page: CalendarPage) =>
      of(page.entries, 'quarter_end').find(({ on }) => on === asOf)?.done;
    expect(ends(today)).toBe(false);
    // Just after midnight where the reader is, a day before the clock's.
    const next = await calendar('ops.one', `on=${addDays(asOf, 1)}`);
    expect([next.asOf, next.from]).toEqual(['2025-07-01', '2025-07-01']);
    expect(ends(await calendar('ops.one', `month=2025-06&on=${addDays(asOf, 1)}`))).toBe(true);
    // A day that no calendar on earth shows now is not believed.
    expect((await calendar('ops.one', `on=${addDays(asOf, 9)}`)).asOf).toBe(asOf);
  });

  it('writes nothing, takes whole months only and is for people who are signed in', async () => {
    const count = async (): Promise<number> =>
      (await query<{ n: number }>('select count(*)::int as n from audit.event'))[0]!.n;
    const before = await count();
    await calendar('ops.one', 'months=12');
    expect(await count()).toBe(before);
    for (const bad of ['month=2025-13', 'months=13', 'months=0', 'on=tomorrow', 'kind=holiday'])
      await get('ops.one', `/calendar?${bad}`).expect(400);
    await h.http().get('/api/v1/calendar').expect(401);
  });
});
