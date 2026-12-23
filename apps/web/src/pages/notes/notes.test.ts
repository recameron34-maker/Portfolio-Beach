import { describe, expect, it } from 'vitest';
import { LONGEST_NOTE } from '@pb/contracts';
import { ApiError } from '../../api/client.js';
import { problemFixture } from '../../test/api-mock.js';
import { COLLEAGUE, CONTACTS, READER, noteFixture, stepFixture } from '../../test/notes-api.js';
import {
  bodyOf,
  draftOf,
  isTouched,
  nameOfNote,
  problemsOf,
  refusalOf,
  writtenWords,
} from './notes.js';
import type { NoteDraft } from './notes.js';

/* What the form for a call, a meeting or a note holds and sends (docs/18 section 27). */

const TODAY = '2025-08-20';
const empty = draftOf(null, { today: TODAY });
const filled: NoteDraft = { ...empty, type: 'call', note: 'They raised the first half.' };
const step = { title: 'Call again', dueDate: '2025-08-27', ownerId: READER.id };

describe('what the form of a note starts with', () => {
  it('is a note of the day it is, with nobody and nothing next', () => {
    expect(empty).toEqual({
      type: 'note',
      occurredOn: TODAY,
      contactIds: [],
      note: '',
      step: null,
    });
    const [ines] = CONTACTS;
    expect(draftOf(null, { today: TODAY, contactId: ines.id }).contactIds).toEqual([ines.id]);
  });

  it('is the note as it stands where one is put right, with the step it can still change', () => {
    const note = noteFixture(1, {
      type: 'meeting',
      contacts: [{ id: CONTACTS[1].id, fullName: CONTACTS[1].fullName }],
      nextStep: stepFixture(1, { title: 'Call again', owner: COLLEAGUE }),
    });
    const draft = draftOf(note, { today: TODAY });
    expect(draft).toEqual({
      type: 'meeting',
      occurredOn: '2025-08-19',
      contactIds: [CONTACTS[1].id],
      note: 'What was said, number 1',
      step: { title: 'Call again', dueDate: '2025-08-27', ownerId: COLLEAGUE.id },
    });
    // One that is done or dropped is over: another can be given.
    for (const state of ['done', 'cancelled'] as const)
      expect(
        draftOf({ ...note, nextStep: stepFixture(1, { state }) }, { today: TODAY }).step,
      ).toBeNull();
    expect(isTouched(draft, draftOf(note, { today: TODAY }))).toBe(false);
    expect(isTouched({ ...draft, type: 'call' }, draft)).toBe(true);
  });
});

describe('what is missing from a note', () => {
  it('is nothing once it has a day and words', () => {
    expect(problemsOf(filled, TODAY)).toEqual({});
    expect(problemsOf({ ...filled, step }, TODAY)).toEqual({});
    // Finished on the day of the note itself.
    expect(problemsOf({ ...filled, step: { ...step, dueDate: TODAY } }, TODAY)).toEqual({});
  });

  it('is said by field, with what to do about it', () => {
    expect(problemsOf({ ...empty, occurredOn: '' }, TODAY)).toEqual({
      occurredOn: 'Give the day.',
      note: 'Say what was said, or what is worth keeping.',
    });
    expect(problemsOf({ ...filled, occurredOn: '2025-08-21' }, TODAY)).toEqual({
      occurredOn: 'The day has not come yet: give today or an earlier day.',
    });
    expect(
      problemsOf({ ...filled, step: { title: ' ', dueDate: '', ownerId: '' } }, TODAY),
    ).toEqual({
      'nextStep.title': 'Say what has to happen next.',
      'nextStep.dueDate': 'Give the day.',
      'nextStep.ownerId': 'Say who does it.',
    });
    expect(problemsOf({ ...filled, step: { ...step, dueDate: '2025-08-19' } }, TODAY)).toEqual({
      'nextStep.dueDate': 'This is before the day of the note.',
    });
  });

  it('is never cut to fit: what is too long is said, and by how much', () => {
    const long = (n: number): string | undefined =>
      problemsOf({ ...filled, note: 'x'.repeat(LONGEST_NOTE + n) }, TODAY).note;
    expect(long(0)).toBeUndefined();
    expect(long(1)).toBe('Shorten it by 1 character.');
    expect(long(1200)).toBe('Shorten it by 1,200 characters.');
  });
});

