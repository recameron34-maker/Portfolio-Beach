import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { FixedClock } from '@pb/adapters';
import { createLogger } from '@pb/api/dist/common/logging.js';
import {
  ROUTES,
  auditPage,
  calendarPage,
  bookPages,
  bookReading,
  monitoringBoard,
  noteVersionList,
  openNextStepList,
  peopleList,
  problemDetails,
  rowVersionEtag,
  sponsorInteraction,
  sponsorInteractionPage,
  taskPage,
  taskRow,
  workPage,
} from '@pb/contracts';
import { loadMigrations } from '@pb/db';
import type { DbHandle, SyntheticDataset } from '@pb/db';
import { writePdf } from '@pb/pdf';
import { generateDataset } from '@pb/synthetic';
import { openBook, readBook } from './book-file.js';
import type { FilePort } from './connections.js';
import { Engine } from './engine.js';
import type { EngineParts } from './engine.js';
import type { EngineResponse, EngineStart, SeatRole, Team } from './protocol.js';
import { makeReadyMade, readyMadeOr } from './ready-made.js';
import { configFolder } from './test/configured.js';
import { noMemoryFrom, useUpTheStack } from './test/failures.js';
import { jsonOf, textOf } from './test/over-http.js';
import { LISTS, ask, firstRequest, makeReports, openFile, readLists } from './test/walk.js';

const NIL = '00000000-0000-4000-8000-000000000000';
/** The two lists nobody is given here: the made-up people, and the register of wire instructions. */
const OFF_HERE = ['404 /api/v1/auth/mock-users', '409 /api/v1/wire-instructions'];
const noFiles: FilePort = {
  get: () => Promise.reject(new Error('This file is not kept here.')),
  put: () => Promise.reject(new Error('Nothing is kept in this test.')),
};

