import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BookFile, OtherPaper } from '@pb/contracts';
import {
  FUND_FOUR,
  FUND_THREE,
  PROGRAM,
  bookAs,
  countOf,
  eventsOf,
  smallBook,
  takeAndApprove,
} from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';
import { callOf, paper, papersAndRows, papersAs, reportOf, statementOf } from './paper-kit.js';
import { differences, takeBackAs, takeItBack, wholeBook } from './take-back-kit.js';

/*
 * The same paper twice, and the paper that corrects another (decision 0041 D39): both are kept,
 * what changed is shown figure by figure, and the earlier one is marked as replaced by the
 * approval that puts the later one's figures in the place of its own. A person says it only where
 * the figures do not.
 */

let h: Harness;
const INSIDER = 'ops.inside';
const INSIDER_ID = randomUUID();
const FERN = 'Trial Fern Logistics';
const CEDAR = 'Trial Cedar Holdings';
const ACCOUNT = { fund: FUND_FOUR, investor: PROGRAM };

beforeAll(async () => {
  h = await startHarness({
    emptyBook: true,
    bookReader: papersAndRows,
    extraUsers: () => [
      {
        id: INSIDER_ID,
        externalId: INSIDER,
        displayName: 'Test inside',
        email: 'inside@portfolio-beach.example',
        roles: ['operations' as const],
        clientIds: [],
      },
    ],
  });
  await takeAndApprove(bookAs(h, INSIDER), smallBook);
}, 120_000);
afterAll(() => h.close());

const ops = () => papersAs(h, 'ops.one');
const head = () => papersAs(h, 'head.one');
/** Takes a paper in and has it approved by somebody who may put another figure over a locked one. */
const addAgain = async (fileName: string, bytes: Uint8Array): Promise<BookFile> => {
  const file = await ops().take(fileName, bytes);
  return bookAs(h, 'head.one').command(file.id, {
    command: 'approve',
    reason: 'The manager sent it again',
  });
};
/** What the page of one paper says of another, by its title. */
const beside = async (file: BookFile, title: string, who = 'head.one'): Promise<OtherPaper> => {
  const other = (await papersAs(h, who).others(file.documentId))[title];
  if (other === undefined) throw new Error(`its page does not name ${title}`);
  return other;
};
const nameOf = async (who: string): Promise<string | undefined> =>
  (
    await h.runtime.db.query<{ name: string }>(
      'select display_name as name from core.app_user where external_id = $1',
      [who],
    )
  )[0]?.name;
const pairs = () =>
  h.runtime.db.query<{ answer: string; by_rule: boolean }>(
    'select answer, by_rule from doc.paper_pair where taken_out_by is null',
  );

