import { writeStyledWorkbook } from '@pb/xlsx';
import type { ColumnChoices, StyledCell, StyledSheetInput } from '@pb/xlsx';
import { HEADING_SHADES } from '../pages/book/workbook.js';
import { CLIENT_LISTS, CLIENT_SHEETS } from './investor-relations.js';
import type { ClientColumn, ClientList, ClientSheet } from './investor-relations.js';

/** The blank workbook of investor relations: what to know, a sheet for each kind of record, the lists. */
export const CLIENT_WORKBOOK_NAME = 'Investor relations workbook.xlsx';

const SHEETS: readonly ClientSheet[] = CLIENT_SHEETS;
const LISTS = Object.keys(CLIENT_LISTS) as ClientList[];
const LISTS_SHEET = 'Lists';
/** The rows a list is offered in, under the headings. */
const OFFERED = { fromRow: 2, toRow: 4999 };

const text = (v: string, style?: 'label' | 'title' | 'note' | 'prose'): StyledCell =>
  style === undefined ? { t: 'text', v } : { t: 'text', v, style };
const EMPTY: StyledCell = { t: 'empty' };

/** What is written out in words has room for them. */
const LONG = new Set(['What it was about', 'What was agreed', 'What they asked for', 'Answer']);
const widthOf = ({ label, type }: ClientColumn): number => {
  if (LONG.has(label) || label === 'Question') return 48;
  if (label === 'Client' || label === 'Source' || label === 'Note' || label === 'Next step')
    return 34;
  return Math.min(28, Math.max(type === 'text' || type === 'name' ? 20 : 16, label.length + 4));
};

function sheetOf({ name, says, columns }: ClientSheet): StyledSheetInput {
  const choices = columns.flatMap(({ list }, column): ColumnChoices[] => {
    if (list === undefined) return [];
    const { length } = CLIENT_LISTS[list].values;
    const from = { sheet: LISTS_SHEET, column: LISTS.indexOf(list), fromRow: 1, toRow: length };
    return [{ column, ...OFFERED, list: from }];
  });
  return {
    name,
    columnWidths: columns.map(widthOf),
    frozenRows: 2,
    rows: [
      [text(says, 'note')],
      columns.map(({ label, needed }): StyledCell => ({
        t: 'text',
        v: label,
        style: needed === true ? 'needed' : 'wanted',
      })),
    ],
    choices,
  };
}

const RULES = [
  'Keep the names of the sheets and the headings as they are. Row 1 says what a row is, row 2 has the headings, records start in row 3.',
  'Dark headings are needed. The others are filled when you know the answer. Leave a cell empty when you do not: never guess.',
  'Spell a client the same way on every sheet, and as it is spelled in the portal. Other names go in Also known as.',
  'Write in your own words. No text copied from a mail.',
  'Say in Source where it stands: the date and the subject of a mail or meeting, or the name of a file with its page.',
  'Dates as 2026-09-30. Whole amounts: 25000000, not 25m. Percentages as 12.5%.',
  'A column with a list takes a word from the sheet Lists. Several names or words in one cell: a semicolon between them.',
];

/** What stays out of the workbook, and out of the answers of the assistant that fills it. */
export const STAYS_OUT = [
  'Bank and payment details, tax numbers, passports and other identity papers, passwords.',
  'Legal advice, and anything a lawyer wrote to us.',
  'The text of a mail. One or two sentences in your own words are enough, with the date and the subject.',
  "Private addresses and numbers, and anything about a person's health, family, religion, politics or character. Write every line as if the client could read it.",
] as const;

const numbered = (rows: readonly (readonly StyledCell[])[]): StyledCell[][] =>
  rows.map((cells, at) => [{ t: 'number', v: String(at + 1), style: 'integer' }, ...cells]);

const readMe = (): StyledSheetInput => ({
  name: 'Read me',
  columnWidths: [4, 26, 110],
  rows: [
    [text('Investor relations workbook', 'title')],
    [text('What the firm knows about its investors: who they are, what was said, what is open.')],
    [text('The page Investor relations of the portal has the prompts that fill it.')],
    [],
    [text('The sheets', 'label')],
    ...numbered(SHEETS.map(({ name, says }) => [text(name, 'label'), text(says, 'prose')])),
    [],
    [text('Rules', 'label')],
    ...numbered(RULES.map((rule) => [text(rule)])),
    [],
    [text('What never goes in', 'label')],
    ...STAYS_OUT.map((line) => [EMPTY, text(line)]),
  ],
});

const GUIDE = [
  ['Sheet', 22],
  ['Column', 24],
  ['Needed', 10],
  ['What it is', 74],
  ['Example', 58],
] as const;

const fieldGuide = (): StyledSheetInput => ({
  name: 'Field guide',
  columnWidths: GUIDE.map(([, width]) => width),
  frozenRows: 1,
  rows: [
    GUIDE.map(([v]) => ({ t: 'text', v, style: 'needed' })),
    ...SHEETS.flatMap(({ name, columns }) =>
      columns.map(({ label, needed, says, example }) => [
        text(name),
        text(label, 'label'),
        text(needed === true ? 'Yes' : ''),
        text(says, 'prose'),
        text(example ?? '', 'prose'),
      ]),
    ),
  ],
});

function lists(): StyledSheetInput {
  const all = LISTS.map((list) => CLIENT_LISTS[list]);
  const deepest = Math.max(...all.map(({ values }) => values.length));
  return {
    name: LISTS_SHEET,
    columnWidths: all.map(({ title, values }) =>
      Math.max(...[title, ...values].map((one) => one.length + 3)),
    ),
    frozenRows: 1,
    rows: [
      all.map(({ title }) => ({ t: 'text', v: title, style: 'needed' })),
      ...Array.from({ length: deepest }, (_, at) =>
        all.map(({ values }): StyledCell => {
          const value = values[at];
          return value === undefined ? EMPTY : text(value);
        }),
      ),
    ],
  };
}

export const clientWorkbook = (): Uint8Array =>
  writeStyledWorkbook({
    sheets: [readMe(), ...SHEETS.map(sheetOf), fieldGuide(), lists()],
    headings: HEADING_SHADES,
  });
