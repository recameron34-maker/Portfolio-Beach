import { dealStage, isRelationKind } from '@pb/contracts';
import type { Taxonomy } from '@pb/contracts';
import {
  BOOK_KIND_ORDER,
  BOOK_KIND_SPECS,
  ENTRY_EXPLAINS,
  LATER_LISTS,
  LATER_SHEETS,
  laterSheets,
} from '@pb/validation';
import { writeStyledWorkbook } from '@pb/xlsx';
import type { ColumnChoices, StyledCell, StyledSheetInput } from '@pb/xlsx';
import { joinList } from '../../lib/format.js';
import {
  HELPS_MOST,
  HOW_TO_WRITE,
  LEAD,
  PAPERS,
  RULES,
  SHADES,
  TITLE,
  WHERE_NEXT,
} from './entry-words.js';
import { columnsOf, fieldsGiven, HEADING_SHADES, recordSheet, sheetOfKind } from './workbook.js';
import type { Column } from './workbook.js';

/*
 * The entry workbook: what a team without files of its own fills in, by hand or with its own
 * assistant (decision 0041, D23). It is the workbook teams were given on 2026-12-22, sheet for
 * sheet: one that says how to fill it, one for each kind of record with a line that explains it
 * over its headings, the sheets that no kind stands for yet, the field guide and the lists. What a
 * field is comes from the registry and what a list holds from the lists on record, so neither is
 * written here a second time.
 */

/* ---- The lists ---- */

/** The lists the sheets were given out with, in their order, by the words over each. */
const LIST_TITLES: Readonly<Record<string, string>> = {
  vehicle_type: 'Vehicle type',
  deal_type: 'Deal type',
  sector: 'Sector',
  geography: 'Geography',
  strategy: 'Strategy',
  sponsor_tier: 'Sponsor tier',
  flow_type: 'Cash flow type',
  notice_type: 'Notice type',
  valuation_method: 'Valuation method',
  flag: 'Yes or no',
  deal_stage: 'Deal stage',
  security_type: 'Security type',
  preference_base: 'Preference on',
  participation: 'Participation',
  dividend_form: 'Dividend form',
  compounding: 'Compounding',
  accrued_on_conversion: 'Accrued on conversion',
  anti_dilution: 'Anti-dilution',
  right_type: 'Security right',
};

interface List {
  title: string;
  values: readonly string[];
}
type Lists = ReadonlyMap<string, List>;

/** The list a column takes its values from. */
const listOf = ({ type, domain }: Column): string | null =>
  type === 'flag' ? 'flag' : (domain ?? null);

/** "Commitment basis", for a list that was not among the first ones. */
const inWords = (domain: string): string =>
  `${domain.charAt(0).toUpperCase()}${domain.slice(1).replaceAll('_', ' ')}`;

/** Every list a column of the workbook takes its values from, as it stands on record. */
function listsOf(sheets: readonly Sheet[], { domains }: Taxonomy): Lists {
  const used = new Set(sheets.flatMap(({ columns }) => columns.flatMap((c) => listOf(c) ?? [])));
  const known = Object.keys(LIST_TITLES).filter((domain) => used.has(domain));
  const order = [...known, ...[...used].filter((domain) => !(domain in LIST_TITLES))];
  return new Map(
    order.map((domain): [string, List] => {
      const terms = domains.find((one) => one.domain === domain)?.terms ?? [];
      const onRecord = [...terms]
        .filter(({ active }) => active)
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map(({ label }) => label);
      const values =
        domain === 'flag'
          ? ['Yes', 'No']
          : domain === 'deal_stage'
            ? dealStage.options
            : onRecord.length > 0
              ? onRecord
              : (LATER_LISTS[domain] ?? []);
      return [domain, { title: LIST_TITLES[domain] ?? inWords(domain), values }];
    }),
  );
}

/* ---- The sheets of records ---- */

interface Sheet {
  name: string;
  columns: readonly Column[];
  /** The records on it are read; false for a sheet that no kind stands for yet. */
  isRead: boolean;
  /** Where it stands among the others. */
  place: number;
  styled: StyledSheetInput;
}

const [READ_ME, FIELD_GUIDE, LISTS] = ENTRY_EXPLAINS;

/** Where a sheet stands that came after the first ones; -1 for one of those, which lead. */
const placeOf = (name: string): number => LATER_SHEETS.findIndex((sheet) => sheet.name === name);

function sheetsOfRecords(): Sheet[] {
  // The people, requests and terms of the clients have a workbook of their own (decision 0041 D40).
  const kinds = BOOK_KIND_ORDER.filter((kind) => !isRelationKind(kind)).map((kind): Sheet => {
    const fields = fieldsGiven(kind, []);
    const { plural: name, readBy } = BOOK_KIND_SPECS[kind];
    return {
      name,
      columns: columnsOf(kind, fields),
      isRead: true,
      // A list that approvers keep was not in that workbook: it stands behind every sheet that was.
      place: readBy === undefined ? placeOf(name) : LATER_SHEETS.length,
      styled: sheetOfKind(kind, fields),
    };
  });
  const later = laterSheets().map(({ name, says, columns: given }): Sheet => {
    const columns = given.map((column): Column => {
      const isNeeded = column.required === true;
      return { ...column, need: isNeeded ? 'needed' : 'wanted', needed: isNeeded ? 'Yes' : '' };
    });
    const needed = joinList(columns.flatMap(({ label, need }) => (need === 'needed' ? label : [])));
    const over = `${says} Needed: ${needed}. The portal reads this sheet next.`;
    return {
      name,
      columns,
      isRead: false,
      place: placeOf(name),
      styled: recordSheet(name, over, columns),
    };
  });
  // In the order of that workbook, whether a kind reads a later sheet by now or not.
  return [...kinds, ...later].sort((a, b) => a.place - b.place);
}