describe('a statement that comes again with a figure put right', () => {
  let first: BookFile;
  let again: BookFile;

  it('says on both papers, while it waits, what it would put in place of what', async () => {
    first = await ops().add(
      'IV March.pdf',
      statementOf({ ...ACCOUNT, asOf: 'March 31, 2025', value: 1_075_000, paidIn: 900_000 }),
    );
    again = await ops().take(
      'IV March corrected.pdf',
      statementOf({ ...ACCOUNT, asOf: 'March 31, 2025', value: 1_080_500, paidIn: 900_000 }),
    );
    const change = {
      kind: 'statement',
      field: 'value',
      earlier: '1075000.00',
      later: '1080500.00',
    };
    const said = {
      stands: 'waits',
      saidBy: null,
      saidAt: null,
      figures: { given: 2, again: 2, changed: 1 },
      changes: [change],
    };
    expect(await beside(again, 'IV March')).toMatchObject({
      ...said,
      id: first.documentId,
      isLater: false,
    });
    expect(await beside(first, 'IV March corrected')).toMatchObject({
      ...said,
      id: again.documentId,
      isLater: true,
    });
    expect((await head().open(first.documentId)).replacedById).toBeUndefined();
    expect(await pairs()).toEqual([]);
  });

  it('replaces the earlier one with the approval of its figures, and both are kept', async () => {
    const kept = await countOf(h, 'doc.document');
    await bookAs(h, 'head.one').command(again.id, {
      command: 'approve',
      reason: 'The manager sent it again',
    });
    expect(await countOf(h, 'doc.document')).toBe(kept);
    expect(await pairs()).toEqual([{ answer: 'replaces', by_rule: true }]);
    expect(await head().open(first.documentId)).toMatchObject({ replacedById: again.documentId });
    expect(await beside(first, 'IV March corrected')).toMatchObject({
      isLater: true,
      stands: 'replaced',
      saidBy: null,
      figures: { given: 2, again: 2, changed: 1 },
      changes: [{ field: 'value', earlier: '1075000.00', later: '1080500.00' }],
    });
    expect(await beside(again, 'IV March')).toMatchObject({ isLater: false, stands: 'replaced' });
    // The one that counts says nothing of itself, here or in the list.
    const listed = (await head().list()).map(({ title, replacedById }) => [title, replacedById]);
    expect(listed).toContainEqual(['IV March', again.documentId]);
    expect(listed).toContainEqual(['IV March corrected', undefined]);
  });

  it('is in the trail of the earlier paper, by whose approval and why', async () => {
    const event = (await eventsOf(h, first.documentId)).find(
      ({ action }) => action === 'document.replace',
    );
    expect(event).toMatchObject({
      reason: 'Every figure of this one is in the later paper, which changes or adds 1 figure',
      details: {
        replacedBy: { before: null, after: again.documentId },
        intakeFileId: again.id,
      },
    });
  });

  it('tells a reader of documents that it was replaced, and not by which figures', async () => {
    expect(await beside(first, 'IV March corrected', 'viewer.one')).toMatchObject({
      stands: 'replaced',
      figures: null,
      changes: [],
    });
  });

  it('says it once, however often the same paper is added', async () => {
    const [before] = [await countOf(h, 'doc.paper_pair')];
    await ops().take(
      'once more.pdf',
      statementOf({ ...ACCOUNT, asOf: 'March 31, 2025', value: 1_080_500, paidIn: 900_000 }),
    );
    expect(await countOf(h, 'doc.paper_pair')).toBe(before);
  });

  it('is replaced itself by the next one, which replaces the first one no more than once', async () => {
    const third = await addAgain(
      'IV March final.pdf',
      statementOf({ ...ACCOUNT, asOf: 'March 31, 2025', value: 1_081_000, paidIn: 900_000 }),
    );
    expect(await head().open(again.documentId)).toMatchObject({ replacedById: third.documentId });
    // The way leads on from the second one.
    expect(await head().open(first.documentId)).toMatchObject({ replacedById: again.documentId });
    expect(await head().open(third.documentId)).not.toHaveProperty('replacedById');
  });
});

describe('the same statement as another file', () => {
  it('gives the same figures, and neither replaces the other', async () => {
    const says = { ...ACCOUNT, asOf: 'June 30, 2025', value: 1_200_000, paidIn: 950_000 };
    const first = await ops().add('IV June.pdf', statementOf(says));
    const copy = await ops().take(
      'IV June printed.pdf',
      statementOf({ ...says, words: 'Printed again on request.' }),
    );
    expect(copy.rows.map(({ effect }) => effect)).toEqual(['unchanged']);
    expect(copy.documentId).not.toBe(first.documentId);
    const same = { figures: { given: 2, again: 2, changed: 0 }, changes: [] };
    expect(await beside(copy, 'IV June')).toMatchObject({ ...same, stands: 'waits' });
    await bookAs(h, 'ops.one').command(copy.id, { command: 'approve' });
    expect(await beside(copy, 'IV June')).toMatchObject({ ...same, stands: 'same' });
    expect(await beside(first, 'IV June printed')).toMatchObject({ ...same, stands: 'same' });
    expect(await head().open(first.documentId)).not.toHaveProperty('replacedById');
  });
});

describe('a workbook that is kept among the documents', () => {
  it('is about no account of its own, and no paper stands beside it', async () => {
    const asOf = { spoken: 'September 30, 2022', day: '2022-09-30' };
    const values = { fund: FUND_FOUR, vehicle: PROGRAM, asOf: asOf.day, currency: 'USD' };
    const accounts = Buffer.from(
      JSON.stringify({ rows: [{ kind: 'statement', values: { ...values, value: '3000000' } }] }),
    );
    const kept = await ops().keep('Accounts.csv', accounts);
    const book = await ops().add('Accounts.csv', accounts);
    expect(book.documentId).toBe(kept.id);
    const sent = await addAgain(
      'IV September 2022.pdf',
      statementOf({ ...ACCOUNT, asOf: asOf.spoken, value: 3_100_000 }),
    );
    expect(sent.rows.map(({ effect }) => effect)).toEqual(['changed']);
    expect(await head().others(sent.documentId)).toEqual({});
    expect(await head().others(kept.id)).toEqual({});
    expect(await head().open(kept.id)).not.toHaveProperty('replacedById');
  });
});

