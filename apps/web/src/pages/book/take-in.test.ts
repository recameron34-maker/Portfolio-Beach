import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BookChoices, BookReading } from '@pb/contracts';
import { sentPosts } from '../../test/fixtures-valuations.js';
import { mockBookApi } from '../../test/book-api.js';
import type { BookApi } from '../../test/book-api.js';
import { setCredential } from '../../app/session.js';
import { takenWords } from './book.js';
import { addedBefore, takeIn, whatIsLeft, whatStaysOpen } from './take-in.js';
import { STAND_IN_FILES } from './test-api.js';

let api: BookApi;

/** A file as it is sent. The stand-in reads it by its name. */
const bodyOf = (fileName: string, choices: BookChoices = {}) => ({
  fileName,
  contentBase64: 'AAAA',
  choices,
});

/** What the page would do on "Add to the book" with a file read with these choices. */
async function take(
  name: string,
  {
    choices = {},
    roles = ['operations'],
    review = false,
    reason,
    checked,
    between,
  }: {
    choices?: BookChoices;
    roles?: string[];
    review?: boolean;
    reason?: string;
    /** The papers of a pack that were checked, by the names of their sheets. */
    checked?: readonly string[];
    /** What happens after the file was read and before it is taken in. */
    between?: () => void;
  } = {},
) {
  const body = bodyOf(name, choices);
  const read = api.answer('POST', '/api/v1/book/readings', body)?.body as BookReading;
  between?.();
  return takeIn({
    body,
    shown: read.rows,
    roles,
    review,
    ...(reason === undefined ? {} : { reason }),
    ...(checked === undefined
      ? {}
      : { checked: read.rows.filter(({ sheet }) => checked.includes(sheet)) }),
  });
}

const commands = (): unknown[] =>
  sentPosts()
    .filter(([path]) => path.endsWith('/commands'))
    .map(([, body]) => body);

