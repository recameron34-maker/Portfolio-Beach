import { dateWords } from '@pb/calc';
import type { BookFinding, BookKind, BookSheet } from '@pb/contracts';
import { parseCellReference } from '@pb/xlsx';
import { figuresOfKind, OF_BOTH } from './both-kinds.js';
import type { Side } from './both-kinds.js';
import { namedAt, placesOf } from './columns.js';
import { OF_OUR_HOLDING } from './heading-words.js';
import type { ColumnUse } from './recognize.js';
import { REASONS } from './rows.js';
import { listed, say, spans, upper } from './say.js';
import type { ReadOnce, Records, Second, Waits } from './second-kind.js';
import type { TableColumn } from './table.js';
import { cellsOf } from './whose-figures.js';

/*
 * What is said of two entries over the same rows (decision 0041, D51). Each says which of the two
 * it is. A column, a label or a line that neither of them reads is said once, by the first, with
 * the reason that says more; and nothing that one of them does read is said to be lost.
 */

const UNREAD: ReadonlySet<string> = new Set(['column_unknown', 'column_left_out', 'row_unknown']);
const LOOSE: ReadonlySet<string> = new Set(['heading_loose', 'heading_close']);
const ASSUMED = 'currency_assumed';

/** Whether a finding is about a column or a label. The one about a row for a figure names no cell. */
const isAbout = ({ cell, message }: BookFinding, { cell: at, heading }: TableColumn): boolean =>
  cell === null ? message.includes(`("${heading.text}") `) : cell === at;
/** Any other column or line of the kind would be told the same. */
const saysLittle = (reason: string): boolean =>
  / has no place for it\b| goes by that name\b/.test(reason);
const LOAD_AGAIN = `${upper(OF_OUR_HOLDING)}.`;

/** The lines, as the spreadsheet counts them, that some cells stand on. */
const linesOf = (cells: readonly string[]): ReadonlySet<number> =>
  new Set(cells.flatMap((cell) => (parseCellReference(cell)?.row ?? -2) + 1));

/** What a value is that takes in all of a company. */
const WHOLE =
  'the enterprise value less the net debt on each line. That is what all of the company is worth';

function whyNotYet(why: Waits, side: Side, isOne: boolean): string {
  const [it, are, their] = isOne ? ['it', 'It is', 'its'] : ['them', 'They are', 'their'];
  if (why === 'asked')
    return `${are} read from the same rows, as an entry of ${their} own, once what is asked here is answered.`;
  if (why === 'of_the_whole')
    return `${are} ${WHOLE} and not our part of it, so ${isOne ? 'it is' : 'they are'} not read.`;
  if (side === 'ours')
    return `No date says when ${isOne ? 'it is' : 'they are'} of, so ${isOne ? 'it is' : 'they are'} not read.`;
  const day =
    why === 'no_day'
      ? 'nothing here says of which quarter these are'
      : why === 'no_end'
        ? 'no date here is the end of one'
        : `${dateWords(why.day)} is not the end of one`;
  return `The figures of a company are kept by the quarter, and ${day}. To have ${it}, load the file once more with these rows read as company quarters, and give the quarter.`;
}

/** What the first says of the figures of the second, in place of why it does not read them. */
function sayFigures<T>(second: Second<T>): BookFinding {
  const { figures, side } = second;
  const isOnPage = figures.every(({ place }) => place?.startsWith('cell ') === true);
  const named = [...new Set(figures.map(({ heading }) => `"${heading.text}"`))];
  const placed = isOnPage
    ? listed(figures.map(({ heading, cell }) => `"${heading.text}" in ${cell}`))
    : `${upper(placesOf(figures))} (${listed(named)})`;
  const isOne = figures.length === 1 && !placed.startsWith('Rows ');
  const whose =
    side === 'ours'
      ? 'of our investment and not of the company'
      : 'of the company and not of our investment';
  const what = `${placed} ${isOne ? 'is' : 'are'} ${whose}.`;
  if (second.is === 'waits') {
    const isLost = second.why !== 'asked';
    const why = whyNotYet(second.why, side, isOne);
    const message =
      second.why === 'of_the_whole' ? `${placed}${why.replace(/^\w+/, '')}` : `${what} ${why}`;
    return say('second_kind', isLost ? 'warning' : 'note', message);
  }
  const { name, use } = second.reading.sheet;
  const them = isOne ? 'it' : 'them';
  const by = use
    ? `"${name}" reads ${them} from the same rows.`
    : `"${name}" reads ${them} from the same rows, and you left it out.`;
  return say('second_kind', 'note', `${what} ${by}`);
}