describe('a paper that gives only some of the figures again', () => {
  let first: BookFile;
  let short: BookFile;

  beforeAll(async () => {
    first = await ops().add(
      'IV September.pdf',
      statementOf({ ...ACCOUNT, asOf: 'September 30, 2024', value: 8_000_000, paidIn: 7_000_000 }),
    );
    short = await addAgain(
      'IV September letter.pdf',
      statementOf({ ...ACCOUNT, asOf: 'September 30, 2024', value: 8_100_000 }),
    );
  }, 60_000);

  it('does not replace the earlier one by itself', async () => {
    expect(await beside(short, 'IV September')).toMatchObject({
      isLater: false,
      stands: 'open',
      figures: { given: 2, again: 1, changed: 1 },
    });
    expect(await head().open(first.documentId)).not.toHaveProperty('replacedById');
  });

  it('is said to replace it, or that both count, by a person', async () => {
    const answer = await ops()
      .send(short.documentId, {
        command: 'compare',
        otherId: first.documentId ?? '',
        answer: 'replaces',
      })
      .expect(200);
    expect(answer.body).toMatchObject({
      otherPapers: [{ id: first.documentId, stands: 'replaced', isLater: false }],
    });
    expect(await beside(first, 'IV September letter')).toMatchObject({
      isLater: true,
      stands: 'replaced',
      saidBy: await nameOf('ops.one'),
    });
    expect(await head().open(first.documentId)).toMatchObject({ replacedById: short.documentId });
    // Said otherwise afterwards, from the page of the other one.
    await ops()
      .send(first.documentId, {
        command: 'compare',
        otherId: short.documentId ?? '',
        answer: 'beside',
      })
      .expect(200);
    expect(await beside(short, 'IV September')).toMatchObject({
      stands: 'beside',
      saidBy: await nameOf('ops.one'),
    });
    expect(await head().open(first.documentId)).not.toHaveProperty('replacedById');
    const trail = (await eventsOf(h, first.documentId)).map(({ action, details }) => [
      action,
      (details as { replacedBy?: unknown }).replacedBy,
    ]);
    expect(trail).toContainEqual(['document.replace', { before: null, after: short.documentId }]);
    expect(trail).toContainEqual(['document.keep_both', { before: short.documentId, after: null }]);
  });
});

describe('a letter about a statement that was replaced before it came', () => {
  it('is asked about beside the one in force, and beside that one alone', async () => {
    const says = { ...ACCOUNT, asOf: 'June 30, 2023' };
    const titles = async (file: BookFile): Promise<string[]> =>
      Object.keys(await head().others(file.documentId)).toSorted();
    const first = await ops().add(
      'IV June 2023.pdf',
      statementOf({ ...says, value: 3_000_000, paidIn: 2_000_000 }),
    );
    const again = await addAgain(
      'IV June 2023 corrected.pdf',
      statementOf({ ...says, value: 3_050_000, paidIn: 2_000_000 }),
    );
    const letter = await ops().take(
      'IV June 2023 letter.pdf',
      statementOf({ ...says, value: 3_060_000 }),
    );
    // While it waits, and once it is added: the first statement is out of force either way.
    expect(await titles(letter)).toEqual(['IV June 2023 corrected']);
    expect(await titles(first)).toEqual(['IV June 2023 corrected']);
    await bookAs(h, 'head.one').command(letter.id, { command: 'approve', reason: 'The letter' });
    expect(await beside(letter, 'IV June 2023 corrected')).toMatchObject({ stands: 'open' });
    expect(await titles(letter)).toEqual(['IV June 2023 corrected']);
    expect(await titles(first)).toEqual(['IV June 2023 corrected']);
    expect(await titles(again)).toEqual(['IV June 2023', 'IV June 2023 letter']);
    const answer = await ops()
      .send(letter.documentId, {
        command: 'compare',
        otherId: first.documentId ?? '',
        answer: 'replaces',
      })
      .expect(422);
    expect((answer.body as { detail: string }).detail).toMatch(/no other paper has replaced/);
  });
});

describe('a report on a company that two vehicles hold', () => {
  it('replaces the earlier one once, though its figures stand in the book twice', async () => {
    const first = await ops().add('Fern March.pdf', reportOf(FERN, 'March 31, 2025', '120.5'));
    const again = await addAgain('Fern March v2.pdf', reportOf(FERN, 'March 31, 2025', '121.0'));
    expect(await beside(first, 'Fern March v2')).toMatchObject({
      stands: 'replaced',
      isLater: true,
      figures: { given: 3, again: 3, changed: 1 },
      changes: [{ kind: 'quarter', field: 'revenueLtm', earlier: '120500000.00' }],
    });
    expect(await head().open(first.documentId)).toMatchObject({ replacedById: again.documentId });
  });

  it('is another paper for another quarter', async () => {
    const other = await ops().add('Fern June.pdf', reportOf(FERN, 'June 30, 2025', '122.0'));
    expect(await head().open(other.documentId)).not.toHaveProperty('otherPapers');
  });
});

