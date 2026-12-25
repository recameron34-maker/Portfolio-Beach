import { ROUTES, staleRowVersionDetail, underwritingBatchBody } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import type { EngineRequest, EngineResponse } from './engine.js';
import { decidesOn, noteIds, putOnTop, withNewIds } from './replay.js';
import type { Change, Ids, Records } from './replay.js';

const ID = (letter: string): string => `${letter.repeat(8)}-0000-4000-8000-000000000000`;
const [A, B, C, D, E, F] = ['a', 'b', 'c', 'd', 'e', 'f'].map(ID) as [
  string,
  string,
  string,
  string,
  string,
  string,
];
const noted = (before: unknown, after: unknown, known: Ids = new Map()): Record<string, string> => {
  noteIds(before, after, known);
  return Object.fromEntries(known);
};

describe('the ids of what was made twice', () => {
  it('knows the record itself, whatever else is different about it', () => {
    expect(
      noted(
        { id: A, state: 'Draft', createdAt: '2026-12-21T10:00:00.000Z' },
        { id: B, state: 'Draft', createdAt: '2026-12-21T10:07:00.000Z' },
      ),
    ).toEqual({ [A]: B });
  });

  it('finds what a request added to a record by its words, wherever it stands in the list', () => {
    const old = { id: A, title: 'Read the partnership agreement', state: 'open' };
    const mine = { title: 'Call the sponsor', state: 'open' };
    const theirs = { id: B, title: 'Build the model', state: 'open' };
    const deal = (diligenceTasks: unknown[]) => ({ id: F, stage: 'Diligence', diligenceTasks });
    expect(
      noted(
        deal([old, { ...mine, id: C, createdAt: '2026-12-21T10:00:00Z' }]),
        deal([{ ...mine, id: D, createdAt: '2026-12-21T10:07:00Z' }, theirs, old]),
      ),
    ).toEqual({ [C]: D });
    // The same number of tasks, and mine is not among them: nothing took its place.
    expect(noted(deal([{ ...mine, id: C }, old]), deal([old, theirs]))).toEqual({});
  });

  it('tells apart two that read the same when one of them is known already', () => {
    const task = (id: string) => ({ id, title: 'Call the sponsor' });
    const before = { id: F, diligenceTasks: [task(A), task(C)] };
    const after = { id: F, diligenceTasks: [task(D), task(B)] };
    expect(noted(before, after, new Map([[A, B]]))).toEqual({ [A]: B, [C]: D });
    // Made by one request and the same in every word: one is as good as the other.
    expect(noted(before, after)).toEqual({ [A]: D, [C]: B });
    // One of mine against two: which of them is mine cannot be told.
    expect(noted({ id: F, diligenceTasks: [task(A)] }, after)).toEqual({});
  });

  it('never takes a record that others point to now for the one they pointed to before', () => {
    // Someone locked another mark, or put another instruction in force, in the version under it.
    const suggestion = (valuationId: string, mark: string, fairValue: string) => ({
      id: F,
      state: 'accepted',
      valuationId,
      currentMark: { valuationId: mark, periodEnd: '2026-09-30', fairValue },
    });
    expect(noted(suggestion(A, B, '100.00'), suggestion(C, D, '120.00'))).toEqual({ [A]: C });
    expect(noted(suggestion(A, B, '100.00'), suggestion(C, D, '100.00'))).toEqual({ [A]: C });
    const notice = (id: string, version: number) => ({
      id: F,
      state: 'Validated',
      activeWireInstruction: { id, version, bankName: 'Sample Bank' },
      preparedBy: { id: E, name: 'Alex Example' },
    });
    expect(noted(notice(A, 1), notice(B, 2))).toEqual({});
    // Two people can have one name.
    expect(
      noted(
        { id: F, assignee: { id: A, name: 'Jordan Example' } },
        { id: F, assignee: { id: B, name: 'Jordan Example' } },
      ),
    ).toEqual({});
    // A document tagged with another position by someone else: the record's own words changed.
    expect(
      noted(
        { id: F, investmentId: A, companyName: 'Sample Marine' },
        { id: F, investmentId: B, companyName: 'Trial Cedar Holdings' },
      ),
    ).toEqual({});
  });

  it('knows the position a deal became, and the valuation a suggestion opened', () => {
    const deal = (investmentId: string | null, closing: string) => ({
      id: F,
      stage: 'Closed',
      investmentId,
      closing: { id: closing, state: 'Confirmed', investmentId },
    });
    expect(noted(deal(A, C), deal(B, D))).toEqual({ [A]: B, [C]: D });
  });

  it('puts the new ids into an address and a body, in any case of letters', () => {
    const ids: Ids = new Map([[A, B]]);
    expect(withNewIds(`/api/v1/valuations/${A.toUpperCase()}?x=${C}`, ids)).toBe(
      `/api/v1/valuations/${B}?x=${C}`,
    );
  });
});

