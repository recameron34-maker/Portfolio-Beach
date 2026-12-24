import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { SEARCH_SHOWN, searchAnswer, sponsorInteraction, taskRow } from '@pb/contracts';
import type {
  NoteBody,
  SearchAnswer,
  SearchGroup,
  SearchHit,
  SearchKind,
  SponsorInteraction,
  TaskCreateBody,
  TaskRow,
} from '@pb/contracts';
import { namesHold } from '@pb/workflows';
import { sql } from 'drizzle-orm';
import { namesHold as heldInDatabase, textUpTo } from '../common/text-search.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * The search box of the shell (decision 0041, D31): it asks every list at once, so what it finds
 * and how many it says there are is what each list shows the same person for the same words. A
 * record past a wall is not there, is not counted and costs the same questions (SEC-5.3, SEC-8.5).
 */

let h: Harness;

beforeAll(async () => {
  h = await startHarness();
  await h
    .http()
    .post('/api/v1/documents/index')
    .set('authorization', h.as('ops.one'))
    .send({})
    .expect((res) => expect(res.status).toBeLessThan(300));
}, 120_000);
afterAll(async () => {
  await h.close();
});

const get = (who: string, path: string) =>
  h.http().get(`/api/v1${path}`).set('authorization', h.as(who));
const search = async (who: string, q: string): Promise<SearchAnswer> =>
  searchAnswer.parse((await get(who, `/search?q=${encodeURIComponent(q)}`).expect(200)).body);

function groupOf<K extends SearchKind>(
  { groups }: SearchAnswer,
  kind: K,
): { total: number; items: readonly SearchHit<K>[] } {
  const group: SearchGroup | undefined = groups.find((g) => g.kind === kind);
  const items: unknown = group?.items ?? [];
  return { total: group?.total ?? 0, items: items as readonly SearchHit<K>[] };
}
const kindsOf = (answer: SearchAnswer): string[] => answer.groups.map((g) => g.kind);

const personOf = (who: string) => firstOf(h.dataset.users.filter((u) => u.externalId === who));
/** What somebody writes down about a deal or a position, with the step that comes after it. */
async function write(
  who: string,
  where: string,
  { note, title }: { note: string; title: string },
): Promise<SponsorInteraction> {
  const { asOf } = h.dataset;
  const nextStep = { title, dueDate: asOf, ownerId: personOf(who).id };
  const res = await h
    .http()
    .post(`/api/v1/${where}/interactions`)
    .set('authorization', h.as(who))
    .send({
      type: 'call',
      occurredOn: asOf,
      contactIds: [],
      note,
      nextStep,
    } satisfies NoteBody);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return sponsorInteraction.parse(res.body);
}