describe('the engine', () => {
  let parts: EngineParts;
  let dataset: SyntheticDataset;
  let removeConfig: () => void;
  const running: Engine[] = [];

  beforeAll(async () => {
    const migrations = loadMigrations();
    const config = configFolder();
    removeConfig = config.remove;
    dataset = generateDataset({ profile: 'small', seed: 42 });
    parts = {
      configDir: config.path,
      migrations,
      createDatabase: readyMadeOr(await makeReadyMade(migrations), migrations),
      files: noFiles,
      logger: createLogger('silent'),
    };
  });
  afterAll(async () => {
    for (const engine of running) await engine.close();
    removeConfig();
  });

  const start = async (
    over: Partial<EngineStart> & { role?: SeatRole } = {},
    from = parts,
  ): Promise<Engine> => {
    const { role = 'owner', ...input } = over;
    const engine = await Engine.start(
      {
        seat: { id: `trial-${role}`, name: 'Alex Example', role },
        organization: 'Example Capital',
        book: null,
        filesUrl: '/files',
        ...input,
      },
      from,
    );
    running.push(engine);
    return engine;
  };
  const sending = (engine: Engine) => engine.request.bind(engine);

  /** A new opportunity, which needs a manager on record first. */
  const opportunity = (sponsorId: string, name: string) => ({
    name,
    companyName: 'Trial Cedar Holdings',
    sponsorId,
    dealType: 'deal_type.co_invest_equity',
    receivedDate: '2026-01-15',
  });
  const post = (
    engine: Engine,
    path: string,
    body: unknown,
    key: string,
    who = 'seat',
  ): Promise<EngineResponse> =>
    engine.request({
      method: 'POST',
      path,
      headers: {
        authorization: `Bearer ${who}`,
        'content-type': 'application/json',
        'idempotency-key': key,
      },
      body: JSON.stringify(body),
    });

  it('keeps a paper where the page said, for the person whose page it is', async () => {
    const { files: _none, ...kept } = parts;
    const send = vi.fn<typeof fetch>(() => Promise.resolve(new Response(null, { status: 201 })));
    vi.stubGlobal('fetch', send);
    try {
      const engine = await start({ role: 'editor' }, kept);
      const contentBase64 = Buffer.from('Name,Units\nTrial Cedar,10\n').toString('base64');
      const table = { fileName: 'Trial units.csv', contentBase64 };
      const added = await post(engine, '/api/v1/documents', table, 'a-paper');
      expect(added.status, textOf(added)).toBe(201);
      const [address, init] = send.mock.calls[0]!;
      expect(address).toMatch(/^\/files\/[0-9a-f]{64}$/);
      expect(init?.method).toBe('PUT');
      expect(new Headers(init?.headers).get('x-pb-seat')).toBe('trial-editor');
      expect(send).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  describe('over an empty book', () => {
    let engine: Engine;
    beforeAll(async () => {
      engine = await start();
    });

    it("starts under production's rules, for the seat it was started with", async () => {
      expect(engine.migration).toBe(loadMigrations().at(-1)?.id);
      const me = (await ask(sending(engine), 'seat', 'GET', '/api/v1/auth/me', 200)).json();
      expect(me).toMatchObject({ displayName: 'Alex Example', mockIdentity: false });
      const second = (
        await ask(sending(engine), 'second-look', 'GET', '/api/v1/auth/me', 200)
      ).json();
      expect(second).toMatchObject({ displayName: 'Alex Example, second look' });
      // No made-up person is offered or let in.
      await ask(sending(engine), 'seat', 'GET', '/api/v1/auth/mock-users', 404);
      const { status } = await engine.request({
        method: 'GET',
        path: '/api/v1/auth/me',
        headers: { authorization: 'Bearer ops.one' },
        body: null,
      });
      expect(status).toBe(401);
    });

    it("answers every page's first request, with what the page expects of it", async () => {
      const refused: string[] = [];
      for (const route of ROUTES.filter((r) => LISTS.includes(r.path) && r.method === 'GET')) {
        const { shape = {} } = (route.query ?? {}) as { shape?: object };
        // The pages ask for the longest page of a list.
        const path = 'limit' in shape ? `${route.path}?limit=200` : firstRequest(route.path);
        const answer = await engine.request({
          method: 'GET',
          path,
          headers: { authorization: 'Bearer seat' },
          body: null,
        });
        if (answer.status !== 200) refused.push(`${answer.status} ${route.path}`);
        else if (route.responseContentType === undefined) route.response.parse(jsonOf(answer));
      }
      expect(refused).toEqual(OFF_HERE);
    });

    it('counts its days where the computer is, and in UTC where its database knows no such place', async () => {
      const clock = new FixedClock('2025-07-01T01:00:00Z', 'America/Chicago');
      const today = async (from: Partial<EngineParts>): Promise<string> => {
        const there = await start({}, { ...parts, clock, ...from });
        const answer = await ask(sending(there), 'seat', 'GET', '/api/v1/monitoring/board', 200);
        return monitoringBoard.parse(answer.json()).asOf;
      };
      expect(await today({})).toBe('2025-06-30');
      const createDatabase: EngineParts['createDatabase'] = async (steps) => {
        const db = await parts.createDatabase!(steps);
        const refusal = Object.assign(new Error('not recognized'), { code: '22023' });
        const query: DbHandle['query'] = (text, asked) =>
          asked?.[0] === clock.zone ? Promise.reject(refusal) : db.query(text, asked);
        return { ...db, query };
      };
      expect(await today({ createDatabase })).toBe('2025-07-01');
    });

    it('says on the health page what is not connected', async () => {
      const ready = (await ask(sending(engine), 'seat', 'GET', '/health/ready', 200)).json() as {
        status: string;
        checks: Record<string, { ok: boolean; detail?: string }>;
      };
      expect(ready.status).toBe('ok');
      expect(ready.checks['mail.not_connected']?.detail).toBe('Not connected: mailbox');
      expect(ready.checks['reader.not_connected']?.detail).toBe('Not connected: reader');
    });

    it('says what a paper without figures is, with no model to ask', async () => {
      const line = (text: string, y: number) =>
        ({ kind: 'text', text, x: 72, y, size: 10, font: 'Helvetica' }) as const;
      const read = async (fileName: string, ...lines: string[]) => {
        const items = lines.map((text, at) => line(text, 720 - at * 18));
        const contentBase64 = Buffer.from(writePdf({ pages: [{ items }] })).toString('base64');
        const answer = await ask(sending(engine), 'seat', 'POST', '/api/v1/book/readings', 200, {
          fileName,
          contentBase64,
        });
        return bookReading.parse(answer.json()).keepAs;
      };
      expect(await read('Scan 7.pdf', 'Side letter', 'Between the partners')).toMatchObject({
        docType: 'doc_type.side_letter',
        sure: true,
      });
      expect(await read('IC memo final.pdf')).toMatchObject({
        docType: 'doc_type.investment_memo',
        sure: false,
      });
    });

    it('draws the pages of a paper to be pointed at, one that is only a picture too', async () => {
      const written = {
        kind: 'text',
        text: 'Ending balance',
        x: 72,
        y: 720,
        size: 10,
        font: 'Helvetica',
      } as const;
      const contentBase64 = Buffer.from(
        writePdf({ pages: [{ items: [written] }, { items: [] }] }),
      ).toString('base64');
      const answer = await ask(sending(engine), 'seat', 'POST', '/api/v1/book/pages', 200, {
        fileName: 'Statement.pdf',
        contentBase64,
        from: 1,
      });
      const { pageCount, pages } = bookPages.parse(answer.json());
      expect(pageCount).toBe(2);
      expect(pages.map(({ page, state, pieces }) => [page, state, pieces.length])).toEqual([
        [1, 'read', 2],
        [2, 'picture', 0],
      ]);
      expect(pages[0]?.pieces[0]).toMatchObject({ text: 'Ending', left: 72, up: 720 });
    });
  });

  describe('over a book with records', () => {
    let engine: Engine;
    beforeAll(async () => {
      engine = await start({ dataset });
    });

    it('answers as an empty one does, with what is in it', async () => {
      const refused = [...(await readLists(sending(engine)))]
        .filter(([, answer]) => !answer.startsWith('200 '))
        .map(([path, answer]) => `${answer.slice(0, 3)} ${path}`);
      expect(refused).toEqual(OFF_HERE);
      const investments = (
        await ask(sending(engine), 'seat', 'GET', '/api/v1/investments?limit=1', 200)
      ).json() as { items: unknown[] };
      expect(investments.items).toHaveLength(1);
    });

    it('answers every wire route as switched off, the same to every caller', async () => {
      const wires = ROUTES.filter((route) => route.path.includes('/wire-instructions'));
      expect(wires).toHaveLength(4);
      const answers = new Set<string>();
      for (const { method, path } of wires)
        for (const who of ['seat', 'second-look', 'nobody'])
          for (const id of [NIL, 'not-an-id']) {
            const { status, headers, body } = await engine.request({
              method,
              path: path.replace('{id}', id),
              headers: { authorization: `Bearer ${who}`, 'content-type': 'application/json' },
              // Not even read: it would be refused as no JSON.
              body: method === 'POST' ? '{"accountNumber":' : null,
            });
            const problem = problemDetails.parse(jsonOf({ status, headers, body }));
            expect(problem.instance).toBe(path.replace('{id}', id));
            answers.add(`${status} ${headers['content-type']} ${problem.type} ${problem.detail}`);
          }
      expect([...answers]).toEqual([
        '409 application/problem+json; charset=utf-8 https://portfolio-beach.example/problems/kill-switch The register of wire instructions is switched off: this portal does not keep bank details.',
      ]);
    });

    it('keeps no bank details of the made-up register either', async () => {
      const db = await openBook(await engine.book(), parts);
      const rows = await db.query(
        'select distinct bank_details_enc as kept from mon.wire_instruction',
      );
      expect(rows).toEqual([{ kept: 'Bank details are not kept here.' }]);
      await db.close();
    });

    it('keeps the rules that need two people, with one person in two seats', async () => {
      const send = sending(engine);
      const register = '/api/v1/approved-statistics';
      const proposal = {
        name: 'co_investments_completed',
        asOf: '2023-12-31',
        expiresAt: '2030-06-30',
      };
      const { id } = (await ask(send, 'seat', 'POST', register, 201, proposal)).json() as {
        id: string;
      };
      const approve = { command: 'approve' };
      // The owner holds the approver's role too, and is still the one who proposed it.
      const own = await post(engine, `${register}/${id}/commands`, approve, 'own-approval-1');
      expect(own.status).toBeGreaterThanOrEqual(403);
      expect(own.status).toBeLessThan(500);
      const second = (
        await ask(send, 'second-look', 'POST', `${register}/${id}/commands`, 200, approve)
      ).json();
      expect(second).toMatchObject({ state: 'Approved' });
    });

    it('makes one of each report file, and each opens', async () => {
      const files = await makeReports(sending(engine), dataset);
      const opened: Record<string, string[]> = {};
      for (const file of files)
        (opened[file.name.slice(file.name.lastIndexOf('.') + 1)] ??= []).push(await openFile(file));
      expect(Object.keys(opened).toSorted()).toEqual(['docx', 'pdf', 'pptx', 'xlsx']);
      expect(opened.xlsx).toHaveLength(2);
      for (const contents of Object.values(opened))
        for (const content of contents) expect(content).not.toMatch(/\b0 /);
    });
  });

  describe('saving and opening', () => {
    const sponsorsOf = async (engine: Engine): Promise<{ id: string; name: string }[]> =>
      (
        (await ask(sending(engine), 'seat', 'GET', '/api/v1/sponsors', 200)).json() as {
          items: { id: string; name: string }[];
        }
      ).items;
    const names = async (engine: Engine): Promise<string[]> =>
      (
        (await ask(sending(engine), 'seat', 'GET', '/api/v1/opportunities', 200)).json() as {
          items: { name: string }[];
        }
      ).items.map((item) => item.name);

    it('opens what was written, for another seat too, and goes on from there', async () => {
      const first = await start({ dataset });
      const [sponsor] = await sponsorsOf(first);
      const created = await post(
        first,
        '/api/v1/opportunities',
        opportunity(sponsor?.id ?? '', 'Trial Harbor, first look'),
        'saved-key-0001',
      );
      expect(created.status, textOf(created)).toBe(201);

      const book = await first.book();
      const other = await start({ role: 'reviewer', book });
      expect(await names(other)).toContain('Trial Harbor, first look');

      // Opening it wrote nothing but the reviewer, who is new to it: one person, one event.
      const lines = async (bytes: Uint8Array): Promise<Map<string, number>> => {
        const db = await openBook(bytes, parts);
        const { tables } = await readBook(db);
        await db.close();
        return new Map(
          tables.flatMap((table) =>
            table.copy.split('\n').map((line, i) => [`${table.name} ${i} ${line}`, 1] as const),
          ),
        );
      };
      const before = await lines(book);
      const added = [...(await lines(await other.book())).keys()].filter(
        (line) => !before.has(line),
      );
      expect(added.filter((line) => !line.endsWith(' ')).map((line) => line.split(' ')[0])).toEqual(
        ['event', 'app_user'],
      );
    });

    it('keeps what was written down about a call, and lets its writer alone put it right', async () => {
      const first = await start({ dataset });
      const [sponsor] = await sponsorsOf(first);
      const at = `/api/v1/sponsors/${sponsor?.id ?? ''}/interactions`;
      const call = { type: 'call', occurredOn: '2026-01-15', contactIds: [] };
      const json = async (
        engine: Engine,
        method: string,
        path: string,
        body?: unknown,
        status = 200,
      ): Promise<unknown> =>
        (await ask(sending(engine), 'seat', method, path, status, body)).json();
      const written = sponsorInteraction.parse(
        await json(first, 'POST', at, { ...call, note: 'They raised 400 so far.' }, 201),
      );
      const alone = `/api/v1/interactions/${written.id}`;
      const corrected = { ...call, note: 'They raised 450 so far.' };
      await json(first, 'PATCH', alone, corrected);

      // Another person reads it with its writer's name, and changes nothing about it.
      const other = await start({ role: 'editor', book: await first.book() });
      const read = sponsorInteraction.parse(await json(other, 'GET', alone));
      expect(read).toMatchObject({
        note: 'They raised 450 so far.',
        capturedBy: 'Alex Example',
        isYours: false,
      });
      await json(other, 'PATCH', alone, { ...call, note: 'They raised 500 so far.' }, 404);

      const later = await start({ book: await other.book() });
      expect(noteVersionList.parse(await json(later, 'GET', `${alone}/versions`)).items).toEqual([
        expect.objectContaining({ note: 'They raised 400 so far.' }),
      ]);
      const again = await json(later, 'PATCH', alone, { ...call, note: 'They raised 500 so far.' });
      expect(sponsorInteraction.parse(again)).toMatchObject({ id: written.id, isYours: true });
    });

    it('answers a request sent again after the book was saved and opened, and does it once', async () => {
      const first = await start({ dataset });
      const [sponsor] = await sponsorsOf(first);
      const body = opportunity(sponsor?.id ?? '', 'Trial Harbor, sent twice');
      const send = (engine: Engine, content: unknown = body) =>
        post(engine, '/api/v1/opportunities', content, 'sent-twice-0001');
      const answer = await send(first);
      expect(answer.status).toBe(201);

      const later = await start({ book: await first.book() });
      const again = await send(later);
      expect(again.status).toBe(201);
      expect(again.headers['idempotency-replayed']).toBe('true');
      expect(jsonOf(again)).toEqual(jsonOf(answer));
      expect((await names(later)).filter((name) => name === body.name)).toHaveLength(1);
      // Another request under the same key is not the one that was answered.
      expect((await send(later, { ...body, name: 'Trial Harbor, other' })).status).toBe(422);
    });

    it('waits for what was asked before it is written', async () => {
      const engine = await start({ dataset });
      const [sponsor] = await sponsorsOf(engine);
      const wanted = Array.from({ length: 6 }, (_, i) => `Trial Harbor ${i + 1}`);
      const answers = wanted.map((name, i) =>
        post(
          engine,
          '/api/v1/opportunities',
          opportunity(sponsor?.id ?? '', name),
          `waiting-000${i}`,
        ),
      );
      const written = engine.book();
      const db = await openBook(await written, parts);
      for (const answer of await Promise.all(answers)) expect(answer.status).toBe(201);
      const saved = await db.query<{ name: string }>(
        `select name from deal.opportunity where name like 'Trial Harbor%' order by name`,
      );
      expect(saved.map((row) => row.name)).toEqual(wanted);
      // Every one is finished: its key has its answer, so none is refused as half done later.
      expect(
        await db.query(
          'select count(*)::int as n from ops.idempotency_key where response_status is null',
        ),
      ).toEqual([{ n: 0 }]);
      await db.close();
    });

    it('names everybody on the team in every book, before they have ever signed in', async () => {
      const team = (...names: string[]): Team => ({
        names: ['editor', ...names].map((id) => ({ id: `trial-${id}`, name: `Trial ${id}` })),
        current: true,
      });
      const first = await start({ dataset, role: 'editor', team: team('kim') });
      const [sponsor] = await sponsorsOf(first);
      const at = `/api/v1/sponsors/${sponsor?.id ?? ''}/interactions`;
      const people = async (engine: Engine): Promise<Map<string, string>> => {
        const answer = (await ask(sending(engine), 'seat', 'GET', at, 200)).json();
        const listed = sponsorInteractionPage.parse(answer).people;
        return new Map(listed.map(({ id, name }) => [name, id]));
      };
      const colleagues = await first.book();
      // Lee is invited while the portal is open, and can be given something at once.
      expect((await people(first)).has('Trial lee')).toBe(false);
      await first.team(team('kim', 'lee'));
      const lee = (await people(first)).get('Trial lee') ?? '';
      const events = '/api/v1/audit/events?entity=core.app_user&limit=1';
      const trail = await ask(sending(first), 'seat', 'GET', events, 200);
      expect(auditPage.parse(trail.json()).items).toEqual([
        expect.objectContaining({
          action: 'app_user.create',
          entityId: lee,
          record: { name: 'Trial lee', date: null },
        }),
      ]);
      const call = {
        type: 'call',
        occurredOn: '2026-01-15',
        contactIds: [],
        note: 'They open the data room next week.',
        nextStep: { title: 'Ask for the data room', dueDate: '2026-01-22', ownerId: lee },
      };
      const given = await post(first, at, call, 'given-to-lee-1');
      expect(given.status, textOf(given)).toBe(201);

      // Lee signs in for the first time with a book somebody else saved, and finds it.
      const theirs = await start({
        seat: { id: 'trial-lee', name: 'Trial lee', role: 'editor' },
        book: await first.book(),
      });
      const mine = await ask(sending(theirs), 'seat', 'GET', '/api/v1/next-steps?mine=true', 200);
      expect(openNextStepList.parse(mine.json()).items).toEqual([
        expect.objectContaining({ title: 'Ask for the data room', dueDate: '2026-01-22' }),
      ]);

      // In the version of a colleague that was saved before Lee was invited, Lee is the same
      // person: what was given to them is put on top of it word for word.
      await first.reopen(colleagues, team('kim', 'lee'));
      expect((await people(first)).get('Trial lee')).toBe(lee);
      const again = await post(first, at, call, 'given-to-lee-2');
      expect(again.status, textOf(again)).toBe(201);
      // Kim has left meanwhile: what she did stays under her name, and nothing new is hers.
      await first.reopen(colleagues, team('lee'));
      expect([...(await people(first)).keys()]).not.toContain('Trial kim');
    });

    it('brings a task to whoever has it at their first sign-in, and keeps it done over a newer version', async () => {
      const seat = (id: string) => ({
        id: `trial-${id}`,
        name: `Trial ${id}`,
        role: 'editor' as const,
      });
      const team = (...ids: string[]): Team => ({
        names: ids.map((id) => ({ id: seat(id).id, name: seat(id).name })),
        current: true,
      });
      const everybody = team('sam', 'kim', 'lee');
      const sam = await start({ dataset, seat: seat('sam'), team: everybody });
      const read = async (engine: Engine, path: string): Promise<unknown> =>
        (await ask(sending(engine), 'seat', 'GET', `/api/v1${path}`, 200)).json();
      const lee = peopleList
        .parse(await read(sam, '/people'))
        .items.find(({ name }) => name === 'Trial lee')?.id;
      const add = async (engine: Engine, title: string, ownerId: string | null, key: string) => {
        const answer = await post(
          engine,
          '/api/v1/tasks',
          { title, ownerId, dueDate: '2026-01-22' },
          key,
        );
        expect(answer.status, textOf(answer)).toBe(201);
        return taskRow.parse(jsonOf(answer));
      };
      const given = await add(sam, 'Ask for the lender letter', lee ?? null, 'task-for-lee-01');
      const waits = async (engine: Engine, who: string): Promise<string[]> =>
        workPage
          .parse(await read(engine, `/work?who=${who}&kind=task`))
          .lines.map(({ facts, mine }) => `${facts.text ?? ''} ${mine ?? ''}`)
          .filter((line) => line.startsWith('Ask for'));
      expect(await waits(sam, 'mine')).toEqual([]);

      // Lee has never been here: the book Sam saved is the first one they open.
      const saved = await sam.book();
      const theirs = await start({ seat: seat('lee'), book: saved, team: everybody });
      expect(await waits(theirs, 'mine')).toEqual(['Ask for the lender letter owner']);
      const days = calendarPage.parse(await read(theirs, '/calendar?month=2026-01'));
      expect(days.entries.filter(({ id }) => id === given.id)).toEqual([
        expect.objectContaining({ on: '2026-01-22', people: [lee], done: false }),
      ]);

      // Kim saves a version of her own while Lee finishes it: what Lee did goes on top of hers.
      const kim = await start({ seat: seat('kim'), book: saved, team: everybody });
      await add(kim, 'Ask for the insurance papers', null, 'task-of-kim-001');
      const finish = (engine: Engine, key: string): Promise<EngineResponse> =>
        engine.request({
          method: 'POST',
          path: `/api/v1/tasks/${given.id}/commands`,
          headers: {
            authorization: 'Bearer seat',
            'content-type': 'application/json',
            'idempotency-key': key,
            'if-match': rowVersionEtag(given.rowVersion),
          },
          body: JSON.stringify({ command: 'done', note: 'It came by post.' }),
        });
      expect((await finish(theirs, 'lee-is-done-001')).status).toBe(200);
      await theirs.reopen(await kim.book(), everybody);
      expect((await finish(theirs, 'lee-is-done-002')).status).toBe(200);
      expect(await waits(theirs, 'everyone')).toEqual(['Ask for the insurance papers ']);
      // Had Kim changed that very task, nothing of hers would be written over.
      await kim.reopen(saved, everybody);
      expect((await finish(kim, 'kim-was-first-1')).status).toBe(200);
      await theirs.reopen(await kim.book(), everybody);
      expect((await finish(theirs, 'lee-is-done-003')).status).toBe(412);

      // Lee leaves before it is done: it waits with nobody, and says who had it.
      await sam.reopen(saved, team('sam', 'kim'));
      expect(await waits(sam, 'nobody')).toEqual(['Ask for the lender letter ']);
      expect(taskPage.parse(await read(sam, '/tasks')).items).toContainEqual(
        expect.objectContaining({ owner: { id: lee, name: 'Trial lee', gone: true } }),
      );
    });

    it('puts another book in place of this one, and keeps this one when it is refused', async () => {
      const engine = await start({ dataset });
      expect((await sponsorsOf(engine)).length).toBeGreaterThan(0);
      const book = await engine.book();
      await expect(engine.reopen(new Uint8Array([1, 2, 3]))).rejects.toThrow('damaged');
      expect((await sponsorsOf(engine)).length).toBeGreaterThan(0);

      await engine.reopen(null);
      expect(await sponsorsOf(engine)).toEqual([]);
      const me = (await ask(sending(engine), 'seat', 'GET', '/api/v1/auth/me', 200)).json();
      expect(me).toMatchObject({ displayName: 'Alex Example' });
      await engine.reopen(book);
      expect((await sponsorsOf(engine)).length).toBeGreaterThan(0);
    });
  });

  describe('when its database fails', () => {
    /** An engine over a book with records, and the database it has open. */
    const startWatched = async () => {
      let db: DbHandle | undefined;
      const createDatabase: EngineParts['createDatabase'] = async (steps) =>
        (db = await parts.createDatabase!(steps));
      const engine = await start({ dataset }, { ...parts, createDatabase });
      return { engine, database: () => db! };
    };
    const stopped = 'The portal stopped working in this page: its database failed';

    it('gives no answer and no book any more, and goes on with a book that was saved', async () => {
      const { engine, database } = await startWatched();
      const book = await engine.book();
      await useUpTheStack(database()).catch(() => undefined);
      const list = () => ask(sending(engine), 'seat', 'GET', '/api/v1/sponsors', 200);
      await expect(list()).rejects.toThrow(stopped);
      await expect(engine.book()).rejects.toThrow(stopped);
      await engine.reopen(book);
      const sponsors = (await list()).json() as { items: unknown[] };
      expect(sponsors.items.length).toBeGreaterThan(0);
    });

    it('says the same when the browser has no memory to put the book together', async () => {
      const engine = await start();
      const reading = vi.spyOn(Blob.prototype, 'arrayBuffer');
      reading.mockRejectedValueOnce(new RangeError('Array buffer allocation failed'));
      await expect(engine.book()).rejects.toThrow(stopped);
      reading.mockRestore();
    });

    it('gives no answer to the request it failed in, whatever the API made of that', async () => {
      for (const write of [1, 3, 5]) {
        const { engine, database } = await startWatched();
        const [sponsor] = await database().query<{ id: string }>('select id from core.sponsor');
        noMemoryFrom(database(), write);
        const body = opportunity(sponsor?.id ?? '', 'Trial Harbor, never written');
        const answer = post(engine, '/api/v1/opportunities', body, `failed-000${write}`);
        await expect(answer, `write ${write}`).rejects.toThrow(stopped);
        await expect(engine.book()).rejects.toThrow(stopped);
      }
    });
  });

  it('refuses a seat it cannot tell the role or the name of', async () => {
    const seat = { id: 'x', name: 'Sam Sample', role: 'admin' as SeatRole };
    await expect(start({ seat })).rejects.toThrow('a role this version of the app does not know');
    await expect(start({ seat: { ...seat, role: 'owner', name: ' ' } })).rejects.toThrow('no name');
  });

  it('covers the lists of the whole route table', () => {
    expect(LISTS).toContain('/api/v1/investments');
    expect(new Set(LISTS).size).toBe(LISTS.length);
  });
});
