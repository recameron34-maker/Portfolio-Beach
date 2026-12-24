import { D } from '@pb/calc';
import type { IsoDate } from '@pb/calc';
import { isSold, sortedBy } from './companies.js';
import { datesIn, isMonth, lastDayOf, readBothWays } from './dates.js';
import type { Fact } from './facts.js';
import { CAME_BACK } from './headings.js';
import { dateFigure, foundAt, gap } from './reading.js';
import type { Found, ReadFigure } from './reading.js';
import type { Sheet } from './sheet.js';
import type { Beside, Row, Section } from './tables.js';
import { plainWords } from './words.js';

/*
 * What a schedule of investments says of a company beside what it cost and what it is worth: since
 * when the fund has held it, what it does and where it is. A column gives it under a heading of its
 * own, or the words over a group of rows do: "Healthcare", "North America". What neither says stays
 * a gap: nothing is taken from the name of a company.
 */

export type Detail = 'since' | 'sector' | 'place';
export type Details = Record<Detail, ReadFigure>;

/** The day a fund first put money into a company, and none on which it sells, is paid back or looks. */
const FIRST =
  /\b(?:acqui\w*|invest\w*|purchas\w*|entry|entered|clos(?:e|ed|ing)|initial|original|first|since|held)\b/i;
const NOT_FIRST =
  /\b(?:exit\w*|s[oa]ld|sale|reali[sz]\w*|matur\w*|expir\w*|due|valuation|report\w*|last|latest|recent|follow|add-?ons?|vintage)\b/i;
const SECTOR = /\b(?:sub-?)?(?:sectors?|industr(?:y|ies))\b/i;
const PLACE =
  /\b(?:countr(?:y|ies)|locations?|geograph\w*|regions?|headquarter\w*|hq|domiciles?|head offices?|based in)\b/i;

const isOver: Readonly<Record<Detail, (heading: string) => boolean>> = {
  since: (heading) => FIRST.test(heading) && !NOT_FIRST.test(heading),
  sector: (heading) => SECTOR.test(heading),
  place: (heading) => PLACE.test(heading),
};

/** The words over a group of rows that say what its companies do or where they are. */
export interface Groups {
  sector: string | null;
  place: string | null;
  /** They are those the fund has sold. */
  sold: boolean;
}
export const NO_GROUPS: Groups = { sector: null, place: null, sold: false };

/**
 * What the groups of a list are, row by row. A place stands over the sectors in it until its total:
 * "Total Healthcare" ends the sector alone, and a total of no name ends both.
 */
export function groupsOf(rows: readonly Row[], isTotal: (row: Row) => boolean): Groups[] {
  let open = NO_GROUPS;
  let section: Section | null = null;
  return rows.map((row) => {
    if (row.section !== section) {
      section = row.section;
      for (const text of section.texts) {
        const group = sortedBy(text);
        const sold = isSold(text);
        if (sold !== null) open = { ...NO_GROUPS, sold };
        else if (group?.by === 'place') open = { ...open, place: group.text, sector: null };
        else if (group !== null) open = { ...open, sector: group.text };
      }
    }
    const own = open;
    if (isTotal(row)) open = isTotalOf(row, open.sector) ? { ...open, sector: null } : NO_GROUPS;
    return own;
  });
}
const isTotalOf = ({ label }: Row, group: string | null): boolean => {
  const words = plainWords(label.text);
  return group !== null && plainWords(group).every((word) => words.includes(word));
};

/** No value left, and something came back: the row of a company that is sold, wherever it stands. */
export function cameBack({ figures }: Row, value: { fact: Pick<Fact, 'value'> } | null): boolean {
  if (value === null || !D(value.fact.value ?? '0').isZero()) return false;
  return figures.some(
    ({ heading, amount }) =>
      CAME_BACK.test(heading.text) && amount.value !== null && D(amount.value).gt('0'),
  );
}

/** What a row of a schedule says beside its figures. */
export function detailsOf(row: Row, groups: Groups, page: number, sheet: Sheet): Details {
  const words = (key: 'sector' | 'place'): ReadFigure => {
    const cell = cellOf(row, key);
    if (cell !== null) return said(cell.text, foundIn(row, cell, sheet));
    const over = groups[key];
    return over === null ? gap() : said(over, { page, quote: over });
  };
  return { since: sinceOf(row, sheet), sector: words('sector'), place: words('place') };
}

const cellOf = ({ beside }: Row, key: Detail): Beside | null =>
  beside.find(({ heading, text }) => isOver[key](heading) && /[\p{L}\d]/u.test(text)) ?? null;
const foundIn = (row: Row, { from, end }: Beside, { paper }: Sheet): Found =>
  foundAt(paper.lines, row.parts, row.at, { from, end });
const said = (text: string, { page, quote }: Found): ReadFigure => ({
  ...gap(),
  ...{ value: text, page, quote, sure: true, why: null },
});

/** "03/2022": a month and its year in digits. */
const IN_DIGITS = /^(\d{1,2})[/.-](\d{4})$/;
const NO_MONTH = 'It names no month.';

/** The day a fund first invested. A month alone is kept by its last day, and says so; a quarter or a year says too little. */
function sinceOf(row: Row, sheet: Sheet): ReadFigure {
  const cell = cellOf(row, 'since');
  if (cell === null) return gap();
  const found = foundIn(row, cell, sheet);
  const dated = (iso: IsoDate, why: string | null, isOfMonth: boolean): ReadFigure => ({
    ...dateFigure(iso, found, why),
    ...(isOfMonth ? { monthOnly: true } : {}),
  });
  const [, month = '', year = ''] = IN_DIGITS.exec(cell.text.trim()) ?? [];
  const last = month === '' ? null : lastDayOf(Number(year), Number(month));
  if (last !== null) return dated(last, null, true);
  const [date, second] = datesIn(cell.text, sheet.manner.order);
  if (date === undefined || second !== undefined || (!date.exact && !isMonth(date)))
    return gap(NO_MONTH, found);
  const why = date.other === null ? null : readBothWays(date.iso, date.other);
  return dated(date.iso, why, !date.exact);
}
