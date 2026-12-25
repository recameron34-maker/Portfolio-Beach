import { beforeEach, describe, expect, it } from 'vitest';
import {
  capitalNoticePage,
  changeRequestPage,
  hiddenWork,
  lateDocuments,
  opportunityDetail,
  opportunityPage,
  valuationPage,
  workKind,
  workPage,
} from '@pb/contracts';
import type { InvestmentPage, WorkKind, WorkLine, WorkPage } from '@pb/contracts';
import { generateDataset, generateDocuments, previewBook } from '@pb/synthetic';
import { isLiveStage } from '@pb/workflows';
import { commitmentListFixture } from '../../test/fixtures-capital.js';
import { taxonomyFixture } from '../../test/fixtures-pipeline.js';
import { parseBook } from '../book.js';
import type { PreviewFixtures } from '../fixtures.js';
import { getKey } from '../keys.js';
import { createPreviewFetch } from '../shim.js';
import {
  AS_OF,
  IDS,
  USERS,
  WALL_MEMBERS,
  buildWorld,
  commitmentRowsOf,
  contactListsOf,
  generatedWorld,
  problemOf,
  send,
  serveSamples,
  testBook,
} from '../test-fixtures.js';
import { WORK_SOURCES } from './work.js';

/**
 * My work of the demo (decision 0041 D32) against what each area's own page shows the same person
 * in the same session: the same items, none twice, nothing from behind a wall, and a step taken
 * anywhere takes its line off. What waits and for whom is the shared rule's, tested beside it
 * (packages/workflows/src/controls-work.test.ts) and over the API (apps/api/src/test/work-list.test.ts).
 */

const never: typeof fetch = () => Promise.reject(new Error('no network in the preview'));
let ids = 0;
const env = {
  newId: (): string => `62000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`,
  now: (): string => '2025-06-30T09:00:00.000Z',
};
const NOBODY = '00000000-0000-4000-8000-00000000abcd';

/** One recording of a person, as the build writes it. */
function record(fixtures: PreviewFixtures, credential: string, path: string, body: unknown): void {
  const key = `own-${String(Object.keys(fixtures.bodies).length)}`;
  fixtures.bodies[key] = JSON.stringify(body);
  fixtures.responses[getKey(credential, path)] = {
    status: 200,
    contentType: 'application/json',
    body: key,
  };
}

/** The lists the build records for everyone and the small world leaves out. */
function recordLists(fixtures: PreviewFixtures, investments: InvestmentPage['items']): void {
  const terms = taxonomyFixture();
  terms.domains.push({
    domain: 'notice_type',
    terms: [
      {
        code: 'notice_type.capital_call',
        label: 'Capital call',
        parentCode: null,
        active: true,
        sortOrder: 1,
      },
    ],
  });
  for (const { externalId } of fixtures.users) {
    record(fixtures, externalId, '/api/v1/investments?limit=200', {
      items: investments.filter(({ id }) => id !== IDS.walled || WALL_MEMBERS.includes(externalId)),
      nextCursor: null,
      asOf: AS_OF,
    });
    record(fixtures, externalId, '/api/v1/clients', { asOf: AS_OF, items: [], calcVersion: 't' });
    record(fixtures, externalId, '/api/v1/commitments', { ...commitmentListFixture(), items: [] });
    record(fixtures, externalId, '/api/v1/taxonomy', terms);
  }
}

function setup(): typeof fetch {
  const { fixtures, investments } = buildWorld();
  const { twoChains: _apart, ...held } = investments;
  recordLists(fixtures, Object.values(held));
  return createPreviewFetch(fixtures, never, { env, book: testBook() });
}

async function work(f: typeof fetch, who: string, query = ''): Promise<WorkPage> {
  const answer = await send(f, who, 'GET', `/api/v1/work?who=everyone${query}`);
  expect(answer.status, answer.text).toBe(200);
  expect(answer.headers.get('x-pb-simulated')).toBe('true');
  return workPage.parse(answer.json);
}

const idsOf = (lines: readonly WorkLine[], kind: WorkKind): string[] =>
  lines
    .filter((line) => line.kind === kind)
    .map(({ id }) => id)
    .toSorted();