const request = (method: string, path: string, body?: unknown, headers = {}): EngineRequest => ({
  method,
  path,
  headers,
  body: body === undefined ? null : JSON.stringify(body),
});

describe('the records a request decides about', () => {
  it('is the record a command or a corrected value is for, and none for what only adds', () => {
    const deal = `/api/v1/opportunities/${A}`;
    expect(decidesOn(request('POST', `${deal}/commands`, { command: 'advance' }))).toEqual([deal]);
    expect(decidesOn(request('PUT', `${deal}/allocations?x=1`, {}))).toEqual([deal]);
    expect(decidesOn(request('POST', `${deal}/diligence-tasks/${B}/commands`, {}))).toEqual([deal]);
    expect(decidesOn(request('POST', `${deal}/diligence-tasks`, {}))).toEqual([]);
    expect(decidesOn(request('POST', '/api/v1/valuations', { investmentId: A }))).toEqual([]);
    expect(
      decidesOn(request('POST', '/api/v1/valuations/batch-commands', { ids: [A, B] })),
    ).toEqual([`/api/v1/valuations/${A}`, `/api/v1/valuations/${B}`]);
    // Who votes is there once: two people who set it at the same time did not see each other's.
    expect(decidesOn(request('PUT', '/api/v1/committee', { memberIds: [A] }))).toEqual([
      '/api/v1/committee',
    ]);
    // Whether two records are one is decided about the two of them.
    const pair = `/api/v1/book/doubles/sponsor/${A}/${B}`;
    expect(decidesOn(request('POST', `${pair}/commands`, { command: 'ask' }))).toEqual([pair]);
  });

  it('can be read at that address for every route that decides, or its page names the version', () => {
    const fits = (path: string, address: string): boolean =>
      new RegExp(`^${path.replace(/\{[^}]+\}/g, '[^/]+')}$`).test(address);
    const nameOf = (route: (typeof ROUTES)[number]): string => `${route.method} ${route.path}`;
    const aboutOf = (route: (typeof ROUTES)[number]): string[] =>
      // A key is a word, not an id.
      decidesOn(
        request(
          route.method,
          route.path.replace('{key}', 'a_word').replace(/\{[^}]+\}/g, A),
          route.path.endsWith('/batch-commands') ? { ids: [A] } : {},
        ),
      );
    const deciding = ROUTES.filter(
      ({ method, path }) =>
        ['PUT', 'PATCH', 'DELETE'].includes(method) ||
        (method === 'POST' && path.endsWith('commands')),
    );
    // A switch has no record of its own: whoever sets it last decides.
    expect(deciding.filter((route) => aboutOf(route).length === 0).map(nameOf)).toEqual([
      'PATCH /api/v1/flags/{key}',
    ]);
    const unread = deciding.filter((route) =>
      aboutOf(route).some(
        (address) => !ROUTES.some((one) => one.method === 'GET' && fits(one.path, address)),
      ),
    );
    // In a header, or for several at once beside the id of each.
    const namesVersion = (route: (typeof ROUTES)[number]): boolean =>
      route.ifMatch !== undefined || route.body === underwritingBatchBody;
    expect(unread.filter(namesVersion).map(nameOf)).toEqual([
      // Their pages send the row version they show, so the API refuses a changed one itself.
      'PATCH /api/v1/underwriting-cases/{id}',
      'POST /api/v1/underwriting-cases/{id}/commands',
      'POST /api/v1/underwriting-cases/batch-commands',
      'POST /api/v1/disclosures/{id}/commands',
      'POST /api/v1/approved-statistics/{id}/commands',
      'POST /api/v1/tasks/{id}/commands',
    ]);
    expect(unread.filter((route) => !namesVersion(route)).map(nameOf)).toEqual([
      // A view is changed by nobody but the person who keeps it: the last they said stands.
      'PATCH /api/v1/views/{id}',
      'DELETE /api/v1/views/{id}',
    ]);
  });
});