/** The rows a list is offered in, under the headings: as many as a team fills in by hand. */
const OFFERED = { fromRow: 2, toRow: 4999 };

function withChoices({ styled, columns }: Sheet, lists: Lists): StyledSheetInput {
  const places = [...lists.keys()];
  const choices = columns.flatMap((column, at): ColumnChoices[] => {
    const domain = listOf(column);
    const values = domain === null ? [] : (lists.get(domain)?.values ?? []);
    if (domain === null || values.length === 0) return [];
    const list = { sheet: LISTS, column: places.indexOf(domain), fromRow: 1, toRow: values.length };
    return [{ column: at, ...OFFERED, list }];
  });
  return { ...styled, choices };
}

/* ---- The sheets that explain them ---- */

const text = (v: string, style?: 'label' | 'title' | 'note' | 'prose'): StyledCell =>
  style === undefined ? { t: 'text', v } : { t: 'text', v, style };
const EMPTY: StyledCell = { t: 'empty' };

function readMe(): StyledSheetInput {
  const numbered = (rows: readonly (readonly StyledCell[])[]): StyledCell[][] =>
    rows.map((cells, at) => [{ t: 'number', v: String(at + 1), style: 'integer' }, ...cells]);
  return {
    name: READ_ME,
    columnWidths: [4, 26, 110],
    rows: [
      [text(TITLE, 'title')],
      ...LEAD.map((line) => [text(line)]),
      [],
      [text('What helps most, in this order', 'label')],
      ...numbered(HELPS_MOST.map(([what, why]) => [text(what, 'label'), text(why, 'prose')])),
      [],
      [text('Rules', 'label')],
      ...numbered(RULES.map((rule) => [text(rule)])),
      [],
      [text('Headings', 'label')],
      ...SHADES.map(({ need, name, says }): StyledCell[] => [
        EMPTY,
        { t: 'text', v: name, style: need },
        text(says, 'prose'),
      ]),
      [],
      [text('Statements, notices and reports in PDF', 'label')],
      [text(PAPERS)],
      [],
      [text(WHERE_NEXT)],
    ],
  };
}

const GUIDE = [
  ['Sheet', 26],
  ['Column', 32],
  ['Needed', 30],
  ['What it is', 62],
  ['How to write it', 52],
  ['Example', 40],
  ['Read', 8],
] as const;

function fieldGuide(sheets: readonly Sheet[], lists: Lists): StyledSheetInput {
  const lineOf = ({ name, isRead }: Sheet, column: Column): StyledCell[] => {
    const domain = listOf(column);
    const values = domain === null ? [] : (lists.get(domain)?.values ?? []);
    const how =
      column.type !== 'flag' && values.length > 0
        ? `One of: ${values.join('; ')}.`
        : HOW_TO_WRITE[column.writtenAs ?? column.type];
    return [
      text(name),
      text(column.label, 'label'),
      text(column.needed, 'prose'),
      text(column.means, 'prose'),
      text(how, 'prose'),
      text(column.example ?? values[0] ?? '', 'prose'),
      text(isRead && column.need !== 'later' ? 'Now' : 'Next'),
    ];
  };
  return {
    name: FIELD_GUIDE,
    columnWidths: GUIDE.map(([, width]) => width),
    frozenRows: 1,
    rows: [
      GUIDE.map(([v]) => ({ t: 'text', v, style: 'needed' })),
      ...sheets.flatMap((sheet) => sheet.columns.map((column) => lineOf(sheet, column))),
    ],
  };
}

function listSheet(lists: Lists): StyledSheetInput {
  const all = [...lists.values()];
  const deepest = Math.max(0, ...all.map(({ values }) => values.length));
  return {
    name: LISTS,
    columnWidths: all.map(({ title, values }) =>
      Math.max(...[title, ...values].map((one) => one.length + 3)),
    ),
    frozenRows: 1,
    rows: [
      all.map(({ title }) => ({ t: 'text', v: title, style: 'needed' })),
      ...Array.from({ length: deepest }, (_, at) =>
        all.map(({ values }) => (values[at] === undefined ? EMPTY : text(values[at]))),
      ),
    ],
  };
}

export function entrySheets(taxonomy: Taxonomy): StyledSheetInput[] {
  const sheets = sheetsOfRecords();
  const lists = listsOf(sheets, taxonomy);
  return [
    readMe(),
    ...sheets.map((sheet) => withChoices(sheet, lists)),
    fieldGuide(sheets, lists),
    listSheet(lists),
  ];
}

export const entryWorkbook = (taxonomy: Taxonomy): Uint8Array =>
  writeStyledWorkbook({ sheets: entrySheets(taxonomy), headings: HEADING_SHADES });