const list = async (f: typeof fetch, who: string, path: string): Promise<unknown> => {
  const answer = await send(f, who, 'GET', path);
  return answer.status === 200 ? answer.json : null;
};

beforeEach(() => {
  window.__pbPreviewMisses = [];
});

describe('the simulated list of what waits', () => {
  it('asks every area the API asks: each kind has its source, once', () => {
    // The demo keeps no notes, so nothing in it can have a next step, and it takes no file into the
    // book, so nothing in it is asked to be taken back.
    const left: WorkKind[] = ['next_step', 'correction'];
    expect([...WORK_SOURCES.flatMap(({ kinds }) => kinds), ...left].toSorted()).toEqual(
      [...workKind.options].toSorted(),
    );
  });

  it("shows each person what the area's own page shows them, none twice", async () => {
    const f = setup();
    for (const { externalId: who, roles } of Object.values(USERS)) {
      const page = await work(f, who);
      expect(page.asOf).toBe(AS_OF);
      expect(new Set(page.lines.map(({ key }) => key)).size, who).toBe(page.lines.length);
      expect(page.hidden, who).toEqual(hiddenWork(roles));

      const notices = await list(f, who, '/api/v1/capital-notices?limit=200');
      expect(idsOf(page.lines, 'notice'), who).toEqual(
        capitalNoticePage
          .parse(notices)
          .attention.map(({ id }) => id)
          .toSorted(),
      );
      const values = valuationPage.parse(await list(f, who, '/api/v1/valuations?limit=200')).items;
      expect(idsOf(page.lines, 'valuation'), who).toEqual(
        values
          // A reopened version is history: the new one that replaces it is what waits.
          .filter(({ state }) => state !== 'Locked' && state !== 'Reopened')
          .map(({ id }) => id)
          .toSorted(),
      );
      const requests = await list(f, who, '/api/v1/change-requests?limit=200');
      expect(idsOf(page.lines, 'change_request'), who).toEqual(
        requests === null
          ? []
          : changeRequestPage
              .parse(requests)
              .items.filter(({ state }) => state !== 'Applied' && state !== 'Rejected')
              .map(({ id }) => id)
              .toSorted(),
      );
      const deals = await list(f, who, '/api/v1/opportunities?limit=200');
      const open: string[] = [];
      for (const { id, stage } of deals === null ? [] : opportunityPage.parse(deals).items) {
        if (stage === 'Passed') continue;
        const deal = opportunityDetail.parse(await list(f, who, `/api/v1/opportunities/${id}`));
        open.push(...deal.diligenceTasks.filter((t) => t.status === 'open').map((t) => t.id));
      }
      expect(idsOf(page.lines, 'diligence'), who).toEqual(open.toSorted());
      const live =
        deals === null
          ? []
          : opportunityPage.parse(deals).items.filter(({ stage }) => isLiveStage(stage));
      expect(
        live.map(({ id }) => id),
        who,
      ).toEqual(expect.arrayContaining(idsOf(page.lines, 'deal')));
    }
    expect(window.__pbPreviewMisses?.filter((key) => !key.includes('/underwriting'))).toEqual([]);
  });

  it('names what each line is for, and counts for whom it waits', async () => {
    const f = setup();
    const page = await work(f, 'ops.one');
    const call = page.lines.find(({ id }) => id === IDS.notice.wireChange);
    expect(call).toMatchObject({
      about: { entity: 'core.investment', id: IDS.open, name: 'Company 0001, Test Vehicle I' },
      step: 'settle_notice',
      due: '2025-07-02',
      when: 'this_week',
      mine: 'role',
      facts: { payment: 'to_confirm', amount: '2500.00' },
    });
    const wire = page.lines.find(({ kind }) => kind === 'wire');
    expect(wire).toMatchObject({ id: IDS.wire.Proposed, barred: true, mine: null });
    const mine = await send(f, 'ops.one', 'GET', '/api/v1/work');
    const own = workPage.parse(mine.json);
    expect(own.lines).toHaveLength(page.counts.mine);
    expect(own.lines.every((line) => line.mine !== null)).toBe(true);
    expect(own.counts).toEqual(page.counts);
    // Another operator may take the call-back the first one is barred from.
    const other = (await work(f, 'ops.two')).lines.find(({ kind }) => kind === 'wire');
    expect(other).toMatchObject({ barred: false, mine: 'role' });
  });

  it('keeps everything behind the wall from whoever is outside it', async () => {
    const f = setup();
    const inside = (await work(f, 'deal.three')).lines;
    const walled = [
      IDS.notice.walled,
      IDS.changeRequest.walled,
      ...inside.filter(({ about }) => about?.id === IDS.opportunity.walled).map(({ id }) => id),
    ];
    expect(walled.length).toBeGreaterThan(4);
    expect(inside.map(({ id }) => id)).toEqual(expect.arrayContaining(walled));
    for (const who of ['viewer.one', 'deal.one', 'ops.one', 'admin.one']) {
      const answer = await send(f, who, 'GET', '/api/v1/work?who=everyone');
      for (const id of [IDS.walled, IDS.opportunity.walled, ...walled])
        expect(answer.text, who).not.toContain(id);
      const one = await send(f, who, 'GET', `/api/v1/work?investmentId=${IDS.walled}`);
      expect(one.status).toBe(404);
      expect(problemOf(one)).toEqual({ code: 'not-found', detail: 'Record not found' });
    }
    expect((await work(f, 'deal.three', `&investmentId=${IDS.walled}`)).lines).not.toHaveLength(0);
  });

  it('takes a line off, or on to the next person, as soon as its step is taken elsewhere', async () => {
    const f = setup();
    const line = async (who: string, id: string) =>
      (await work(f, who)).lines.find((one) => one.id === id);
    const prepared = await line('deal.one', IDS.valuation.OpsPrepared);
    expect(prepared).toMatchObject({ step: 'approve_value', mine: 'role' });
    const approved = await send(
      f,
      'deal.one',
      'POST',
      `/api/v1/valuations/${IDS.valuation.OpsPrepared}/commands`,
      { command: 'dealTeamApprove' },
      { 'if-match': `"${String(prepared?.rowVersion)}"` },
    );
    expect(approved.status, approved.text).toBe(200);
    expect(await line('deal.one', IDS.valuation.OpsPrepared)).toMatchObject({
      step: 'lock_value',
      mine: null,
    });
    expect(await line('head.one', IDS.valuation.OpsPrepared)).toMatchObject({
      step: 'lock_value',
      mine: 'role',
    });
    const locked = await send(
      f,
      'head.one',
      'POST',
      `/api/v1/valuations/${IDS.valuation.OpsPrepared}/commands`,
      { command: 'lock' },
      { 'if-match': '"2"' },
    );
    expect(locked.status, locked.text).toBe(200);
    expect(await line('head.one', IDS.valuation.OpsPrepared)).toBeUndefined();
  });

  describe('a deal', () => {
    const PATH = '/api/v1/opportunities';
    /** What waits on one deal for one person: each step with whether it is theirs. */
    const waiting = async (f: typeof fetch, who: string, id: string) =>
      (await work(f, who)).lines
        .filter(({ about, kind }) => about?.id === id && (kind === 'deal' || kind === 'diligence'))
        .filter(({ step }) => step !== 'finish_task')
        .map(({ step, due, mine, barred, facts }) => ({
          step,
          due,
          for: barred ? 'somebody else' : mine,
          says: facts.text ?? facts.code ?? facts.amount,
        }));
    const post = async (f: typeof fetch, who: string, path: string, body: object) => {
      const answer = await send(f, who, 'POST', path, body);
      expect(answer.status, answer.text).toBeLessThan(300);
      return answer.json;
    };

    it('says what is due next to whoever leads it, until it is over', async () => {
      const f = setup();
      const { id } = opportunityDetail.parse(
        await post(f, 'deal.one', PATH, {
          name: 'Project Heron',
          companyName: 'Heron Holdings Co',
          sponsorId: IDS.sponsor,
          dealType: 'deal_type.co_invest_equity',
          receivedDate: '2025-06-20',
          answerBy: '2025-07-08',
          nextStep: 'Ask for the model',
        }),
      );
      const step = { step: 'answer_deal', due: '2025-07-08', says: 'Ask for the model' };
      expect(await waiting(f, 'deal.one', id)).toEqual([{ ...step, for: 'owner' }]);
      expect(await waiting(f, 'head.one', id)).toEqual([{ ...step, for: null }]);
      await post(f, 'deal.one', `${PATH}/${id}/commands`, {
        command: 'pass',
        passReasonCode: 'pass_reason.valuation',
      });
      expect(await waiting(f, 'deal.one', id)).toEqual([]);
    });

    it('asks the approvers for a look at a conflict, a decision and shares that somebody else sent', async () => {
      const f = setup();
      const asked = (step: string, says: string | null = null) => ({ step, due: null, says });
      expect(await waiting(f, 'deal.three', IDS.opportunity.walled)).toEqual([
        { ...asked('look_for_conflict'), for: null },
      ]);
      expect(await waiting(f, 'deal.one', IDS.opportunity.ic)).toEqual([
        { ...asked('record_decision'), for: null },
      ]);
      expect(await waiting(f, 'head.one', IDS.opportunity.ic)).toEqual([
        { ...asked('record_decision'), for: 'role' },
      ]);
      await post(f, 'head.one', `${PATH}/${IDS.opportunity.ic}/ic-decisions`, {
        decision: 'approved',
        decisionDate: AS_OF,
        conditions: [],
      });
      expect(await waiting(f, 'head.one', IDS.opportunity.ic)).toEqual([
        { ...asked('move_deal', 'approved'), for: 'role' },
      ]);
      await post(f, 'head.one', `${PATH}/${IDS.opportunity.ic}/commands`, { command: 'advance' });
      expect(await waiting(f, 'deal.one', IDS.opportunity.ic)).toEqual([
        { ...asked('move_deal', 'no_closing'), for: 'role' },
      ]);
      // Shares other than the ones the policy gives stand once somebody else says so.
      await post(f, USERS.all.externalId, `${PATH}/${IDS.opportunity.ic}/splits`, {
        amount: '100.00',
        lines: [{ vehicleId: IDS.vehicle, asked: '100.00', amount: '100.00' }],
        reason: 'As agreed with the vehicle',
      });
      const shares = asked('approve_split', '100.00');
      for (const [who, whose] of [
        [USERS.all.externalId, 'somebody else'],
        ['head.one', 'role'],
      ] as const)
        expect(await waiting(f, who, IDS.opportunity.ic)).toContainEqual({ ...shares, for: whose });
    });

    it('tells of a background check only those who read it, and never lets who asked record it', async () => {
      const f = setup();
      const { sourced: id } = IDS.opportunity;
      await post(f, 'deal.one', `${PATH}/${id}/background-checks`, { subject: 'sponsor' });
      const check = { step: 'record_check', due: null, says: 'Background check: sponsor' };
      expect(await waiting(f, 'deal.one', id)).toEqual([{ ...check, for: 'somebody else' }]);
      expect(await waiting(f, 'head.one', id)).toEqual([{ ...check, for: 'role' }]);
      expect(await waiting(f, 'ops.one', id)).toEqual([]);
    });
  });

  it('narrows to one position, one kind and the day of the reader', async () => {
    const f = setup();
    const position = await work(f, 'ops.one', `&investmentId=${IDS.states}`);
    expect(position.lines.length).toBeGreaterThan(0);
    for (const line of position.lines) expect(line.about?.id).toBe(IDS.states);
    expect(idsOf(position.lines, 'wire')).toEqual([]);
    const kind = await work(f, 'ops.one', '&kind=wire');
    expect(kind.lines.map((line) => line.kind)).toEqual(['wire']);
    expect((await work(f, 'ops.one', '&on=2025-07-01')).asOf).toBe('2025-07-01');
    // A day the clock of the demo cannot have is not believed.
    expect((await work(f, 'ops.one', '&on=2026-12-22')).asOf).toBe(AS_OF);
    expect((await send(f, 'ops.one', 'GET', '/api/v1/work?who=someone')).status).toBe(400);
    expect((await send(f, 'ops.one', 'GET', `/api/v1/work?investmentId=${NOBODY}`)).status).toBe(
      404,
    );
  });
});

