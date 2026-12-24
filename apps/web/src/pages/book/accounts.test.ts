import { describe, expect, it } from 'vitest';
import type { BookChoices, BookReading, BookSheet } from '@pb/contracts';
import { bookReading } from '@pb/contracts';
import {
  accountsBeside,
  accountsOf,
  calledAs,
  saysTheSameAgain,
  sharesAnswer,
  withoutOtherAccounts,
} from './accounts.js';
import { askedBy, asksWhose, openAnyway, thingsToSettle, whatAndHowMany } from './book.js';
import { forgetSheet, sayFact, sayOfEach, saySheetUsed } from './choices.js';
import { standInBook, STAND_IN_FILES } from './test-api.js';

const PAPER = 'capital-call-list';
const ONE = 'Sample Beach Co-Invest I, L.P.';
const TWO = 'Trial Primary Program 2021';
const sheetOf = (account: string): string => `${PAPER}, ${account}`;

const read = (choices: BookChoices = {}, fileName: string = STAND_IN_FILES.list): BookReading =>
  bookReading.parse(
    standInBook().answer('POST', '/api/v1/book/readings', {
      fileName,
      contentBase64: 'AAAA',
      choices,
    })?.body,
  );
const sheetIn = ({ sheets }: BookReading, name: string): BookSheet => {
  const found = sheets.find((one) => one.name === name);
  if (found === undefined) throw new Error(`the file has a sheet ${name}`);
  return found;
};

/** The call as it reads when the paper gives no due date: every account lacks it in the same words. */
const undated = (reading: BookReading): BookReading => ({
  ...reading,
  sheets: reading.sheets.map((sheet) =>
    sheet.use
      ? {
          ...sheet,
          needs: [
            { field: 'dueDate', label: 'Due date', reason: 'It was not found on the paper.' },
            { field: 'amount', label: 'Amount', reason: 'It was not found on the paper.' },
          ],
        }
      : sheet,
  ),
});