/** The first entry, once it is known what the second reads. */
function firstOf<T>({ sheet, rows }: ReadOnce, second: Second<T>): ReadOnce {
  const settled = [...second.figures, ...(second.is === 'read' ? second.unwanted : [])];
  const isTaken = (finding: BookFinding): boolean =>
    settled.some((column) => isAbout(finding, column));
  const own = sheet.findings.filter((finding) => !UNREAD.has(finding.code) || !isTaken(finding));
  if (second.is === 'waits') {
    // A line that is only waiting is not lost, and one that is not read has the reason of the others.
    const among = linesOf(cellsOf(second.rows));
    const reason = whyNotYet(second.why, second.side, true);
    const skipped = sheet.skipped.map((line) =>
      among.has(line.row) && (line.reason === LOAD_AGAIN || saysLittle(line.reason))
        ? { ...line, reason }
        : line,
    );
    return { sheet: { ...sheet, skipped, findings: [...own, sayFigures(second)] }, rows };
  }

  const { sheet: other, rows: taken } = second.reading;
  const noPlace = other.use
    ? `it is of our investment, and "${other.name}" has no place for it`
    : 'it is of our investment and not of the company';
  const unread = other.findings.filter(({ code }) => UNREAD.has(code));
  /** The column or the label a finding is about, in the words the two readings share. */
  const isSame = (one: BookFinding, another: BookFinding): boolean =>
    one.cell === null
      ? another.cell === null && labelIn(one) !== null && labelIn(one) === labelIn(another)
      : one.cell === another.cell;
  const findings = own.map((finding) => {
    if (!UNREAD.has(finding.code)) return finding;
    const isAdvice = finding.message.includes(OF_OUR_HOLDING);
    if (!isAdvice && !saysLittle(finding.message)) return finding;
    const better = unread.find((one) => isSame(one, finding));
    if (better !== undefined && !saysLittle(better.message)) return better;
    return { ...finding, message: finding.message.replace(OF_OUR_HOLDING, noPlace) };
  });
  // A line that the other one reads is not left out.
  const lines = linesOf(cellsOf(taken));
  const skipped = sheet.skipped.flatMap((line) => {
    const isAdvice = line.reason === LOAD_AGAIN;
    if (!isAdvice && !saysLittle(line.reason)) return [line];
    if (lines.has(line.row)) return [];
    return [isAdvice ? { ...line, reason: `${upper(noPlace)}.` } : line];
  });
  const { whole } = second;
  if (whole !== null) {
    const message = `${upper(namedAt(whole))} is ${WHOLE}: check that it is our part of it.`;
    findings.push(say('value_of_the_whole', 'warning', message, 'value', whole.cell));
  }
  return { sheet: { ...sheet, skipped, findings: [...findings, sayFigures(second)] }, rows };
}
/** The label a finding about a row for a figure names. */
const labelIn = ({ message }: BookFinding): string | null =>
  /^Rows? [^(]*\("(.*?)"\) /.exec(message)?.[1] ?? null;

const sayBare = (rows: readonly number[], kind: BookKind | null): BookFinding[] => {
  if (rows.length === 0) return [];
  const [what, give, them] = rows.length === 1 ? ['Row', 'gives', 'it'] : ['Rows', 'give', 'them'];
  const none = kind === 'quarter' ? 'no figure of the company' : 'nothing of our investment';
  const message = `${what} ${spans(rows)} ${give} ${none}, so nothing is recorded from ${them} here.`;
  return [say('rows_of_the_other', 'note', message)];
};

/** The second entry, with what the first one says already left out of it. */
function secondOf(
  { sheet }: ReadOnce,
  { bare, skipped }: Records,
  {
    first,
    taken,
    unwanted,
    isOut,
    day,
  }: {
    first: ReadOnce;
    /** The columns the first takes, and the ones a person left out of the second. */
    taken: readonly TableColumn[];
    unwanted: readonly TableColumn[];
    isOut: boolean;
    day: string | null;
  },
): BookSheet {
  const isAmong = (finding: BookFinding, columns: readonly TableColumn[]): boolean =>
    columns.some((column) => isAbout(finding, column));
  const said = new Set(first.sheet.findings.map(({ message }) => message));
  const shared = new Set(
    first.sheet.columns.flatMap(({ field, letter }) => (OF_BOTH.has(field ?? '') ? [letter] : [])),
  );
  const isOfBoth = ({ code, cell }: BookFinding): boolean =>
    LOOSE.has(code) && cell !== null && shared.has(cell.replace(/\d/g, ''));
  const findings = sheet.findings.filter((finding) => {
    if (UNREAD.has(finding.code))
      return isAmong(finding, unwanted) || (isOut && !isAmong(finding, taken));
    if (isOut || finding.code === ASSUMED) return true;
    return !said.has(finding.message) && !isOfBoth(finding);
  });
  const lines = linesOf(cellsOf(first.rows));
  const known = new Set(isOut ? [] : first.sheet.skipped.map(({ row }) => row));
  const has = [first.sheet.kind, sheet.kind].map(figuresOfKind);
  const [its = null, own = null] = has;
  const same = `It has the same rows as "${first.sheet.name}"`;
  const what =
    its === null || own === null
      ? `${same}.`
      : isOut
        ? `${same}, which you left out, and gives ${own} alone.`
        : `${same}: that entry has ${its}, and this one has ${own}.`;
  const left = new Set(
    first.sheet.columns.flatMap(({ field, letter }) =>
      field === null || OF_BOTH.has(field) ? [] : [letter],
    ),
  );
  return {
    ...sheet,
    columns: sheet.columns.filter(({ field, letter }) => field !== null || !left.has(letter)),
    fixed: sheet.fixed.map((fact) =>
      fact.field === day ? { ...fact, from: `the entry "${first.sheet.name}"` } : fact,
    ),
    skipped: [
      ...sheet.skipped.filter(
        ({ row, reason }) => reason === REASONS.leftOut || (!known.has(row) && !lines.has(row)),
      ),
      ...skipped,
    ].sort((a, b) => a.row - b.row),
    findings: [say('second_kind', 'note', what), ...findings, ...sayBare(bare, sheet.kind)],
    rowCount: Math.max(0, sheet.rowCount - bare.length - skipped.length),
  };
}

/** The two entries of a sheet, once both are read. `own` is the first as a person has it. */
export function sayBoth<T>(
  { own, first, uses }: { own: ReadOnce; first: ReadOnce; uses: readonly ColumnUse[] },
  second: Second<T>,
): { first: ReadOnce; second: ReadOnce | null } {
  const isOut = own !== first;
  const one = isOut ? own : firstOf(own, second);
  if (second.is === 'waits') return { first: one, second: null };
  const { reading, records, unwanted, day } = second;
  if (!reading.sheet.use) return { first: one, second: reading };
  const taken = uses.flatMap(({ field, column }) =>
    field === null || OF_BOTH.has(field) ? [] : [column],
  );
  const sheet = secondOf(reading, records, { first, taken, unwanted, isOut, day });
  return { first: one, second: { sheet, rows: records.rows } };
}