describe('papers and files on the simulated list', () => {
  const dataset = generateDataset({ profile: 'small', seed: 42 });
  const set = generateDocuments(dataset);
  const book = parseBook(JSON.parse(JSON.stringify(previewBook(dataset, { documents: set }))));
  const walledId = dataset.scenarios.walled_deal?.[0] ?? '';
  const assets = serveSamples(new Map(set.documents.map((d) => [d.fileName, d.bytes])));

  function world(): typeof fetch {
    const fixtures = generatedWorld(book, walledId, [], {
      commitments: commitmentRowsOf(dataset),
      contacts: contactListsOf(dataset),
    });
    for (const { externalId } of fixtures.users) {
      const opened = Object.entries(fixtures.responses)
        .filter(
          ([key, { status }]) =>
            status === 200 &&
            book.investments.some(
              ({ id }) => key === getKey(externalId, `/api/v1/investments/${id}`),
            ),
        )
        .map(([, { body }]) => JSON.parse(fixtures.bodies[body] ?? '') as unknown);
      record(fixtures, externalId, '/api/v1/investments?limit=200', {
        items: opened,
        nextCursor: null,
        asOf: book.asOf,
      });
      record(fixtures, externalId, '/api/v1/sponsors?limit=200', {
        items: dataset.sponsors.map(({ id, name }) => ({
          id,
          name,
          tier: 'sponsor_tier.active',
          hqGeography: null,
          fundCount: 1,
          activeInvestments: 1,
        })),
        nextCursor: null,
      });
    }
    return createPreviewFetch(fixtures, assets, { env, book });
  }

  it('has one line for each manager with something late, as the tracker counts it, for who may ask them', async () => {
    const f = world();
    const { managers } = lateDocuments.parse(
      (await send(f, 'ops.one', 'GET', '/api/v1/expected-documents/late')).json,
    );
    expect(managers.length).toBeGreaterThan(0);
    const lines = (await work(f, 'ops.one')).lines.filter(({ kind }) => kind === 'late_documents');
    expect(
      lines.map(({ about, facts }) => [about?.id, about?.name, facts.count]).toSorted(),
    ).toEqual(
      managers
        .map(({ sponsorId, sponsorName, items }) => [sponsorId, sponsorName, items.length])
        .toSorted(),
    );
    expect((await work(f, 'viewer.one')).hidden).toContain('late_documents');
    const behind = dataset.scenarios.figures_behind?.[0] ?? '';
    const ofPosition = (await work(f, 'ops.one', `&investmentId=${behind}`)).lines.filter(
      ({ kind }) => kind === 'late_documents',
    );
    expect(ofPosition.map(({ facts }) => facts.count)).toEqual([1]);
  });

  it('asks for the papers nobody has filed yet, and stops when one is filed', async () => {
    const f = world();
    expect((await send(f, 'ops.one', 'POST', '/api/v1/documents/index')).status).toBe(200);
    const queued = async (): Promise<WorkLine[]> =>
      (await work(f, 'ops.one')).lines.filter(({ kind }) => kind === 'document');
    const first = await queued();
    const queue = (await list(f, 'ops.one', '/api/v1/documents/review-queue?limit=200')) as {
      items: { id: string; rowVersion: number }[];
    };
    expect(first.map(({ id }) => id).toSorted()).toEqual(
      queue.items.map(({ id }) => id).toSorted(),
    );
    expect(first.length).toBeGreaterThan(0);
    const paper = queue.items[0]!;
    const filed = await send(
      f,
      'ops.one',
      'POST',
      `/api/v1/documents/${paper.id}/commands`,
      { command: 'classify', docType: 'doc_type.other' },
      { 'if-match': `"${String(paper.rowVersion)}"` },
    );
    expect(filed.status, filed.text).toBe(200);
    expect((await queued()).map(({ id }) => id)).not.toContain(paper.id);
  });
});
