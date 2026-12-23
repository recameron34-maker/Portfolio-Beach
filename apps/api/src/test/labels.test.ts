import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AdapterError } from '@pb/adapters';
import {
  auditPage,
  bookFile,
  bookPages,
  bookReading,
  labelsOfFile,
  papersByManager,
  rememberedLabel,
  workPage,
} from '@pb/contracts';
import type {
  BookFile,
  BookPointed,
  BookReading,
  BookSheetChoice,
  LabelCommandBody,
  LabelsOfFile,
  PapersByManager,
  RememberedLabel,
  WorkLine,
} from '@pb/contracts';
import { writePdf } from '@pb/pdf';
import {
  CLIENT,
  CLIENT_FUND,
  CO_INVEST,
  FUND_FOUR,
  PROGRAM,
  bookAs,
  countOf,
  eventsOf,
  papersReader,
  problemsOf,
  smallBook,
  takeAndApprove,
} from './book-kit.js';
import type { GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * What a person gave by hand is read by its label next time (docs/18 section 29, decision 0041
 * D41): it is tried on the papers of the manager that are on record, waits for an approver, is
 * read by from then on, and is out of use as soon as somebody says so. A label that would read a
 * paper on record otherwise than it was approved is refused with that paper named, and a paper
 * behind a wall is counted and not named (SEC-5.3).
 */

let h: Harness;
const INSIDER = 'ops.inside';
const INSIDER_ID = randomUUID();
/** Whoever loads the book and approves it alone, as the first person of a team does. */
const BOTH = 'ops.both';
const CEDAR = 'Trial Cedar Holdings';
const WILLOW = 'Trial Willow Works';
const GROWTH = 'Example Growth Partners';

const willow: GivenRow = {
  kind: 'holding',
  values: {
    investmentNumber: 'SB-006',
    company: WILLOW,
    vehicle: CO_INVEST,
    sponsor: GROWTH,
    dealType: 'deal_type.co_invest_equity',
    entryDate: '2022-09-30',
    asOf: '2025-03-31',
    cost: '7000000.00',
  },
};

beforeAll(async () => {
  h = await startHarness({
    emptyBook: true,
    bookReader: papersReader,
    extraUsers: () =>
      [
        { id: INSIDER_ID, externalId: INSIDER, roles: ['operations' as const] },
        {
          id: randomUUID(),
          externalId: BOTH,
          roles: ['operations' as const, 'approver' as const],
        },
      ].map((person) => ({
        ...person,
        displayName: `Test ${person.externalId}`,
        email: `${person.externalId}@portfolio-beach.example`,
        clientIds: [],
      })),
  });
  await takeAndApprove(bookAs(h, INSIDER), [...smallBook, willow]);
}, 120_000);
afterAll(() => h.close());
afterEach(() => {
  vi.restoreAllMocks();
});

type Line = readonly [string, string?];
/** A made-up paper of one page: a label with its figure to the right on each line. */
const paper = (lines: readonly Line[]): Uint8Array =>
  writePdf({
    pages: [
      {
        items: lines.flatMap((columns, line) =>
          columns.flatMap((text, column) =>
            text === undefined
              ? []
              : [
                  {
                    kind: 'text' as const,
                    text,
                    x: 72 + column * 300,
                    y: 720 - line * 18,
                    size: 10,
                    font: 'Helvetica' as const,
                  },
                ],
          ),
        ),
      },
    ],
  });
const statement = (asOf: string, lines: readonly Line[], fund = FUND_FOUR, investor = PROGRAM) =>
  paper([
    [fund],
    ['Capital Account Statement'],
    [`As of ${asOf}`],
    [`Investor: ${investor}`],
    ...lines,
  ]);
const report = (company: string, quarterEnd: string, lines: readonly Line[]) =>
  paper([
    [company],
    ['Quarterly Report'],
    [`Quarter ended ${quarterEnd}`],
    ['($ in millions)'],
    ...lines,
  ]);

const post = (who: string, path: string, body: object) =>
  h
    .http()
    .post(`/api/v1/${path}`)
    .set('authorization', h.as(who))
    .set('idempotency-key', randomUUID())
    .send(body);
const get = (who: string, path: string) =>
  h.http().get(`/api/v1/${path}`).set('authorization', h.as(who));
const base64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64');

interface Given {
  /** The fields a person presses on the page, by the words that stand there. */
  press?: Record<string, string>;
  /** What a person types. */
  type?: Record<string, string>;
  who?: string;
}
/** What a person presses for a field: the first piece on the page as it is drawn with these words. */
async function pressed(upload: object, field: string, words: string): Promise<BookPointed> {
  const { pages } = bookPages.parse(
    (await post(BOTH, 'book/pages', { ...upload, from: 1 }).expect(200)).body,
  );
  const piece = pages[0]?.pieces.find(({ text }) => text === words);
  if (piece === undefined) throw new Error(`no "${words}" on the page as it is drawn`);
  return { field, page: 1, pieces: [{ left: piece.left, up: piece.up, words }] };
}
async function add(name: string, bytes: Uint8Array, given: Given = {}): Promise<BookFile> {
  const { press = {}, type = {}, who = BOTH } = given;
  const upload = { fileName: `${name}.pdf`, contentBase64: base64(bytes) };
  const pointed: BookPointed[] = [];
  for (const [field, words] of Object.entries(press))
    pointed.push(await pressed(upload, field, words));
  const said: BookSheetChoice = { sheet: name, use: true, fixed: type, pointed };
  const res = await post(who, 'book/files', { ...upload, choices: { sheets: [said] } });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return bookFile.parse(res.body);
}
/** A paper taken in and approved, as whoever loads the book alone does. */
async function onRecord(name: string, bytes: Uint8Array, given: Given = {}): Promise<BookFile> {
  const staged = await add(name, bytes, given);
  expect(problemsOf(staged.rows)).toEqual([]);
  return bookAs(h, given.who ?? BOTH).command(staged.id, { command: 'approve' });
}
const read = async (name: string, bytes: Uint8Array): Promise<BookReading> =>
  bookReading.parse(
    (
      await post('ops.one', 'book/readings', {
        fileName: `${name}.pdf`,
        contentBase64: base64(bytes),
      }).expect(200)
    ).body,
  );
const rowOf = ({ rows }: Pick<BookFile, 'rows'>): string => rows[0]?.id ?? '';

const labelsOf = async (who: string, file: BookFile): Promise<LabelsOfFile> =>
  labelsOfFile.parse((await get(who, `book/files/${file.id}/labels`).expect(200)).body);
const propose = (who: string, file: BookFile, field: string, rowId = rowOf(file)) =>
  post(who, `book/files/${file.id}/labels`, { rowId, field });
const proposed = async (
  file: BookFile,
  field: string,
  who = 'ops.one',
): Promise<RememberedLabel> => {
  const res = await propose(who, file, field);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return rememberedLabel.parse(res.body);
};
const why = async (who: string, file: BookFile, field: string): Promise<string> => {
  const res = await propose(who, file, field).expect(422);
  return (res.body as { detail: string }).detail;
};
const command = (who: string, { id, rowVersion }: RememberedLabel, body: LabelCommandBody) =>
  post(who, `remembered-labels/${id}/commands`, body).set('if-match', `"${rowVersion}"`);
const moved = async (
  who: string,
  label: RememberedLabel,
  body: LabelCommandBody,
): Promise<RememberedLabel> => {
  const res = await command(who, label, body);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return rememberedLabel.parse(res.body);
};
/** Taken out of use, with what it is out of use for. */
const OFF: LabelCommandBody = { command: 'switch_off', reason: 'It is being looked at again' };
const everything = async (who: string): Promise<PapersByManager> =>
  papersByManager.parse((await get(who, 'data/labels').expect(200)).body);

const query = <T extends object = Record<string, unknown>>(text: string, values: unknown[] = []) =>
  h.runtime.db.query<T>(text, values);
const idOf = async (number: string): Promise<string> =>
  (
    await query<{ id: string }>('select id from core.investment where investment_number = $1', [
      number,
    ])
  )[0]?.id ?? '';
async function wall(name: string, entity: string, id: string): Promise<void> {
  const wallId = randomUUID();
  await query('insert into core.wall (id, name) values ($1, $2)', [wallId, name]);
  await query('insert into core.wall_member (wall_id, user_id) values ($1, $2)', [
    wallId,
    INSIDER_ID,
  ]);
  await query('insert into core.walled_record (wall_id, entity, entity_id) values ($1, $2, $3)', [
    wallId,
    entity,
    id,
  ]);
}

/** A statement whose closing balance stands under words of the manager's own. */
const ownWords = (asOf: string, opening: string, gain: string, closing: string): Uint8Array =>
  statement(asOf, [
    ['Beginning balance', `$ ${opening}`],
    ['Net gain', gain],
    ['Your interest stands at', `$ ${closing}`],
  ]);

describe('the label of a figure that was given by hand', () => {
  const FIRST = ownWords('March 31, 2025', '1,000,000', '86,000', '1,086,000');
  const NEXT = ownWords('June 30, 2025', '1,086,000', '14,000', '1,100,000');
  let file: BookFile;
  let label: RememberedLabel;

  beforeAll(async () => {
    // The year end before, in words every list has.
    await onRecord(
      'Growth IV year end',
      statement('December 31, 2024', [
        ['Beginning balance', '$ 900,000'],
        ['Net gain', '100,000'],
        ['Ending balance', '$ 1,000,000'],
      ]),
    );
    file = await onRecord('Growth IV March', FIRST, {
      press: { value: '$ 1,086,000' },
      // What a person says of a statement is no figure of it.
      type: { note: 'Sent again with the audit' },
    });
  });

  it('is offered to be remembered once the row is on record, for the manager of the fund', async () => {
    expect(await labelsOf('ops.one', file)).toEqual({
      items: [
        {
          rowId: rowOf(file),
          field: { key: 'value', label: 'Closing balance' },
          manager: { id: expect.any(String) as string, name: GROWTH },
          remembered: null,
        },
      ],
      kept: true,
    });
  });

  it('is tried on the papers of the manager and waits for an approver', async () => {
    label = await proposed(file, 'value');
    expect(label).toMatchObject({
      manager: { name: GROWTH },
      ...{ paperKind: 'capital_account', paper: 'Capital account statement' },
      ...{ label: 'Your interest stands at', state: 'proposed' },
      field: { key: 'value', label: 'Closing balance' },
      seenOn: { documentId: file.documentId, title: 'Growth IV March', page: 1 },
      trial: { tried: 2, silent: 1, right: 1, same: 0, more: [], unread: 0, beyond: 0 },
      ...{ decidedBy: null, decidedAt: null },
    });
    expect((await labelsOf('ops.one', file)).items[0]?.remembered).toEqual(label);
    // Nothing is read by it yet.
    expect((await read('Growth IV June', NEXT)).rows[0]?.values.value ?? null).toBeNull();
  });

  it('is on the list of an approver until it is in use, and of nobody it is not for', async () => {
    const waiting = async (who: string): Promise<WorkLine[]> =>
      workPage
        .parse((await get(who, 'work?who=everyone').expect(200)).body)
        .lines.filter(({ kind }) => kind === 'label');
    expect(await waiting('head.one')).toMatchObject([
      {
        ...{ id: label.id, step: 'approve_label', mine: 'role', due: null },
        about: { entity: 'core.sponsor', name: GROWTH },
        facts: { text: 'Your interest stands at', count: 2 },
        with: { person: null, roles: ['approver'] },
      },
    ]);
    // Whoever reads the labels sees that it waits, and for whom.
    expect((await waiting('ops.one'))[0]?.mine).toBeNull();
    expect(await waiting('viewer.one')).toEqual([]);
  });

  it('reads the next paper once an approver has put it in use, and the paper says so', async () => {
    await command('ops.one', label, { command: 'approve' }).expect(403);
    label = await moved('head.one', label, { command: 'approve' });
    expect(label).toMatchObject({
      state: 'in_use',
      decidedBy: { name: expect.any(String) as string },
      trial: { tried: 2, right: 1 },
    });
    const { rows, sheets } = await read('Growth IV June', NEXT);
    expect(rows[0]?.values.value).toBe('1100000.00');
    expect(sheets[0]?.findings.map(({ message }) => message)).toContainEqual(
      expect.stringMatching(
        /^"Your interest stands at" is read as ".+" here, as it was remembered/,
      ),
    );
    // The statement of another manager has the same words, and nobody said what they mean there.
    const theirs = statement(
      'June 30, 2025',
      [
        ['Beginning balance', '$ 500,000'],
        ['Your interest stands at', '$ 510,000'],
      ],
      'Sample Harvest Fund II',
      CLIENT,
    );
    expect((await read('Harvest June', theirs)).rows[0]?.values.value ?? null).toBeNull();
  });

  it('is out of use as soon as anybody says so, and comes back by an approver alone', async () => {
    label = await moved('ops.one', label, {
      command: 'switch_off',
      reason: 'The words mean something else from July on',
    });
    expect(label).toMatchObject({
      state: 'off',
      decisionReason: 'The words mean something else from July on',
    });
    expect((await read('Growth IV June', NEXT)).rows[0]?.values.value ?? null).toBeNull();
    await command('ops.one', label, { command: 'switch_on' }).expect(403);
    label = await moved('head.one', label, { command: 'switch_on' });
    expect((await read('Growth IV June', NEXT)).rows[0]?.values.value).toBe('1100000.00');
  });

  it('moves by its table alone, from the state it was looked at in', async () => {
    for (const body of ['approve', 'turn_down', 'switch_on'] as const) {
      const res = await command('head.one', label, { command: body }).expect(409);
      expect(res.body).toMatchObject({
        type: expect.stringMatching(/workflow-transition$/) as string,
        detail: `remembered_label: ${body} is not allowed from in_use`,
      });
    }
    await command('head.one', { ...label, rowVersion: 1 }, OFF).expect(412);
    await command('viewer.one', label, OFF).expect(403);
    await command('audit.one', label, OFF).expect(403);
    await command('head.one', { ...label, id: randomUUID() }, OFF).expect(404);
  });

  it('is there once: the same words for the same manager are not remembered twice', async () => {
    // Switched off, so that the next paper is given by hand again, and on again beside another.
    const off = await moved('ops.one', label, OFF);
    const next = await onRecord('Growth IV June', NEXT, { press: { value: '$ 1,100,000' } });
    const second = await proposed(next, 'value');
    expect(second.trial).toMatchObject({ tried: 3, right: 2, silent: 1 });
    const again = await propose('ops.one', next, 'value').expect(409);
    expect(again.body).toMatchObject({
      detail: `"Your interest stands at" is remembered for the papers of ${GROWTH} already, or waits for an approver.`,
    });
    await command('head.one', off, { command: 'switch_on' }).expect(409);
    const down = await moved('ops.one', second, { command: 'turn_down' });
    expect(down.state).toBe('off');
    label = await moved('head.one', off, { command: 'switch_on' });
    expect(label.trial).toMatchObject({ tried: 3, right: 2, silent: 1 });
  });

  it('is turned down by an approver, or by whoever proposed it and nobody else', async () => {
    const third = await onRecord(
      'Growth IV September',
      statement('September 30, 2025', [
        ['Beginning balance', '$ 1,100,000'],
        ['Net gain', '20,000'],
        ['Your interest stands at', '$ 1,120,000'],
        ['Still to be asked for', '$ 4,000,000'],
      ]),
      { press: { unfunded: '$ 4,000,000' } },
    );
    const waiting = await proposed(third, 'unfunded', 'deal.one');
    for (const other of ['deal.two', 'ops.one']) {
      const res = await command(other, waiting, { command: 'turn_down' }).expect(422);
      expect(res.body).toMatchObject({
        detail: expect.stringContaining('only whoever proposed a label takes it back') as string,
      });
    }
    const silent = await command('head.one', waiting, { command: 'turn_down' }).expect(422);
    expect(silent.body).toMatchObject({
      detail: expect.stringContaining('a reason is required') as string,
    });
    expect(
      (
        await moved('head.one', waiting, {
          command: 'turn_down',
          reason: 'It is for one year alone',
        })
      ).state,
    ).toBe('off');
    const own = await proposed(third, 'unfunded', 'deal.one');
    expect((await moved('deal.one', own, { command: 'turn_down' })).state).toBe('off');
  });

  it('is on the trail with what came of it, and never with its words', async () => {
    const events = await eventsOf(h, label.id);
    expect(events.map(({ action }) => action)).toEqual([
      'label.propose',
      'label.approve',
      'label.switch_off',
      'label.switch_on',
      'label.switch_off',
      'label.switch_on',
    ]);
    expect(events[1]).toMatchObject({
      entity: 'doc.remembered_label',
      details: {
        ...{ paper: 'Capital account statement', field: 'value' },
        trial: { tried: 2, right: 1, silent: 1, same: 0, more: 0, unread: 0, beyond: 0 },
        state: { before: 'proposed', after: 'in_use' },
      },
    });
    expect(events[2]?.reason).toBe('The words mean something else from July on');
    expect(JSON.stringify(events.map(({ details }) => details))).not.toContain('interest');
    const { items } = auditPage.parse(
      (await get('audit.one', `audit/events?entityId=${label.id}&limit=1`).expect(200)).body,
    );
    expect(items[0]?.record?.name).toBe(`"Your interest stands at" for ${GROWTH}`);
  });
});

describe('a label that is not remembered', () => {
  const FUND = 'Example Cedar Buyout II';
  const MANAGER = 'Example Cedar Capital';
  beforeAll(async () => {
    await takeAndApprove(bookAs(h, BOTH), [
      {
        kind: 'commitment',
        values: {
          ...{ vehicle: PROGRAM, fund: FUND, sponsor: MANAGER },
          ...{ committed: '20000000.00', commitmentDate: '2023-01-15' },
        },
      },
    ]);
  });
  const theirs = (asOf: string, lines: readonly Line[]) => statement(asOf, lines, FUND);

  it('would read a paper on record otherwise than it was approved: that paper is named', async () => {
    // A year before, the same words stood over what was sent in the year.
    await onRecord(
      'Cedar II March 2024',
      theirs('March 31, 2024', [
        ['Money sent in', '2,250,000'],
        ['Drawn from you, less what came back', '14,750,000'],
        ['Ending balance', '$ 17,000,000'],
      ]),
      { press: { paidIn: '14,750,000' } },
    );
    const later = await onRecord(
      'Cedar II March 2025',
      theirs('March 31, 2025', [
        ['Money sent in', '15,900,000'],
        ['Ending balance', '$ 18,400,000'],
      ]),
      { press: { paidIn: '15,900,000' } },
    );
    expect(await why('ops.one', later, 'paidIn')).toBe(
      '"Money sent in" is not remembered: a paper on record would be read otherwise than it was approved. In Cedar II March 2024.pdf, page 1, "Contributions to date" was approved as 14,750,000 and would be read as 2,250,000.',
    );
    expect(await countOf(h, 'doc.remembered_label')).toBe(4);
    expect((await labelsOf('ops.one', later)).items[0]?.remembered).toBeNull();
  });

  it('is for something the reader finds by itself, or that is not on record yet', async () => {
    const staged = await add(
      'Cedar II June 2025',
      theirs('June 30, 2025', [
        ['Ending balance', '$ 18,900,000'],
        ['What we may still ask for', '4,100,000'],
      ]),
      { press: { unfunded: '4,100,000' } },
    );
    expect(await labelsOf('ops.one', staged)).toEqual({ items: [], kept: false });
    const waiting = await propose('ops.one', staged, 'unfunded').expect(404);
    expect(waiting.body).toMatchObject({
      detail:
        'No such row of a paper is on record. A label is remembered once its figure is approved.',
    });
    await bookAs(h, BOTH).command(staged.id, { command: 'approve' });
    expect(await why('ops.one', staged, 'value')).toBe(
      'Nobody gave this by hand: it is read here by itself.',
    );
    await propose('ops.one', staged, 'unfunded', randomUUID()).expect(404);
    await propose('viewer.one', staged, 'unfunded').expect(403);
    await propose('head.one', staged, 'unfunded').expect(403);
    await propose('ops.one', { ...staged, id: randomUUID() }, 'unfunded').expect(404);
  });

  it('is of a paper that is not kept: the account of a client alone', async () => {
    const own = await onRecord(
      'Harvest II March',
      statement(
        'March 31, 2025',
        [
          ['Beginning balance', '$ 1,000,000'],
          ['Your interest stands at', '$ 1,040,000'],
        ],
        CLIENT_FUND,
        CLIENT,
      ),
      { press: { value: '$ 1,040,000' } },
    );
    expect(await labelsOf('ops.one', own)).toMatchObject({
      items: [{ field: { key: 'value' }, remembered: null }],
      kept: false,
    });
    expect(await why('ops.one', own, 'value')).toBe(
      'This paper is not kept, so it cannot be read again and nothing is remembered from it.',
    );
  });

  it('is of a figure no words of the paper tell from the others', async () => {
    const same = await onRecord(
      'Cedar II September 2025',
      theirs('September 30, 2025', [
        ['Ending balance', '$ 19,300,000'],
        ['Position with us', '16,100,000'],
        ['Position with us', '3,900,000'],
      ]),
      { press: { unfunded: '3,900,000' }, type: { recallable: '1,200,000' } },
    );
    expect(await why('ops.one', same, 'unfunded')).toBe(
      'What stands beside it, "Position with us", does not tell it from the other figures of the paper. It has to be given by hand again.',
    );
    expect(await why('ops.one', same, 'recallable')).toBe(
      'It does not stand on the paper as it was typed, so no words there say what it is.',
    );
  });

  it('is of the name by which the manager itself is known, where nothing else says whose paper it is', async () => {
    const bytes = paper([
      ['Capital Account Statement'],
      ['As of December 31, 2025'],
      [`Investor: ${PROGRAM}`],
      ['Ending balance', '$ 19,900,000'],
      ['Pool of money', FUND],
    ]);
    const nameless = await onRecord('Cedar II December 2025', bytes, { press: { fund: FUND } });
    expect(await why('ops.one', nameless, 'fund')).toBe(
      'Nothing else on the paper says whose it is, so a label for this name would never be looked for. It has to be given by hand again.',
    );
  });
});

describe('a label that waits while papers are added', () => {
  const FUND = 'Trial Birch Growth V';
  beforeAll(async () => {
    await takeAndApprove(bookAs(h, BOTH), [
      {
        kind: 'commitment',
        values: {
          ...{ vehicle: PROGRAM, fund: FUND, sponsor: 'Trial Birch Partners' },
          ...{ committed: '15000000.00', commitmentDate: '2023-04-20' },
        },
      },
    ]);
  });
  const theirs = (asOf: string, lines: readonly Line[]) => statement(asOf, lines, FUND);

  it('is tried once more before it is in use, and the paper that came since is named', async () => {
    const first = await onRecord(
      'Birch V March',
      theirs('March 31, 2025', [
        ['Ending balance', '$ 9,100,000'],
        ['Room left for calls', '2,900,000'],
      ]),
      { press: { unfunded: '2,900,000' } },
    );
    const waiting = await proposed(first, 'unfunded');
    // A quarter later the same words stand over what the whole fund has left.
    await onRecord(
      'Birch V June',
      theirs('June 30, 2025', [
        ['Ending balance', '$ 9,900,000'],
        ['Room left for calls', '61,000,000'],
        ['Of which yours', '2,100,000'],
      ]),
      { press: { unfunded: '2,100,000' } },
    );
    const refusal = await command('head.one', waiting, { command: 'approve' }).expect(422);
    expect(refusal.body).toMatchObject({
      detail:
        '"Room left for calls" cannot be put in use: a paper on record would be read otherwise than it was approved. In Birch V June.pdf, page 1, "Unfunded" was approved as 2,100,000 and would be read as 61,000,000.',
    });
    expect((await labelsOf('ops.one', first)).items[0]?.remembered?.state).toBe('proposed');
    // One that was turned down comes back by the same door, and is held to the same papers.
    const down = await moved('ops.one', waiting, { command: 'turn_down' });
    await command('head.one', down, { command: 'switch_on' }).expect(422);
  });
});

describe('the papers of a manager when a label is tried', () => {
  const growth = async (): Promise<string> =>
    (await query<{ id: string }>('select id from core.sponsor where name = $1', [GROWTH]))[0]?.id ??
    '';
  const surplus = (company: string, quarterEnd: string, more: readonly Line[] = []) =>
    report(company, quarterEnd, [
      ['Revenue LTM', '212.0'],
      ['Cash trading surplus', '41.2'],
      ['Net debt', '121.5'],
      ['Enterprise value', '505.0'],
      ...more,
    ]);

  it('are asked of their store, and a store that does not answer says so', async () => {
    const file = await onRecord('Cedar March', surplus(CEDAR, 'March 31, 2025'), {
      press: { ebitdaLtm: '41.2' },
      who: INSIDER,
    });
    const before = await countOf(h, 'doc.remembered_label');
    const store = vi.spyOn(h.runtime.adapters.documents, 'read');
    const words = 'The kept papers cannot be reached. Try again in a minute.';
    store.mockRejectedValue(new AdapterError(words, 'unreachable', 'documents.kept_files'));
    const res = await propose('ops.one', file, 'ebitdaLtm').expect(503);
    expect(res.body).toMatchObject({ detail: words });
    expect(await countOf(h, 'doc.remembered_label')).toBe(before);
  });

  it('are counted when they are behind a wall, and not named to whoever may not open them', async () => {
    await wall('Project Reed', 'investment', await idOf('SB-001'));
    // The company behind the wall had the same words for something else in a year before.
    await onRecord(
      'Cedar behind the wall',
      surplus(CEDAR, 'December 31, 2024', [['EBITDA as we run it', '39.8']]),
      { press: { ebitdaLtm: '39.8' }, who: INSIDER },
    );
    const open = await onRecord('Willow March', surplus(WILLOW, 'March 31, 2025'), {
      press: { ebitdaLtm: '41.2' },
      type: { vehicle: CO_INVEST },
    });
    // No label tells which of our vehicles holds a company, so none is offered for it.
    expect((await labelsOf('ops.one', open)).items.map(({ field }) => field.key)).toEqual([
      'ebitdaLtm',
    ]);
    expect(await why('ops.one', open, 'ebitdaLtm')).toBe(
      '"Cash trading surplus" is not remembered: 1 paper of this manager that you may not open would be read otherwise than it was approved.',
    );
    expect(await why(INSIDER, open, 'ebitdaLtm')).toContain('In Cedar behind the wall.pdf, page 1');
  });

  it('are left out of what a person outside the wall of their manager is shown', async () => {
    const [label] = (await everything('head.one')).labels;
    expect(label).toMatchObject({ manager: { name: GROWTH }, state: 'in_use' });
    if (label === undefined) return;
    await wall('Project Marram', 'sponsor', await growth());
    const outside = await everything('head.one');
    expect(outside.labels.map(({ manager }) => manager.name)).toEqual(['Trial Birch Partners']);
    expect(outside.papers.map(({ manager }) => manager.name)).not.toContain(GROWTH);
    await command('head.one', label, OFF).expect(404);
    expect((await everything(INSIDER)).labels.map(({ id }) => id)).toContain(label.id);
    // It reads for the people inside alone.
    const next = ownWords('December 31, 2025', '1,120,000', '30,000', '1,150,000');
    expect((await read('Growth IV December', next)).rows[0]?.values.value ?? null).toBeNull();
    const inside = await post(INSIDER, 'book/readings', {
      fileName: 'Growth IV December.pdf',
      contentBase64: base64(next),
    }).expect(200);
    expect(bookReading.parse(inside.body).rows[0]?.values.value).toBe('1150000.00');
  });
});

describe('the papers by manager', () => {
  it('say how much of them had to be given by hand, the most first', async () => {
    const { papers } = await everything(INSIDER);
    expect(papers.map(({ byHand }) => byHand)).toEqual(
      papers.map(({ byHand }) => byHand).toSorted((a, b) => b - a),
    );
    const growthStatements = papers.find(
      ({ manager, paperKind }) => manager.name === GROWTH && paperKind === 'capital_account',
    );
    expect(growthStatements).toMatchObject({
      ...{ paper: 'Capital account statement', papers: 4, byHand: 3 },
      fields: [
        { key: 'value', label: 'Closing balance', times: 2 },
        { key: 'unfunded', times: 1 },
      ],
    });
    expect(growthStatements?.figures).toBeGreaterThan(12);
  });

  it('are for the people who read the book', async () => {
    await get('viewer.one', 'data/labels').expect(403);
    await get('ir.one', 'data/labels').expect(403);
    expect((await everything('audit.one')).papers.length).toBeGreaterThan(0);
    expect((await everything('deal.one')).papers.length).toBeGreaterThan(0);
  });
});