/** A task somebody gives, about a record or about none. */
async function giveTask(
  who: string,
  body: Pick<TaskCreateBody, 'title'> & Partial<TaskCreateBody>,
): Promise<TaskRow> {
  const res = await h.http().post('/api/v1/tasks').set('authorization', h.as(who)).send(body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return taskRow.parse(res.body);
}

/** The first of a part of the made-up book, which this test cannot do without. */
function firstOf<T>(rows: readonly T[] | undefined): T {
  const row = rows?.[0];
  if (row === undefined) throw new Error('the made-up book has none');
  return row;
}

const companyOf = (investmentId: string | undefined) => {
  const investment = h.dataset.investments.find((i) => i.id === investmentId);
  const company = h.dataset.portfolioCompanies.find((c) => c.id === investment?.portfolioCompanyId);
  if (investment === undefined || company === undefined) throw new Error('no such investment');
  return { investment, company };
};

describe('what is found', () => {
  it('finds an investment by its number, its company and another name of the company', async () => {
    const alias = firstOf(h.dataset.companyAliases);
    const held = h.dataset.investments.find(
      (i) => i.portfolioCompanyId === alias.portfolioCompanyId,
    );
    const { company, investment } = companyOf(held?.id);
    for (const words of [investment.investmentNumber, company.name, alias.alias]) {
      const found = groupOf(await search('deal.one', words), 'investment');
      expect(found.items, words).toContainEqual(
        expect.objectContaining({
          id: investment.id,
          investmentNumber: investment.investmentNumber,
          companyName: company.name,
        }),
      );
    }
  });

  it('finds a vehicle, a sponsor and a client by another name on record', async () => {
    const [vehicle] = h.dataset.vehicles;
    const [sponsor] = h.dataset.sponsors;
    const entitled = h.dataset.users.find((u) => u.externalId === 'ir.one')?.clientIds?.[0];
    await h.runtime.db.query(
      `insert into core.record_alias (vehicle_id, sponsor_id, client_id, alias) values
        ($1, null, null, 'Trial Quillwort'), (null, $2, null, 'Trial Quillwort Capital'), (null, null, $3, 'Trial Quillwort Plan')`,
      [vehicle?.id, sponsor?.id, entitled],
    );
    const answer = await search('ir.one', 'quillwort');
    expect(groupOf(answer, 'vehicle').items.map((v) => v.id)).toEqual([vehicle?.id]);
    expect(groupOf(answer, 'sponsor').items.map((s) => s.id)).toEqual([sponsor?.id]);
    expect(groupOf(answer, 'client').items.map((c) => c.id)).toEqual([entitled]);
    // Somebody entitled to no client is not told that one goes by that name.
    expect(kindsOf(await search('viewer.one', 'quillwort'))).toEqual(['vehicle', 'sponsor']);
  });

  it('finds a fund by its own name and another, with the sponsor whose page shows it', async () => {
    const alias = firstOf(h.dataset.fundAliases);
    const fund = h.dataset.sponsorFunds.find((f) => f.id === alias.sponsorFundId);
    for (const words of [fund?.name ?? '', alias.alias]) {
      expect(groupOf(await search('deal.one', words), 'fund').items, words).toContainEqual(
        expect.objectContaining({ id: fund?.id, sponsorId: fund?.sponsorId }),
      );
    }
  });

  it('finds a company with the positions in it, and one nobody holds yet, for every role', async () => {
    const { company } = companyOf(h.dataset.investments[0]?.id);
    const [unheld] = await h.runtime.db.query<{ id: string }>(
      `insert into core.portfolio_company (name, canonical_name, sector)
       values ('Trial Quillbark Foods', 'trial quillbark foods', $1) returning id`,
      [company.sector],
    );
    for (const { id, name, positions } of [
      { ...company, positions: 1 },
      { id: unheld?.id, name: 'Trial Quillbark Foods', positions: 0 },
    ]) {
      const found = groupOf(await search('viewer.one', name), 'company').items;
      expect(found, name).toContainEqual({ id, name, positions });
      // Its page opens for the same reader.
      await get('viewer.one', `/companies/${id}`).expect(200);
    }
  });

  it('finds a person, a deal and what it needs done by their names, for the roles that read them', async () => {
    const contact = firstOf(h.dataset.contacts);
    const task = firstOf(h.dataset.diligenceTasks);
    const deal = h.dataset.opportunities?.find((o) => o.id === task.opportunityId);
    const people = groupOf(await search('deal.one', contact.fullName), 'contact');
    expect(people.items).toContainEqual(
      expect.objectContaining({ id: contact.id, sponsorId: contact.sponsorId }),
    );
    expect(groupOf(await search('deal.one', deal?.name ?? ''), 'deal').items).toContainEqual(
      expect.objectContaining({ id: deal?.id, name: deal?.name }),
    );
    const words = `${task.title} ${deal?.name ?? ''}`;
    const tasks = groupOf(await search('deal.one', words), 'diligence');
    expect(tasks.items).toContainEqual(
      expect.objectContaining({ id: task.id, title: task.title, opportunityId: deal?.id }),
    );
    // The name of a person is read by the roles of the contacts list, and a deal by the pipeline's.
    expect(kindsOf(await search('viewer.one', contact.fullName))).not.toContain('contact');
    expect(kindsOf(await search('admin.one', deal?.name ?? ''))).toEqual([]);
  });

  it('finds a task by its title: what is open first, by the day it is due, with whose it is and what about', async () => {
    const { investment, company } = companyOf(h.dataset.investments[0]?.id);
    const vehicle = h.dataset.vehicles.find((v) => v.id === investment.vehicleId);
    const owner = personOf('ops.one');
    const done = await giveTask('deal.one', { title: 'Quillrush: the first draft' });
    await h
      .http()
      .post(`/api/v1/tasks/${done.id}/commands`)
      .set('authorization', h.as('deal.one'))
      .set('if-match', `"${done.rowVersion}"`)
      .send({ command: 'done' })
      .expect(200);
    const undated = await giveTask('deal.one', { title: 'Call the notary about quillrush' });
    const dated = await giveTask('deal.one', {
      title: 'Send the quillrush papers',
      about: { entity: 'core.investment', id: investment.id },
      ownerId: owner.id,
      dueDate: h.dataset.asOf,
    });
    const without = { dueDate: null, owner: null, about: null };
    // Everybody signed in reads the tasks of what they may open, the one who only reads among them.
    for (const who of ['deal.one', 'viewer.one'])
      expect((await search(who, 'quillr')).groups, who).toEqual([
        {
          kind: 'task',
          total: 3,
          items: [
            {
              id: dated.id,
              title: dated.title,
              state: 'open',
              dueDate: h.dataset.asOf,
              owner: owner.displayName,
              about: {
                entity: 'core.investment',
                id: investment.id,
                name: `${company.name}, ${vehicle?.name ?? ''}`,
                under: null,
              },
            },
            { id: undated.id, title: undated.title, state: 'open', ...without },
            { id: done.id, title: done.title, state: 'done', ...without },
          ],
        },
      ]);
  });

  it('finds a note by what it says and what it is about, and says neither its words nor more', async () => {
    const deal = firstOf(h.dataset.opportunities);
    const sponsor = h.dataset.sponsors.find((s) => s.id === deal.sponsorId);
    const said = {
      note: 'The covenants are reset once the quillfeather loan is repaid.',
      title: 'Ask for the quillfeather letter',
    };
    const written = await write('deal.one', `opportunities/${deal.id}`, said);
    const who = personOf('deal.one').displayName;
    const about = {
      sponsorId: deal.sponsorId,
      sponsorName: sponsor?.name,
      about: { kind: 'deal', id: deal.id, name: deal.name },
    };
    const note = {
      id: written.id,
      type: 'call',
      occurredOn: h.dataset.asOf,
      writtenBy: who,
      ...about,
    };
    const step = {
      id: written.nextStep?.id,
      title: said.title,
      state: 'open',
      dueDate: h.dataset.asOf,
      owner: who,
      ...about,
    };
    const answer = await search('ops.one', 'reset quillf');
    expect(answer.groups).toEqual([{ kind: 'note', total: 1, items: [note] }]);
    expect((await search('ops.one', 'quillfeather')).groups).toEqual([
      { kind: 'note', total: 1, items: [note] },
      { kind: 'step', total: 1, items: [step] },
    ]);
    // By the deal and by the sponsor it is with, as people look for what was said about them.
    for (const words of [deal.name, `${sponsor?.name ?? ''} quillfeather`]) {
      const found = await search('deal.two', words);
      expect(groupOf(found, 'note').items, words).toContainEqual(note);
      expect(groupOf(found, 'step').items, words).toContainEqual(step);
    }
    // For the roles that read notes, and gone with the note once it is taken back.
    expect((await search('viewer.one', 'quillfeather')).groups).toEqual([]);
    await h
      .http()
      .delete(`/api/v1/interactions/${written.id}`)
      .set('authorization', h.as('deal.one'))
      .expect(200);
    expect((await search('ops.one', 'quillfeather')).groups).toEqual([]);
  });

  it('does not take a message that was captured for a note', async () => {
    const captured = firstOf(h.dataset.interactions);
    const sponsor = h.dataset.sponsors.find((s) => s.id === captured.sponsorId);
    expect(kindsOf(await search('ops.one', sponsor?.name ?? ''))).not.toContain('note');
  });

  it('puts what is itself called so before what only belongs to it', async () => {
    const [sponsor] = h.dataset.sponsors;
    const own = h.dataset.sponsorFunds.filter((f) => f.sponsorId === sponsor?.id);
    const answer = await search('deal.one', sponsor?.name ?? '');
    expect(groupOf(answer, 'sponsor').items[0]?.id).toBe(sponsor?.id);
    expect(groupOf(answer, 'fund').total).toBe(own.length);
    const words = 'fund ii';
    const [first] = groupOf(await search('deal.one', words), 'vehicle').items;
    expect(namesHold([first?.name], words)).toBe(true);
  });

  it('says where in a document the words stand and never what they are', async () => {
    const answer = await search('deal.one', 'quarterly');
    const { items, total } = groupOf(answer, 'document');
    expect(total).toBeGreaterThan(0);
    for (const item of items) {
      expect(Object.keys(item).sort()).toEqual(['fileName', 'foundIn', 'id', 'page', 'title']);
      if (item.foundIn === 'name') expect(item.page).toBeNull();
    }
    // The words kept of a document start with a mark before each page, so its second page is the third part.
    const read = await get('audit.one', '/documents?limit=200').expect(200);
    const [doc] = await h.runtime.db.query<{ id: string; title: string; word: string }>(
      `select d.id, d.title, w.word from doc.document d,
         regexp_split_to_table(split_part(d.text_excerpt, chr(12), 3), '[^A-Za-z]+') as w(word)
        where d.id = any($1) and length(w.word) > 5
          and position(lower(w.word) in lower(split_part(d.text_excerpt, chr(12), 2) || d.title || d.file_name)) = 0
        order by d.id, w.word limit 1`,
      [(read.body as { items: { id: string }[] }).items.map((d) => d.id)],
    );
    const words = `${doc?.title ?? ''} ${doc?.word ?? ''}`;
    const onPage = groupOf(await search('audit.one', words), 'document').items;
    expect(onPage).toContainEqual(
      expect.objectContaining({ id: doc?.id, foundIn: 'text', page: 2 }),
    );
  });

  it('finds a document by a word inside its file name', async () => {
    const [doc] = h.documents.documents;
    const words = (doc?.fileName ?? '').split(/[^A-Za-z0-9]+/).filter((w) => w.length > 2);
    const answer = await search('ops.one', words.slice(-2).join(' '));
    expect(groupOf(answer, 'document').total).toBeGreaterThan(0);
    expect(groupOf(answer, 'document').items[0]?.foundIn).toBe('name');
  });
});

/** Where the list of a kind stands, for the words asked: every row of it. The others have none. */
const LISTS: Record<
  Exclude<SearchKind, 'note' | 'step' | 'task' | 'diligence'>,
  (q: string) => string
> = {
  vehicle: (q) => `/vehicles?q=${q}`,
  client: (q) => `/clients?q=${q}`,
  investment: (q) => `/investments?limit=200&q=${q}`,
  sponsor: (q) => `/sponsors?limit=200&q=${q}`,
  fund: (q) => `/book/records/fund?limit=2000&q=${q}`,
  company: (q) => `/book/records/company?limit=2000&q=${q}`,
  contact: (q) => `/book/records/contact?limit=2000&q=${q}`,
  deal: (q) => `/opportunities?limit=200&q=${q}`,
  notice: (q) => `/capital-notices?limit=200&q=${q}`,
  document: (q) => `/documents?limit=200&q=${q}`,
};

describe('how many there are', () => {
  it.each(['deal.one', 'ops.one', 'audit.one', 'viewer.one'])(
    'says for %s of every kind what the list of that kind shows them',
    async (who) => {
      const vehicle = h.dataset.vehicles[1]?.name ?? '';
      let compared = 0;
      for (const words of ['beach', 'inv', 'fund ii', 'quarterly', vehicle, 'a', 'zzqx']) {
        const answer = await search(who, words);
        for (const [kind, pathOf] of Object.entries(LISTS)) {
          const res = await get(who, pathOf(encodeURIComponent(words)));
          const found = groupOf(answer, kind as SearchKind);
          if (res.status === 403) {
            // The records of a kind have no page for this role, and its people are not named to it.
            expect(['fund', 'company', 'contact']).toContain(kind);
            continue;
          }
          expect(res.status, `${kind} ${words}`).toBe(200);
          const rows = (res.body as { items: { id: string }[] }).items;
          expect(found.total, `${who}: ${kind} for "${words}"`).toBe(rows.length);
          expect(found.items).toHaveLength(Math.min(rows.length, SEARCH_SHOWN));
          const ids = new Set(rows.map((row) => row.id));
          for (const item of found.items) expect(ids.has(item.id)).toBe(true);
          compared += rows.length;
        }
      }
      expect(compared).toBeGreaterThan(100);
    },
    120_000,
  );

  it('leaves out a kind with nothing to show', async () => {
    expect((await search('deal.one', 'zzqx')).groups).toEqual([]);
  });
});

describe('the two places the word rule is written', () => {
  it('finds the same names in the database as in the page that shows the demo', async () => {
    const names: (string | null)[][] = [
      ["Trial O'Hara & Sons (Holdings), Inc.", 'INV-0012'],
      ['Example Growth Partners III, L.P.', null],
      ['Sample_Beach_Co-Invest_I.pdf', 'Quarterly report: 30 June 2025'],
      ['Épicéa Prés “Trial” Nº 5', ''],
      ['100% Cedar\\Birch [A/B]', 'cedar@example.test'],
      ['Société Weiß & Sønner', 'Exemple Łódź: Æsir, Þing, Đorđe, Işık'],
      ['Socie\u0301te\u0301 \ufb01nale'],
      [null, null],
    ];
    const searches = [
      ...['ohara', "o'hara", 'hara sons', 'INV 12', 'inv-0012', '0012', '012', 'gro par', 'wth'],
      ...[
        'iii',
        'l.p.',
        'LP',
        'beach_co',
        'invest i',
        'pdf',
        'june 30',
        'épi',
        'ÉPI',
        'prés trial',
        'pres',
        'societe',
        'SOCIÉTÉ',
        'socie\u0301te\u0301',
        'societa',
        'weiss',
        'weiß sonner',
        'lodz',
        'aesir thing',
        'dorde isik',
        'finale',
        '\u0301',
      ],
      ...[
        'trial',
        '”trial“',
        '%',
        '100%',
        '_',
        '\\',
        '\\birch',
        '[a',
        'a/b',
        'example test',
        '  ',
        "'",
      ],
    ];
    const held = names.map((of) => searches.filter((search) => namesHold(of, search)));
    const inDatabase: string[][] = [];
    for (const of of names) {
      const found: string[] = [];
      for (const search of searches) {
        const { rows } = await h.runtime.db.db.execute(
          sql`select ${heldInDatabase(
            of.map((name) => sql`${name}::text`),
            search,
          )} as held`,
        );
        if (rows[0]?.held === true) found.push(search);
      }
      inDatabase.push(found);
    }
    expect(inDatabase).toEqual(held);
    expect(held.map((of) => of.length > 0)).toEqual([
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      false,
    ]);
  });
});

describe('the page a word stands on', () => {
  it.each(['Cedar', 'Čédar', 'C\u030ce\u0301dar'])(
    'is the one of %s, whatever the letters before it are written with',
    async (word) => {
      // On its first page letters that are shorter and longer once they are read without accents.
      const text = `\fSocie\u0301te\u0301 ${'e\u0301'.repeat(40)} ${'ß'.repeat(10)}\f${word} works`;
      const { rows } = await h.runtime.db.db.execute<{ before: string }>(
        sql`select ${textUpTo(sql`${text}::text`, [sql`'Paper'`], 'cedar')} as before`,
      );
      expect(rows[0]?.before.split('\f')).toEqual(['', expect.any(String), 'c']);
    },
  );
});

describe('what stands behind a wall', () => {
  /** What names the walled deal and nothing else on record. */
  const hiddenWords = (): string[] => {
    const { company, investment } = companyOf(h.dataset.scenarios.walled_deal?.[0]);
    const called = h.dataset.portfolioCompanies.filter((c) => namesHold([c.name], company.name));
    expect(called.map((c) => c.id)).toEqual([company.id]);
    return [company.name, investment.investmentNumber];
  };
  const member = (): string => {
    const wall = h.dataset.walls[0];
    const user = h.dataset.users.find(
      (u) => wall?.memberUserIds.includes(u.id) && u.roles.includes('deal_team'),
    );
    if (user === undefined) throw new Error('nobody of the deal team is inside the wall');
    return user.externalId;
  };

  it('is found by a person inside it', async () => {
    const walled = h.dataset.scenarios.walled_deal?.[0];
    for (const words of hiddenWords()) {
      const answer = await search(member(), words);
      expect(groupOf(answer, 'investment').items.map((i) => i.id)).toContain(walled);
    }
  });

  it.each(['viewer.one', 'ops.one', 'ir.one'])(
    'answers %s as if no such record were on file',
    async (who) => {
      const none = (await search(who, 'zzqx')).groups;
      for (const words of hiddenWords())
        expect((await search(who, words)).groups, words).toEqual(none);
    },
  );

  it('keeps what was written about it, and what comes next, behind the same wall', async () => {
    const walled = h.dataset.scenarios.walled_deal?.[0] ?? '';
    const said = { note: 'The quillsedge price holds for a week.', title: 'Answer on quillsedge' };
    await write(member(), `investments/${walled}`, said);
    expect(kindsOf(await search(member(), 'quillsedge'))).toEqual(['note', 'step']);
    const [name = ''] = hiddenWords();
    for (const who of ['ops.one', 'audit.one'])
      for (const words of ['quillsedge', `${name} quillsedge`])
        expect((await search(who, words)).groups, `${who} ${words}`).toEqual([]);
  });

  it('keeps the tasks about it behind the same wall, in what is found and in how many there are', async () => {
    const walled = h.dataset.scenarios.walled_deal?.[0] ?? '';
    const title = 'Quillmarsh: ask for the budget';
    const plain = await giveTask('deal.one', { title });
    const inside = await giveTask(member(), {
      title,
      about: { entity: 'core.investment', id: walled },
    });
    const seen = groupOf(await search(member(), 'quillmarsh'), 'task');
    expect(seen.items.map(({ id }) => id).sort()).toEqual([plain.id, inside.id].sort());
    expect(seen.total).toBe(2);
    for (const who of ['ops.one', 'audit.one', 'viewer.one']) {
      const found = groupOf(await search(who, 'quillmarsh'), 'task');
      expect([found.total, ...found.items.map(({ id }) => id)], who).toEqual([1, plain.id]);
    }
  });

  it('asks the database the same questions whatever is found or hidden', async () => {
    /** The database of a test, as far as this test looks into it. */
    interface Asking {
      query: (text: string, ...rest: unknown[]) => unknown;
    }
    interface Database {
      transaction: (work: (tx: Asking) => Promise<unknown>) => Promise<unknown>;
    }
    const { $client: database } = h.runtime.db.db as unknown as { $client: Database };
    const run = database.transaction.bind(database);
    let asked: string[] = [];
    const spy = vi.spyOn(database, 'transaction').mockImplementation((work) =>
      run((tx) =>
        work({
          ...tx,
          query: (text, ...rest) => {
            asked.push(text);
            return tx.query(text, ...rest);
          },
        }),
      ),
    );
    const questionsFor = async (who: string, words: string): Promise<string[]> => {
      asked = [];
      await search(who, words);
      return asked;
    };
    const [hidden = ''] = hiddenWords();
    const asMany = (words: string[]): string => words.slice(0, hidden.split(' ').length).join(' ');
    for (const who of ['viewer.one', 'ops.one']) {
      const nowhere = await questionsFor(who, asMany(['zzqx', 'zzqy', 'zzqz', 'zzqa', 'zzqb']));
      expect(nowhere.length).toBeGreaterThan(5);
      expect(await questionsFor(who, hidden)).toEqual(nowhere);
      expect(await questionsFor(who, asMany(['a', 'b', 'c', 'd', 'e']))).toEqual(nowhere);
    }
    spy.mockRestore();
  });
});

describe('what cannot be asked', () => {
  it.each(['/search', '/search?q=', `/search?q=${'a'.repeat(201)}`, '/search?q=a&kind=client'])(
    'refuses %s with the reason',
    async (path) => {
      const { body } = await get('deal.one', path).expect(400);
      expect(body).toMatchObject({
        type: 'https://portfolio-beach.example/problems/validation',
        status: 400,
      });
    },
  );

  it('finds nothing for signs alone', async () => {
    expect((await search('deal.one', '&%_')).groups).toEqual([]);
  });

  it('needs a person who is signed in', async () => {
    await h.http().get('/api/v1/search?q=beach').expect(401);
  });
});
