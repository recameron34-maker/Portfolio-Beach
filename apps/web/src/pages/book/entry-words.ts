import type { LaterColumn } from '@pb/validation';

/*
 * What the entry workbook and the page of instructions that goes with it say, word for word as
 * teams were given them on 2026-12-22 (decision 0041, D23). What a column is stands in the
 * registry (packages/validation/src/book/guide.ts), not here.
 */

export const ENTRY_WORKBOOK_NAME = 'Portfolio Beach entry workbook.xlsx';
export const INSTRUCTIONS_NAME = 'Instructions for your AI.md';

/* ---- The sheet "Read me" ---- */

export const TITLE = 'Portfolio Beach entry workbook';
export const LEAD = [
  'One sheet for each kind of record. Fill the sheets you have data for and leave the rest empty.',
  'Then add the file in the portal. It shows you everything it read before anything is recorded.',
] as const;

export const HELPS_MOST: readonly (readonly [what: string, why: string])[] = [
  [
    'Holdings',
    'Each company we invested in directly, one row for each vehicle that holds it, at the latest quarter end.',
  ],
  [
    'Fund commitments',
    "Each sponsor's fund we committed to, one row for each vehicle, at the latest quarter end.",
  ],
  [
    'Cash flows',
    'Every payment on its own date, from the first one. IRR cannot be worked out without them.',
  ],
  [
    'Values',
    'What each holding and fund was worth at each past quarter end, as far back as you have it.',
  ],
  [
    'Company quarters',
    "Each company's own figures: the quarter we invested and every quarter since.",
  ],
  ['Client commitments', 'What each client committed to each vehicle.'],
  [
    'Base cases, Securities',
    'What was planned when we invested, and the shares or notes we hold with their terms.',
  ],
];

export const RULES = [
  'Keep the sheet names and the headings as they are. Row 1 explains the sheet, row 2 has the headings, and records start in row 3, one record in each row.',
  'Copy figures. Never estimate one, round one or fill one in. When the source has no figure, leave the cell empty. Write 0 only where the source says 0.',
  'Two sums are allowed, when every part of them is in the source: twelve months from four quarters, and net debt from debt and cash. Say so in Note or Commentary.',
  'Write whole amounts: 12500000, never 12.5 or 12.5M. Keep each amount in its own currency and name it in Currency. Never convert.',
  'Write dates as 2026-09-30, percentages as 12.5% and multiples as 1.8.',
  'Spell a company, fund, sponsor, vehicle or client the same way on every sheet. When the source uses two names for one company, pick one and put the other in Also known as.',
  'A column with a list takes a value from the Lists sheet. When none fits, write what the source says: the portal asks you once what it means.',
  "A sponsor's fund goes on Fund commitments. A company we invested in directly goes on Holdings.",
  'No totals, no blank rows between records, no merged cells and no formulas.',
  'Say where each row comes from in Note: the file, the sheet and the row, or the page.',
] as const;

/** What the colour of a heading says. */
export const SHADES = [
  { need: 'needed', name: 'Needed', says: 'A row cannot be recorded without it.' },
  {
    need: 'wanted',
    name: 'When you have it',
    says: 'Fill it when the source gives it. Row 1 says where one of several is needed.',
  },
  {
    need: 'later',
    name: 'Next',
    says: 'The portal reads these columns and sheets in the next version, and until then leaves them out and says so. Fill them if you have the data.',
  },
] as const;

export const PAPERS =
  'Keep them as files and add them in the portal as they are. Nothing in them has to be typed in here.';
export const WHERE_NEXT =
  'Field guide says what every column means, with an example. Lists has the values to choose from.';

/* ---- The sheet "Field guide" ---- */