describe('the accounts of a paper', () => {
  const reading = read();
  const [one, two] = [sheetIn(reading, sheetOf(ONE)), sheetIn(reading, sheetOf(TWO))];

  it('come with those on record first, and with what is said of them', () => {
    const [paper, ...more] = accountsOf(reading);
    expect(more).toEqual([]);
    expect(paper?.whole.name).toBe(PAPER);
    expect(paper?.accounts.map(calledAs)).toEqual([
      ONE,
      TWO,
      'Trial Pension Trust',
      'Placeholder Endowment',
    ]);
    expect(paper?.says?.message).toMatch(/^The paper gives 4 accounts figures of their own\./);
    expect(accountsOf(read({}, STAND_IN_FILES.statement))).toEqual([]);
  });

  it('are named with their paper where two papers of a file have some', () => {
    const second = {
      sheets: reading.sheets.map((sheet) => ({
        ...sheet,
        name: sheet.name.replace(PAPER, 'second'),
        ...(sheet.account === undefined ? {} : { account: { ...sheet.account, of: 'second' } }),
      })),
      findings: reading.findings.map((finding) => ({ ...finding, message: 'Of the second.' })),
    };
    const both = accountsOf({
      sheets: [...reading.sheets, ...second.sheets],
      findings: [...reading.findings, ...second.findings],
    });
    expect(both.map(({ whole, says }) => [whole.name, says?.message.slice(0, 14)])).toEqual([
      [PAPER, 'The paper give'],
      ['second', 'Of the second.'],
    ]);
  });

  it('leave the others, and the paper as one, to their own list', () => {
    expect(withoutOtherAccounts(reading.sheets).map(({ name }) => name)).toEqual([
      sheetOf(ONE),
      sheetOf(TWO),
    ]);
    const asOne = read(saySheetUsed({}, sheetIn(reading, PAPER), true));
    expect(withoutOtherAccounts(asOne.sheets).map(({ name }) => name)).toEqual([PAPER]);
  });

  it('are one paper in what the file is called', () => {
    expect(whatAndHowMany(reading)).toBe('Capital call or distribution notice for 2 accounts');
    expect(whatAndHowMany(read(saySheetUsed({}, two, false)))).toBe(
      'Capital call or distribution notice',
    );
  });

  it('are asked once what the paper lacks for all of them, and each for its own figure', () => {
    const asked = askedBy(undated(reading)).map(({ key }) => key);
    expect(asked).toEqual([
      `need|${sheetOf(ONE)}|dueDate`,
      `need|${sheetOf(ONE)}|amount`,
      `need|${sheetOf(TWO)}|amount`,
    ]);
  });

  it('take an answer about the paper together, and one about an account alone', () => {
    const { sheets } = undated(reading);
    const [first, second] = [sheets[2], sheets[4]];
    if (first === undefined || second === undefined) throw new Error('two accounts are read');
    expect(accountsBeside(sheets, first)).toEqual([second]);
    expect(sharesAnswer(sheets, {}, first, 'dueDate')).toEqual([second]);
    expect(sharesAnswer(sheets, {}, first, 'amount')).toEqual([]);
    expect(sharesAnswer(sheets, {}, first, 'vehicle')).toEqual([]);
    // Given to both, it is taken back from both, though nothing is asked any more.
    const said = sayOfEach({}, [first, second], (now, sheet) =>
      sayFact(now, sheet, 'dueDate', '2026-10-01'),
    );
    expect(sharesAnswer(reading.sheets, said, one, 'dueDate')).toEqual([two]);
    // One that was told another day since keeps it.
    const apart = sayFact(said, two, 'dueDate', '2026-10-02');
    expect(sharesAnswer(reading.sheets, apart, one, 'dueDate')).toEqual([]);
    expect(sharesAnswer(reading.sheets, apart, two, 'dueDate')).toEqual([]);
  });

  it('share what was read alike of the paper, and not what one says for itself', () => {
    const { sheets } = reading;
    for (const field of ['currency', 'dueDate', 'fund'])
      expect(sharesAnswer(sheets, {}, one, field), field).toEqual([two]);
    for (const field of ['vehicle', 'amount'])
      expect(sharesAnswer(sheets, {}, one, field), field).toEqual([]);
    const otherwise = (change: Partial<BookSheet>): readonly BookSheet[] =>
      sheets.map((sheet) => (sheet === two ? { ...two, ...change } : sheet));
    const inEuro = otherwise({ fixed: [{ field: 'currency', value: 'EUR', from: 'the paper' }] });
    expect(sharesAnswer(inEuro, {}, one, 'currency')).toEqual([]);
    const due = otherwise({
      columns: two.columns.map((column) =>
        column.field === 'dueDate' ? { ...column, samples: ['Due Date: October 1, 2026'] } : column,
      ),
    });
    expect(sharesAnswer(due, {}, one, 'dueDate')).toEqual([]);
    const [first, second] = read({}, STAND_IN_FILES.bundle).sheets;
    if (first === undefined || second === undefined) throw new Error('the pack has two papers');
    expect(sharesAnswer([first, second], {}, first, 'currency')).toEqual([]);
  });

  it('say the same thing once: only the first opens with it', () => {
    expect(saysTheSameAgain(reading.sheets, one)).toBe(false);
    expect(saysTheSameAgain(reading.sheets, two)).toBe(true);
    const other = { ...two, confidence: 'unsure' as const };
    expect(saysTheSameAgain(reading.sheets, other)).toBe(false);
    const [first, second] = read({}, STAND_IN_FILES.bundle).sheets;
    if (first === undefined || second === undefined) throw new Error('the pack has two papers');
    expect(saysTheSameAgain([first, second], second)).toBe(false);
  });
});

describe('a paper with nobody of ours on it', () => {
  const reading = read({}, STAND_IN_FILES.strangers);

  it('asks whose the accounts are, which holds no row of another paper back', () => {
    expect(asksWhose(reading)).toBe(true);
    expect(thingsToSettle(reading, {})).toBe(1);
    expect(openAnyway(reading, {})).toBe(1);
    expect(reading.rows).toEqual([]);
  });

  it('is settled by the ones a person chooses, or by reading it as one', () => {
    const [whole, first] = reading.sheets;
    if (whole === undefined || first === undefined) throw new Error('the paper has accounts');
    const chosen = saySheetUsed({}, first, true);
    expect(asksWhose(read(chosen, STAND_IN_FILES.strangers))).toBe(false);
    const asOne = saySheetUsed({}, whole, true);
    expect(asksWhose(read(asOne, STAND_IN_FILES.strangers))).toBe(false);
    expect(asksWhose(read(forgetSheet(asOne, whole.name), STAND_IN_FILES.strangers))).toBe(true);
  });
});