beforeEach(() => {
  api = mockBookApi();
  setCredential('ops.one');
});
afterEach(() => {
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

describe('taking a file in', () => {
  it('adds every row that reads well, and says which is left', async () => {
    const taken = await take(STAND_IN_FILES.holdings);
    expect(taken.arrival).toMatchObject({
      tone: 'good',
      words: '41 rows added to the book.',
    });
    expect(takenWords(taken.file.rows)).toBe('41 added, 1 to settle');
    // Everything that can be added is asked for at once, without naming forty-one rows.
    expect(commands()).toEqual([{ command: 'approve' }]);
    expect(api.records('holding').length).toBe(41);
  });

  it('only takes the file in when a second person is to look first', async () => {
    const taken = await take(STAND_IN_FILES.holdings, { review: true });
    expect(taken.arrival).toMatchObject({
      tone: 'good',
      words: '41 rows wait here for someone to check and add them.',
    });
    expect(commands()).toEqual([]);
    expect(api.records('holding').length).toBe(3);
  });

  it('leaves a change of a locked value for an approver, and closes a row on record with the rest', async () => {
    const taken = await take(STAND_IN_FILES.values);
    expect(taken.arrival.words).toBe('2 rows added to the book.');
    expect(takenWords(taken.file.rows)).toBe('2 added, 1 already on record, 1 waiting');
    expect(commands()).toEqual([{ command: 'approve' }]);
  });

  it('changes a locked value for an approver who gives the reason', async () => {
    api.signIn(['operations', 'approver']);
    const taken = await take(STAND_IN_FILES.values, {
      roles: ['operations', 'approver'],
      reason: 'The audited statement arrived',
    });
    expect(taken.arrival.words).toBe('3 rows added to the book.');
    expect(commands()).toEqual([{ command: 'approve', reason: 'The audited statement arrived' }]);
  });

  it('adds nothing twice when the same file is taken in again', async () => {
    await take(STAND_IN_FILES.takenIn);
    expect(commands()).toEqual([]);
    const taken = await take(STAND_IN_FILES.takenIn);
    expect(taken.arrival.words).toBe('This file was taken in before. Nothing was added again.');
  });

  it('says that the rows of a file were turned down when it is added again', async () => {
    const first = await take(STAND_IN_FILES.flows, { review: true });
    api.answer('POST', `/api/v1/book/files/${first.file.id}/commands`, {
      command: 'reject',
      reason: 'Sent by mistake',
    });
    const again = await take(STAND_IN_FILES.flows);
    expect(again.arrival).toMatchObject({
      tone: 'bad',
      words:
        'This file was taken in before. Nothing was added again: 200 of its rows were turned down then.',
    });
  });

  it('adds nothing the person has not seen when the record moved on since the reading', async () => {
    const taken = await take(STAND_IN_FILES.holdings, {
      between: () => {
        const [known] = api.records('holding');
        if (known === undefined) throw new Error('a holding is on record');
        const answer = api.answer('POST', '/api/v1/book/entries', {
          kind: 'holding',
          recordId: known.id,
          values: { cost: '4600000.00' },
        });
        expect(answer?.status).toBe(201);
      },
    });
    expect(taken.arrival).toMatchObject({
      tone: 'bad',
      words:
        'Nothing was added yet: the record changed after this file was read. The rows below are compared with it as it is now. Look them over, then add them.',
    });
    expect(commands()).toEqual([]);
    expect(takenWords(taken.file.rows)).toBe('41 waiting, 1 to settle');
  });

  it('adds the papers of a pack that were checked, by name, and closes one on record with them', async () => {
    const [one, two] = ['two-statements, page 1', 'two-statements, page 2'];
    const taken = await take(STAND_IN_FILES.bundle, { checked: [two] });
    const [first, second] = taken.file.rows;
    expect(commands()).toEqual([{ command: 'approve', rowIds: [second?.id] }]);
    expect([first?.status, second?.status]).toEqual(['validated', 'promoted']);
    expect(taken.arrival.words).toBe('1 row added to the book.');
    // Read another way it is another taking in: the paper that is on record is closed with the rest.
    const fixed = { currency: 'USD' };
    const again = await take(STAND_IN_FILES.bundle, {
      choices: { sheets: [{ sheet: one, use: true, fixed }] },
      checked: [one],
    });
    expect(again.file.rows.map(({ status }) => status)).toEqual(['promoted', 'promoted']);
    expect(commands().at(-1)).toEqual({
      command: 'approve',
      rowIds: again.file.rows.map(({ id }) => id),
    });
  });

  it('adds nothing when what was checked is not waiting any more', async () => {
    const [one] = ['two-statements, page 1'];
    await take(STAND_IN_FILES.bundle, { checked: [one] });
    const again = await take(STAND_IN_FILES.bundle, { checked: [one] });
    expect(again.arrival.tone).toBe('bad');
    expect(again.arrival.words).toMatch(
      /Nothing was added: what you checked is not waiting any more\.$/,
    );
    expect(commands()).toHaveLength(1);
  });

  it('says so when the file is in and its rows could not be added', async () => {
    api.once(/\/commands$/, () => ({
      status: 409,
      body: {
        type: 'about:blank',
        title: 'Conflict',
        status: 409,
        detail: 'A row no longer matches the record.',
        request_id: 'test',
      },
    }));
    const taken = await take(STAND_IN_FILES.holdings);
    expect(taken.arrival).toMatchObject({
      tone: 'bad',
      words:
        'The file was taken in, but its rows are not added yet. Not allowed from the current state. A row no longer matches the record.',
    });
    expect(api.records('holding').length).toBe(3);
  });

  it('says what was added when only the answer was lost', async () => {
    api.lose(/\/commands$/);
    const taken = await take(STAND_IN_FILES.holdings);
    expect(taken.arrival).toMatchObject({ tone: 'good', words: '41 rows added to the book.' });
    expect(takenWords(taken.file.rows)).toBe('41 added, 1 to settle');
  });

  it('says that nothing was added when the command never arrived', async () => {
    api.once(/\/commands$/, () => Promise.reject(new TypeError('Failed to fetch')));
    const taken = await take(STAND_IN_FILES.holdings);
    expect(taken.arrival).toMatchObject({
      tone: 'bad',
      words:
        'The file was taken in, but its rows are not added yet. The portal did not answer. Check your connection, then try again.',
    });
  });

  it('does not say that nothing was added when nobody can tell', async () => {
    api.lose(/\/commands$/);
    api.once(/\/book\/files\/[^/]+$/, () => Promise.reject(new TypeError('Failed to fetch')));
    const taken = take(STAND_IN_FILES.holdings);
    await expect(taken).rejects.toThrow('it is not known whether that was done');
    // Tried again, it says that it is there, and nothing is added twice.
    const again = await take(STAND_IN_FILES.holdings);
    expect(again.arrival.words).toBe('This file was taken in before. Nothing was added again.');
    expect(api.records('holding').length).toBe(41);
  });

  it('says that nobody can tell whether a file went for review when no answer came', async () => {
    api.lose(/\/book\/files$/);
    await expect(take(STAND_IN_FILES.holdings, { review: true })).rejects.toThrow(
      'it is not known whether that was done',
    );
    api.once(/\/book\/files$/, () => ({
      status: 422,
      body: {
        type: 'about:blank',
        title: 'Not accepted',
        status: 422,
        detail: 'The file is damaged.',
        request_id: 'test',
      },
    }));
    await expect(take(STAND_IN_FILES.holdings, { review: true })).rejects.toThrow(
      'The file is damaged.',
    );
  });

  it('fails as a whole when the file itself is refused', async () => {
    api.once(/\/book\/files$/, () => ({
      status: 422,
      body: {
        type: 'about:blank',
        title: 'Not accepted',
        status: 422,
        detail: 'The file is damaged.',
        request_id: 'test',
      },
    }));
    await expect(take(STAND_IN_FILES.holdings)).rejects.toThrow('The file is damaged.');
  });
});

describe('what a reading leaves', () => {
  const reading = (name: string, choices: BookChoices = {}): BookReading =>
    api.answer('POST', '/api/v1/book/readings', bodyOf(name, choices))?.body as BookReading;

  it('says in one line which rows wait and for whom', () => {
    expect(whatIsLeft(reading(STAND_IN_FILES.holdings), ['operations'])).toBe(
      '1 row to settle is left waiting.',
    );
    expect(whatIsLeft(reading(STAND_IN_FILES.values), ['operations'])).toBe(
      '1 row changes a locked value and is left for an approver.',
    );
    expect(whatIsLeft(reading(STAND_IN_FILES.values), ['operations', 'approver'])).toBeNull();
    expect(whatIsLeft(reading(STAND_IN_FILES.baseCases), ['operations'])).toBe(
      '4 rows of base cases are left for the deal team.',
    );
    expect(whatIsLeft(reading(STAND_IN_FILES.baseCases), ['operations', 'deal_team'])).toBeNull();
  });

  /** The holdings of the file that is asked about its totals, with both answers. */
  const answered = (once: string): BookChoices => ({
    sheets: [{ sheet: 'Holdings', use: true, fixed: { noneReceived: 'yes', paidOnce: once } }],
  });

  it('counts what is asked about totals as open, and leaves no row waiting for it', () => {
    const asked = reading(STAND_IN_FILES.once);
    expect(whatIsLeft(asked, ['operations'])).toBeNull();
    expect(whatStaysOpen(asked, {})).toBe(
      '1 question below is still open. What is added now is added without its answer.',
    );
    const said = answered('no');
    expect(whatStaysOpen(reading(STAND_IN_FILES.once, said), said)).toBeNull();
  });

  it('does not take a payment made from an answer for the holding that was added before', async () => {
    const { file } = await take(STAND_IN_FILES.once);
    expect(takenWords(file.rows)).toBe('7 added');
    // The holdings are on record now, so only the seven payments are new.
    const now = reading(STAND_IN_FILES.once, answered('yes'));
    expect(now.counts).toMatchObject({ new: 7 });
    expect(addedBefore(now.rows, file.rows)).toBe(0);
    const again = await take(STAND_IN_FILES.once, { choices: answered('yes') });
    expect(addedBefore(now.rows, again.file.rows)).toBe(7);
  });
});