/** How a value of each type is written. A column with a list names its values instead. */
export const HOW_TO_WRITE: Readonly<Record<LaterColumn['type'], string>> = {
  text: 'Text.',
  name: 'The name, spelled the same on every sheet.',
  amount: 'The whole amount: 12500000. Never 12.5 or 12.5M.',
  signed: 'The whole amount, with a minus sign when it is negative: -250000.',
  number: 'A number, with its decimals.',
  quantity: 'A number, with its decimals.',
  percent: 'A percentage: 12.5%.',
  multiple: 'A number: 1.8.',
  count: 'A whole number.',
  year: 'Four digits.',
  date: 'Year, month, day: 2026-09-30.',
  quarter_end: 'The last day of a calendar quarter: 2026-09-30.',
  currency: 'Three letters: USD, EUR, GBP.',
  country: 'The name of a country, or its two letters: US.',
  email: 'An email address.',
  flag: 'Yes or No.',
  term: 'A value from Lists.',
};

/* ---- The page that goes with it ---- */

/**
 * What a team hands to its own assistant together with the workbook. The list it asks for at the
 * end is what the portal holds its reading against (control-totals.ts of @pb/validation).
 */
export const instructions = (): string => `# Fill the Portfolio Beach entry workbook

You have a blank workbook, "${ENTRY_WORKBOOK_NAME}", and my source files. Return that same workbook with my data in it, and a short list of what you could not place.

## Before you fill anything

1. Read the sheets "Read me", "Field guide" and "Lists" in the blank workbook. They say what every column means, how to write it and which values it takes.
2. List every sheet in my source files: how many rows it has, what one row is, the date of its figures, whether amounts are whole, in thousands or in millions, and which entry sheet it goes to. Mark anything you had to guess, and ask me about those before you go on.

## Rules

- Write only what a source file says. Never estimate, round, convert or fill a gap. When the source has no value, leave the cell empty. Write 0 only where the source says 0.
- You may do two sums, only when every part is in the source: twelve months from four quarters, and net debt from debt less cash. Say so in Note or Commentary.
- Write whole amounts. When a source is in thousands or millions, write the amount out: 12.5 in millions is 12500000.
- Keep every amount in its own currency and name it in Currency. Never convert.
- Write dates as 2026-09-30, percentages as 12.5% and multiples as 1.8.
- Use one spelling for each company, fund, sponsor, vehicle and client on every sheet. When the source has two names for one company, pick one and put the other in "Also known as".
- Where a column has a list, use a value from "Lists". When none fits, write the source's own word.
- Keep the sheet names, the headings and their order. Records start in row 3. Leave rows 1 and 2 as they are. No formulas, totals, merged cells or blank rows between records.
- In Note, say where the row comes from: the file, the sheet and the row, or the page.

## Sheet by sheet

Work in this order: Vehicles, Clients, Sponsors, Sponsor funds, Companies, Client commitments, Fund commitments, Holdings, Fund holdings, Cash flows, Values, Company quarters, then the rest. If it is too much for one answer, return the workbook with the sheets you finished and say which are left.

- **Holdings**: one row for each company and each of our vehicles that holds it, all figures at one date, the latest. Sold investments belong here too, with their exit date.
- **Fund commitments**: one row for each sponsor's fund and each of our vehicles. A fund never goes on Holdings.
- **Cash flows**: one row for each payment, on the day it was paid. Never net two payments and never add up a month or a quarter. A contribution is money we paid, a distribution is money we received. Amounts are positive: the type says which way the money went.
- **Values**: one row for each holding or fund and each past quarter end.
- **Company quarters**: one row for each company and quarter. The quarter we invested has Yes in "At entry".
- **Securities** and **Security rights**: one row for each class of shares or notes, and one for each right. Take terms from the documents or from my source, never from what is usual.

One workbook can have up to 10,000 records. Split a larger one into two workbooks.

## When you are done

1. For each sheet, give the number of rows and the sum of each amount column, beside the same count and sum from the source. Explain every difference. Give it as one table with the columns Sheet, Column, Currency, Workbook and Source, and a line with Rows under Column for each count. I paste it into the portal, which holds it against what it read.
2. List what you left out and why, the names you were not sure are the same, and every figure on which two sources disagree, with both values.
3. Return the workbook as .xlsx. If you cannot write a workbook, return one CSV file for each sheet, named as the sheet, with the headings in the first row.
`;
