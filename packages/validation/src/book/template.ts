import { D, dateWords } from '@pb/calc';
import type { BookFinding, BookKind } from '@pb/contracts';
import { bookField } from './kinds.js';
import type { BookGrid, BookReadRow } from './reading.js';
import type { Recognition } from './recognize.js';
import { counted, inSentence, listed, moneyWords, say } from './say.js';
import { PLAIN_STYLE, readCell } from './values.js';
import type { ValueContext } from './values.js';

/*
 * The workbook the private area of the site gives out to be filled in (decision 0041, D7). It has
 * a sheet for every table a full portal could keep, tied together by IDs, and it is known by the
 * two sheets that explain it. What each of its sheets holds is written here, so nothing about it
 * is left to its headings.
 */

/** What the rows of its sheets are. "Investment details" adds to the holdings, and is known by that. */
const KINDS: Readonly<Record<string, BookKind | null>> = {
  Holdings: 'holding',
  'Investment details': null,
  Companies: 'company',
  'Company aliases': 'company',
  Vehicles: 'vehicle',
  'Fund holdings': 'fund_holding',
  'Quarterly financials': 'quarter',
  Opportunities: 'deal',
  Sponsors: 'sponsor',
  'Sponsor funds': 'fund',
  Valuations: 'mark',
  Commitments: 'commitment',
  'LP commitments': 'client_commitment',
  'Cash flows': 'cash_flow',
  'Capital notices': 'notice',
  Clients: 'client',
};
/** Sheets whose rows lack what this portal needs, or have no place in it. */
const NOT_READ: Readonly<Record<string, string>> = {
  Contacts:
    'A contact needs an email address, and this workbook has no column for one. Add people on the Contacts page, or in a sheet of their own with a column for the email.',
  'Fund aliases':
    'This portal keeps other names for companies, and not for sponsor funds, so nothing on this sheet is read.',
};
const EXPLAINS = new Set(['Instructions', 'Input map', 'Field guide', 'Control totals']);

export const isTemplate = (grids: readonly BookGrid[]): boolean =>
  ['Field guide', 'Input map'].every((name) => grids.some((grid) => grid.name === name));

/** What the rows of one of its sheets are, when its name settles it. */
export const templateKind = (sheet: string): BookKind | undefined => KINDS[sheet] ?? undefined;

/** Its headings were written for these kinds, so none of them is a loose fit. */
export const settled = (recognition: Recognition): Recognition => ({
  ...recognition,
  loose: [],
  columns: recognition.columns.map((use) =>
    use.strength === 'weak' ? { ...use, strength: 'strong' } : use,
  ),
});

/** Why one of its sheets is not read; null when it is, or when it only explains the others. */
export function templateReason(sheet: string, rows: number): BookFinding | null {
  if (Object.hasOwn(KINDS, sheet) || EXPLAINS.has(sheet)) return null;
  if (rows === 0) return say('no_rows', 'note', 'It has headings and no rows under them.');
  const reason =
    NOT_READ[sheet] ??
    `This portal takes no ${inSentence(sheet)} from a file yet, so nothing on this sheet is read.`;
  return say('not_kept', 'warning', `${reason} It holds ${counted(rows, 'row')}.`);
}

/** What the sheet "Control totals" states for a day and a currency, against the rows of "Holdings". */
export function controlFindings(
  { rows: [headings = [], ...lines] }: BookGrid,
  holdings: readonly BookReadRow[],
  context: ValueContext,
): BookFinding[] {
  const at = (heading: string): number => headings.findIndex(({ text }) => text === heading);
  const read = (line: BookGrid['rows'][number], key: string, heading: string): string | null => {
    const [cell, field] = [line[at(heading)], bookField('holding', key)];
    return cell === undefined || field === undefined
      ? null
      : readCell(field, cell, PLAIN_STYLE, context).value;
  };
  const found = lines.flatMap((line, i): BookFinding[] => {
    const [day, currency] = [
      read(line, 'asOf', 'Reporting date'),
      read(line, 'currency', 'Currency'),
    ];
    if (day === null || currency === null) return [];
    const rows = holdings.filter(
      ({ values }) => values.asOf === day && values.currency === currency,
    );
    const positions = line[at('Positions')]?.text.trim() ?? '';
    const differs =
      positions === '' || positions === String(rows.length)
        ? []
        : [`it counts ${positions} positions and there are ${rows.length}`];
    for (const [key, heading] of [
      ['cost', 'Cost'],
      ['value', 'Fair value'],
    ] as const) {
      const stated = read(line, key, heading);
      const added = rows.reduce((sum, { values }) => sum.plus(values[key] ?? '0'), D('0'));
      if (stated !== null && !added.eq(stated))
        differs.push(
          `its ${inSentence(heading)} is ${moneyWords(stated)} and the rows add up to ${moneyWords(added.toFixed(2))}`,
        );
    }
    const where = `Row ${i + 2}, for ${dateWords(day)} in ${currency}`;
    return differs.length === 0
      ? [say('control_agrees', 'note', `${where}, agrees with the rows of Holdings.`)]
      : [
          say(
            'control_differs',
            'warning',
            `${where}, does not agree with the rows of Holdings: ${listed(differs)}.`,
          ),
        ];
  });
  return holdings.length === 0 ? [] : found;
}