describe('what no longer applies', () => {
  const NONE = new Map<string, unknown>();
  const nothing = (): Promise<Records> => Promise.resolve(NONE);
  const answer = (status: number, body: unknown): EngineResponse => ({
    status,
    headers: {},
    body: new TextEncoder().encode(JSON.stringify(body)),
  });
  const change = (made: EngineRequest, result: unknown = { id: A }): Change => ({
    request: made,
    answer: result,
    subject: 'Valuations',
  });
  const problem = (status: number, detail: string): EngineResponse =>
    answer(status, {
      type: 'https://portfolio-beach.example/problems/x',
      title: 'Refused',
      status,
      detail,
      request_id: 'r',
    });
  const why = async (said: EngineResponse): Promise<string | undefined> => {
    const { lost } = await putOnTop(
      [change(request('POST', `/api/v1/valuations/${A}/commands`))],
      NONE,
      nothing,
      () => Promise.resolve(said),
    );
    return lost[0]?.why;
  };

  it('is explained in the words the pages use, never in those of the workflow tables', async () => {
    expect(await why(problem(412, staleRowVersionDetail('valuation', 4)))).toBe(
      'Someone changed the record first.',
    );
    expect(
      await why(problem(409, 'valuation: lock is not allowed from DealTeamApproved; prepare it')),
    ).toBe(
      'Not allowed from the current state. Lock is not allowed from Deal team approved; prepare it',
    );
    expect(await why(answer(500, 'no problem document'))).toBe('The portal refused it.');
  });

  it('is told in the words of whoever wrote them: they stand nowhere else now', async () => {
    const note = 'They want an answer by Friday.';
    const lostFrom = async (made: EngineRequest): Promise<string[]> => {
      const refused = problem(404, 'Opportunity not found');
      const { lost } = await putOnTop([change(made)], NONE, nothing, () =>
        Promise.resolve(refused),
      );
      return lost.map((one) => one.why);
    };
    const address = `/api/v1/opportunities/${A}/interactions`;
    expect(await lostFrom(request('POST', address, { type: 'call', note }))).toEqual([
      `Opportunity not found. You had written: ${note}`,
    ]);
    expect(await lostFrom(request('POST', address, { type: 'call', note: '' }))).toEqual([
      'Opportunity not found',
    ]);
  });

  it('is a decision about a record that reads otherwise now', async () => {
    const address = `/api/v1/opportunities/${A}`;
    const deal = { id: A, rowVersion: 3, stage: 'IC Approved', tasks: [{ id: B, title: 'Call' }] };
    const holds = async (made: EngineRequest, now: unknown): Promise<boolean> => {
      const { kept } = await putOnTop(
        [change(made)],
        new Map([[address, deal]]),
        () => Promise.resolve(new Map([[address, now]])),
        () => Promise.resolve(answer(200, {})),
      );
      return kept.length === 1;
    };
    const decided = request('POST', `${address}/commands`);
    const corrected = request('PATCH', address, {}, { 'if-match': '"3"' });
    expect(await holds(decided, { ...deal })).toBe(true);
    expect(await holds(decided, { ...deal, tasks: [] })).toBe(false);
    expect(await holds(decided, undefined)).toBe(false);
    // Made for a row version, it is about the record's own values.
    expect(await holds(corrected, { ...deal, tasks: [] })).toBe(true);
    expect(await holds(corrected, { ...deal, stage: 'Diligence' })).toBe(false);
  });

  it('is a decision about what this person made, when it reads otherwise made again', async () => {
    const files = '/api/v1/book/files';
    const file = (id: string, before: string) => ({
      id,
      status: 'validated',
      rows: [{ id: `${id.slice(0, 35)}1`, changes: [{ field: 'value', before, after: '112.00' }] }],
    });
    const taken = change(request('POST', files, { fileName: 'Sample.xlsx' }), file(A, '110.00'));
    const approved = change(request('POST', `${files}/${A}/commands`, { command: 'approve' }));
    const again = async (before: string) => {
      const asked: string[] = [];
      const { kept, lost } = await putOnTop([taken, approved], NONE, nothing, ({ path }) => {
        asked.push(path);
        return Promise.resolve(answer(200, file(B, before)));
      });
      return { asked, kept: kept.length, why: lost.map((one) => one.why) };
    };
    expect(await again('110.00')).toEqual({
      asked: [files, `${files}/${B}/commands`],
      kept: 2,
      why: [],
    });
    // Someone changed the value meanwhile: the file waits, compared with what is on record now.
    expect(await again('125.00')).toEqual({
      asked: [files],
      kept: 1,
      why: ['Someone changed the record first.'],
    });
  });

  it('takes what followed it along: the same record, and what it would have made', async () => {
    const address = '/api/v1/valuations';
    const { kept, lost } = await putOnTop(
      [
        // Refused: it made B in place of A the first time, as a reopened valuation does.
        change(request('POST', `${address}/${A}/commands`), { id: B }),
        change(request('PATCH', `${address}/${A}`)),
        change(request('POST', `${address}/batch-commands`, { ids: [C, A] })),
        change(request('POST', '/api/v1/change-requests', { targetId: B }), { id: E }),
        // It names A and changes nothing about it.
        change(request('POST', '/api/v1/change-requests', { targetId: A }), { id: D }),
      ],
      NONE,
      nothing,
      ({ path }) =>
        Promise.resolve(path.endsWith(`${A}/commands`) ? problem(422, 'no') : answer(200, {})),
    );
    expect(lost.map((one) => one.why)).toEqual([
      'Blocked by a rule. No',
      'It followed a change that was not kept.',
      'It followed a change that was not kept.',
      'It followed a change that was not kept.',
    ]);
    expect(kept.map((one) => one.request.body)).toEqual([JSON.stringify({ targetId: A })]);
  });
});