describe('what is sent of a note', () => {
  it('is all of it, without the blanks around the words', () => {
    expect(bodyOf({ ...filled, note: '  Two lines\nof it \n' }, null)).toEqual({
      type: 'call',
      occurredOn: TODAY,
      contactIds: [],
      note: 'Two lines\nof it',
    });
    expect(bodyOf({ ...filled, step: { ...step, title: ' Call again ' } }, null).nextStep).toEqual(
      step,
    );
  });

  it('leaves out what a passage copied from a paper can carry and nobody sees', () => {
    const copied = {
      ...filled,
      note: 'The invest\u0002ment closed.\n\tIn May.\u0000',
      step: { ...step, title: 'Call\u0007 again' },
    };
    expect(bodyOf(copied, null)).toMatchObject({
      note: 'The investment closed.\n\tIn May.',
      nextStep: step,
    });
    expect(problemsOf({ ...filled, note: ' \u0002 ' }, TODAY).note).toBe(
      'Say what was said, or what is worth keeping.',
    );
    expect(
      problemsOf({ ...filled, note: `${'x'.repeat(LONGEST_NOTE)}\u0002` }, TODAY).note,
    ).toBeUndefined();
  });

  it('says nothing of a next step nobody touched, and says so when one was taken off', () => {
    const note = noteFixture(1, { nextStep: stepFixture(1, { title: 'Call again' }) });
    const draft = draftOf(note, { today: TODAY });
    expect(bodyOf({ ...draft, note: 'Other words' }, note)).not.toHaveProperty('nextStep');
    expect(bodyOf({ ...draft, step: null }, note).nextStep).toBeNull();
    expect(
      bodyOf({ ...draft, step: { ...draft.step!, dueDate: '2025-09-01' } }, note).nextStep,
    ).toEqual({ title: 'Call again', dueDate: '2025-09-01', ownerId: READER.id });
    // One that is done stands as it is.
    const done = { ...note, nextStep: stepFixture(1, { state: 'done' }) };
    expect(bodyOf(draftOf(done, { today: TODAY }), done)).not.toHaveProperty('nextStep');
  });
});

describe('what a page says of a note', () => {
  it('names it by its kind and its day, and says what came of it', () => {
    const note = noteFixture(1);
    expect(nameOfNote(note)).toBe('Call of Aug 19, 2025');
    expect(writtenWords(note, true, READER.id)).toBe('Call of Aug 19, 2025 added.');
    expect(writtenWords(note, false, READER.id)).toBe(
      'Call of Aug 19, 2025 corrected. What it said before is kept.',
    );
    const mine = { ...note, nextStep: stepFixture(1) };
    expect(writtenWords(mine, true, READER.id)).toBe(
      'Call of Aug 19, 2025 added. The next step is with you, by Aug 27, 2025.',
    );
    expect(writtenWords(mine, true, COLLEAGUE.id)).toContain(`with ${READER.name}, by`);
  });

  it('puts what was refused under its field, and the rest in words of its own', () => {
    const refusal = (status: 400 | 403, errors?: { path: string; message: string }[]) =>
      refusalOf(
        new ApiError({
          ...problemFixture(403, '/api/v1/sponsors'),
          status,
          ...(errors === undefined ? {} : { errors }),
        }),
      );
    expect(
      refusal(400, [
        { path: 'nextStep.ownerId', message: 'Give the next step to somebody on the list' },
      ]),
    ).toEqual({
      fields: { 'nextStep.ownerId': 'Give the next step to somebody on the list.' },
      rest: [],
    });
    expect(refusal(403).fields).toEqual({});
    expect(refusal(403).rest).toHaveLength(1);
    expect(refusal(400, [{ path: 'somewhere', message: 'odd' }]).rest).toHaveLength(1);
  });
});