describe('a notice that comes twice', () => {
  it('is the same notice, and there is one of it in the book', async () => {
    const says = {
      ...ACCOUNT,
      noticeDate: 'March 10, 2025',
      dueDate: 'March 24, 2025',
      amount: 2_000_000,
    };
    const first = await ops().add('Call 4.pdf', callOf(says));
    const copy = await ops().take('Call 4 again.pdf', callOf({ ...says, words: 'A second copy.' }));
    expect(copy.rows.map(({ effect }) => effect)).toEqual(['unchanged']);
    await bookAs(h, 'ops.one').command(copy.id, { command: 'approve' });
    expect(await beside(first, 'Call 4 again')).toMatchObject({
      stands: 'same',
      figures: { changed: 0 },
    });
    expect(await countOf(h, 'mon.capital_notice')).toBe(1);
  });
});

describe('a file taken back', () => {
  it('leaves the paper it replaced in force, and replaces it again when it is loaded again', async () => {
    const says = { ...ACCOUNT, asOf: 'December 31, 2024', paidIn: 7_500_000 };
    const first = await ops().add('IV December.pdf', statementOf({ ...says, value: 9_000_000 }));
    const bytes = statementOf({ ...says, value: 9_050_000 });
    const again = await addAgain('IV December corrected.pdf', bytes);
    expect(await head().open(first.documentId)).toMatchObject({ replacedById: again.documentId });
    await takeItBack(h, again.id);
    const page = await head().open(first.documentId);
    expect(page).not.toHaveProperty('replacedById');
    expect(page).not.toHaveProperty('otherPapers');
    const anew = await addAgain('IV December corrected.pdf', bytes);
    expect(anew.id).not.toBe(again.id);
    expect(await head().open(first.documentId)).toMatchObject({ replacedById: anew.documentId });
  });

  it('leaves the book as if the corrected paper had never come', async () => {
    const says = { ...ACCOUNT, asOf: 'June 30, 2024', paidIn: 6_000_000 };
    await ops().add('IV June 2024.pdf', statementOf({ ...says, value: 6_500_000 }));
    const before = await wholeBook(h);
    const again = await addAgain(
      'IV June 2024 v2.pdf',
      statementOf({ ...says, value: 6_550_000, distributed: 1_000_000 }),
    );
    expect(differences(before, await wholeBook(h)).join('\n')).toContain('doc.paper_pair');
    await takeItBack(h, again.id);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });

  it('waits for the paper that replaced its own, and goes once that one is taken back', async () => {
    const says = { ...ACCOUNT, asOf: 'March 31, 2022', paidIn: 1_000_000 };
    const before = await wholeBook(h);
    const first = await ops().add('IV March 2022.pdf', statementOf({ ...says, value: 2_000_000 }));
    const again = await addAgain(
      'IV March 2022 corrected.pdf',
      statementOf({ ...says, value: 2_050_000 }),
    );
    // Its figures were put right by the later one: that one is named, and its paper stays replaced.
    expect(await takeBackAs(h, 'ops.one').show(first.id)).toMatchObject({
      leaves: [],
      stays: [{ because: 'file', fileId: again.id }],
      stops: expect.stringMatching(/^Something rests on everything this file added/),
    });
    await takeItBack(h, again.id);
    await takeItBack(h, first.id);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });

  it('takes along what a person said of its paper and another one', async () => {
    const read = await ops().add(
      'IV March 2023.pdf',
      statementOf({ ...ACCOUNT, asOf: 'March 31, 2023', value: 4_000_000 }),
    );
    const { docType, periodEnd, sponsorFundId } = await head().open(read.documentId);
    const before = await wholeBook(h);
    const scan = await ops().keep('IV March 2023 scan.pdf', paper([['A scan of a letter']]), {
      docType: docType ?? '',
      periodEnd: periodEnd ?? '',
      sponsorFundId: sponsorFundId ?? '',
    });
    await ops()
      .send(scan.id, { command: 'compare', otherId: read.documentId ?? '', answer: 'replaced' })
      .expect(200);
    expect(await head().open(scan.id)).toMatchObject({ replacedById: read.documentId });
    await takeItBack(h, read.id);
    expect(await head().open(scan.id)).not.toHaveProperty('otherPapers');
    expect(await head().open(scan.id)).not.toHaveProperty('replacedById');
    // The scan was added by hand and stays; of the file nothing is left.
    const left = differences(before, await wholeBook(h));
    expect(left.filter((line) => line.includes('is new'))).toEqual([
      expect.stringContaining(`doc.document|${scan.id}`),
    ]);
  });
});

