import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BookChoices, BookReading } from '@pb/contracts';
import { sentPosts } from '../../test/fixtures-valuations.js';
import { mockBookApi } from '../../test/book-api.js';
import type { BookApi } from '../../test/book-api.js';
import { setCredential } from '../../app/session.js';
import { takeIn, whatIsLeft } from './take-in.js';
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
  }: { choices?: BookChoices; roles?: string[]; review?: boolean; reason?: string } = {},
) {
  return takeIn({
    body: bodyOf(name, choices),
    roles,
    review,
    ...(reason === undefined ? {} : { reason }),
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
      words: '41 rows added to the book. 1 row is left to settle.',
    });
    expect(taken.leftToSettle).toBe(true);
    expect(taken.words).toBe('41 added, 1 to settle');
    // Everything that can be added is asked for at once, without naming forty-one rows.
    expect(commands()).toEqual([{ command: 'approve' }]);
    expect(api.records('holding').length).toBe(41);
  });

  it('only takes the file in when a second person is to look first', async () => {
    const taken = await take(STAND_IN_FILES.holdings, { review: true });
    expect(taken.arrival).toMatchObject({
      tone: 'good',
      words: '41 rows wait here for someone to check and add them. 1 row is left to settle.',
    });
    expect(commands()).toEqual([]);
    expect(api.records('holding').length).toBe(3);
  });

  it('leaves a change of a locked value for an approver, by naming the other rows', async () => {
    const taken = await take(STAND_IN_FILES.values);
    expect(taken.arrival.words).toBe(
      '2 rows added to the book. 1 row changes a locked value and waits for an approver.',
    );
    const [body] = commands() as { rowIds?: string[] }[];
    // Every row but the locked one: a row on record already is closed with the rest.
    expect(body?.rowIds?.length).toBe(3);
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
  const reading = (name: string): BookReading =>
    api.answer('POST', '/api/v1/book/readings', bodyOf(name))?.body as BookReading;

  it('says in one line which rows wait and for whom', () => {
    expect(whatIsLeft(reading(STAND_IN_FILES.holdings), ['operations'])).toBe(
      '1 row to settle is left waiting.',
    );
    expect(whatIsLeft(reading(STAND_IN_FILES.values), ['operations'])).toBe(
      '1 row changes a locked value and is left for an approver.',
    );
    expect(whatIsLeft(reading(STAND_IN_FILES.values), ['operations', 'approver'])).toBeNull();
  });
});