describe('two papers of which nothing was read', () => {
  const FILED = { docType: 'doc_type.capital_account_statement', periodEnd: '2023-12-31' };

  it('are compared when a person filed both as the same, and say what a person says', async () => {
    const [fund] = await h.runtime.db.query<{ id: string }>(
      'select id from core.sponsor_fund where name = $1',
      [FUND_THREE],
    );
    const filedAs = { ...FILED, sponsorFundId: fund?.id ?? '' };
    const first = await ops().keep(
      'III scan.pdf',
      statementOf({ ...ACCOUNT, asOf: 'x', value: 1 }),
      filedAs,
    );
    const later = await ops().keep(
      'III scan v2.pdf',
      statementOf({ ...ACCOUNT, asOf: 'x', value: 2 }),
      filedAs,
    );
    expect((await ops().others(later.id))['III scan']).toMatchObject({
      id: first.id,
      isLater: false,
      stands: 'open',
      figures: null,
    });
    await ops()
      .send(later.id, { command: 'compare', otherId: first.id, answer: 'replaces' })
      .expect(200);
    expect(await ops().open(first.id)).toMatchObject({ replacedById: later.id });
  });
});

describe('what is refused', () => {
  it('is said of two that are not about the same, that wait, or that the figures decide', async () => {
    const list = await head().list();
    const idOf = (title: string): string => list.find((one) => one.title === title)?.id ?? '';
    const say = (on: string, other: string, who = 'ops.one') =>
      papersAs(h, who).send(idOf(on), {
        command: 'compare',
        otherId: idOf(other),
        answer: 'replaces',
      });
    const refused = async (on: string, other: string): Promise<unknown> =>
      ((await say(on, other).expect(422)).body as { detail: string }).detail;
    expect(await refused('IV June', 'Fern June')).toMatch(/^These two are not compared:/);
    expect(await refused('IV June', 'IV June printed')).toMatch(/give the same figures/);
    expect(await refused('IV March', 'IV March corrected')).toMatch(/^The figures say it/);
    await say('IV September', 'IV September letter', 'viewer.one').expect(403);
    await say('IV September', 'IV September letter', 'audit.one').expect(403);
    const cedar = { fund: FUND_FOUR, investor: PROGRAM, asOf: 'March 31, 2024' };
    await ops().add('IV March 2024.pdf', statementOf({ ...cedar, value: 5_000_000 }));
    await ops().take('IV March 2024 v2.pdf', statementOf({ ...cedar, value: 5_100_000 }));
    const both = await head().list();
    const waiting = both.find(({ title }) => title === 'IV March 2024 v2');
    const answer = await ops()
      .send(waiting?.id, {
        command: 'compare',
        otherId: both.find(({ title }) => title === 'IV March 2024')?.id ?? '',
        answer: 'beside',
      })
      .expect(422);
    expect((answer.body as { detail: string }).detail).toMatch(/still wait/);
  });
});

describe('a paper behind a wall', () => {
  it('tells of the other one only inside', async () => {
    const [held] = await h.runtime.db.query<{ id: string }>(
      `select id from core.investment where investment_number = 'SB-001'`,
    );
    const wall = randomUUID();
    await h.runtime.db.query('insert into core.wall (id, name) values ($1, $2)', [wall, 'Example']);
    await h.runtime.db.query('insert into core.wall_member (wall_id, user_id) values ($1, $2)', [
      wall,
      INSIDER_ID,
    ]);
    await h.runtime.db.query(
      'insert into core.walled_record (wall_id, entity, entity_id) values ($1, $2, $3)',
      [wall, 'investment', held?.id],
    );
    const inside = papersAs(h, INSIDER);
    const first = await inside.add('Cedar March.pdf', reportOf(CEDAR, 'March 31, 2025', '80.0'));
    const again = await inside.add('Cedar March v2.pdf', reportOf(CEDAR, 'March 31, 2025', '81.0'));
    expect(await inside.open(first.documentId)).toMatchObject({ replacedById: again.documentId });
    for (const who of ['ops.one', 'head.one', 'viewer.one'])
      expect((await papersAs(h, who).list()).map(({ title }) => title)).not.toContain(
        'Cedar March',
      );
  });
});
