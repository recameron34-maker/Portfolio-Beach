import { D } from '@pb/calc';
import type { BookFinding, BookKind } from '@pb/contracts';
import { parseCellReference } from '@pb/xlsx';
import { normalizeName } from '../linking.js';
import { isMeasure, isMoney } from './columns.js';
import type { BookField } from './kinds.js';
import type { UnsaidCurrency } from './reading.js';
import { inSentence, listed, moneyWords, say, spans, upper } from './say.js';
import { DAY_OF } from './sections.js';

/*
 * The lines of one position (decision 0041, D7). A schedule can have a line for each security of
 * a company, or for each purchase. The record keeps one figure for the position, and the first
 * line would stand for all of it, so the lines are added up: only when something on them says
 * that they are parts, and never across currencies.
 */

/** One value of a row, with the cell it came from. */
export interface Filled {
  field: BookField;
  value: string | null;
  cell: string | null;
}

/** A row that can be a part of a position. */
export interface PositionLine {
  /** As the spreadsheet counts rows. */
  row: number;
  values: Map<string, Filled>;
  findings: BookFinding[];
  /** Which security it says it is. */
  part: string | null;
  /** Set where nothing in the file says what its amounts are in. */
  unsaid?: UnsaidCurrency | undefined;
}

/** Rows that were added to another one, or that another one has added up already. */
export interface AddedLine<Line extends PositionLine> {
  line: Line;
  reason: string;
  /** The line of the company over it, where that is what the position is read from. */
  lead?: Line;
}

/** What two lines of one position cannot say differently. */
const OF_WHOM = ['company', 'investmentNumber', 'vehicle', 'client', 'fund', 'sponsor', 'dealType'];

const valueOf = ({ values }: PositionLine, key: string): string | null =>
  values.get(key)?.value ?? null;

/** What the file leaves open of the currency of a position: what it does of its lines, unless one of them names it. */
const openIn = (lines: readonly PositionLine[]): UnsaidCurrency | undefined =>
  lines.some((line) => line.unsaid === undefined && valueOf(line, 'currency') !== null)
    ? undefined
    : lines.find(({ unsaid }) => unsaid !== undefined)?.unsaid;

/** What shows that some lines are different parts: their securities, or the days they were bought. */
function toldBy(lines: readonly PositionLine[]): 'part' | 'entryDate' | null {
  const areApart = (says: readonly (string | null)[]): boolean =>
    says.every((text) => text !== null) &&
    new Set(says.map((text) => normalizeName(text ?? ''))).size === says.length;
  if (areApart(lines.map(({ part }) => part))) return 'part';
  return areApart(lines.map((line) => valueOf(line, 'entryDate'))) ? 'entryDate' : null;
}

/** The lines of one position, with what they say together of its day and of whose it is. */
interface Group<Line extends PositionLine> {
  /** Its place among them, in the order of the sheet. */
  at: number;
  lines: Line[];
  says: (string | null)[];
}

/** The lines of each position, in the order of the sheet. */
function groupsOf<Line extends PositionLine>(kind: BookKind, lines: readonly Line[]): Line[][] {
  const keys = [DAY_OF[kind] ?? '', ...OF_WHOM];
  const groups: Group<Line>[] = [];
  // By name and by day: a history has one name on thousands of days, each a position of its own.
  const named = new Map<string, Map<string | null, Group<Line>[]>>();
  for (const line of lines) {
    const says = keys.map((key) => {
      const value = valueOf(line, key);
      return value === null ? null : normalizeName(value);
    });
    const [day = null, company = null, number = null] = says;
    const name = company ?? number;
    const days =
      (name === null ? null : named.get(name)) ?? new Map<string | null, Group<Line>[]>();
    if (name !== null) named.set(name, days);
    // A line that does not say its day can be of any, and one that does of a line that does not.
    const near = [...(day === null ? days.keys() : [day, null])]
      .flatMap((one) => days.get(one) ?? [])
      .sort((a, b) => a.at - b.at);
    const own = near.find((group) =>
      group.says.every((said, i) => said === null || says[i] === null || said === says[i]),
    );
    if (own === undefined) {
      const group = { at: groups.length, lines: [line], says };
      groups.push(group);
      const same = days.get(day);
      if (same === undefined) days.set(day, [group]);
      else same.push(group);
    } else {
      own.lines.push(line);
      own.says = own.says.map((said, i) => said ?? says[i] ?? null);
    }
  }
  return groups.map((group) => group.lines);
}

/** Cells that stand under or beside each other as a range, and any others by name. */
export function cellsOf(cells: readonly string[]): string {
  const at = cells.map(parseCellReference);
  const [first = null] = at;
  const isRun = (down: number): boolean =>
    at.every(
      (cell, i) =>
        cell !== null &&
        cell.row === (first?.row ?? 0) + i * down &&
        cell.column === (first?.column ?? 0) + i * (1 - down),
    );
  const isRange = cells.length > 1 && (isRun(1) || isRun(0));
  return isRange ? `${cells[0] ?? ''}:${cells.at(-1) ?? ''}` : cells.join(', ');
}

const rowsOf = (lines: readonly PositionLine[]): string => {
  const rows = [...new Set(lines.map(({ row }) => row))];
  return `${rows.length === 1 ? 'row' : 'rows'} ${spans(rows)}`;
};
/** Whether they all stand on one row of the sheet, as columns side by side do. */
const areOnOneRow = (lines: readonly PositionLine[]): boolean =>
  new Set(lines.map(({ row }) => row)).size === 1;

/** What several lines say of one field, as the position has it, with what there is to say of that. */
function together(
  field: BookField,
  lines: readonly PositionLine[],
): { filled: Filled; findings: BookFinding[] } {
  const { key, label, type } = field;
  const all = lines.flatMap((line) => {
    const filled = line.values.get(key);
    return filled === undefined || filled.value === null
      ? []
      : [{ line, value: filled.value, cell: filled.cell }];
  });
  const [first] = all;
  const none: Filled = { field, value: null, cell: null };
  if (first === undefined) return { filled: lines[0]?.values.get(key) ?? none, findings: [] };
  const asIs: Filled = { field, value: first.value, cell: first.cell };
  const distinct = new Set(all.map(({ value }) => value));
  if (isMoney(field)) {
    const value = all.reduce((sum, one) => sum.plus(one.value), D('0')).toFixed(2);
    const cells = all.flatMap(({ cell }) => cell ?? []);
    const filled = { field, value, cell: cells.length === 0 ? null : cellsOf(cells) };
    const lacking = lines.filter((line) => valueOf(line, key) === null);
    if (lacking.length === 0) return { filled, findings: [] };
    const gives = lacking.length === 1 ? 'gives' : 'give';
    const isOneRow = areOnOneRow(lines);
    const which = isOneRow
      ? `${lacking.length === 1 ? 'One' : String(lacking.length)} of the ${String(lines.length)} entries on ${rowsOf(lines)}`
      : upper(rowsOf(lacking));
    const message = `${which} ${gives} no ${inSentence(label)}, so the ${inSentence(label)} added up is without ${lacking.length === 1 ? 'it' : 'them'}.`;
    // The empty cell stands in the column the others are in.
    const [letters] = /^[A-Z]+/.exec(first.cell ?? '') ?? [];
    const at = letters === undefined || isOneRow ? null : `${letters}${lacking[0]?.row ?? ''}`;
    return { filled, findings: [say('lines_lack', 'warning', message, key, at)] };
  }
  if (type === 'date') {
    const byDay = [...all].sort((a, b) => (a.value < b.value ? -1 : 1));
    // It is over only once every part of it is.
    if (key === 'exitDate' && all.length < lines.length) return { filled: none, findings: [] };
    const chosen = key === 'exitDate' ? byDay.at(-1) : byDay[0];
    return {
      filled: { field, value: chosen?.value ?? null, cell: chosen?.cell ?? null },
      findings: [],
    };
  }
  const isOfLine = isMeasure(field);
  // A return on one line of several is that line's, not the position's.
  if (distinct.size === 1 && (!isOfLine || all.length === lines.length))
    return { filled: asIs, findings: [] };
  if (key === 'note') return { filled: { ...asIs, value: [...distinct].join('; ') }, findings: [] };
  if (type === 'name' || type === 'text') return { filled: asIs, findings: [] };
  const message = isOfLine
    ? `The ${inSentence(label)} is given line by line, so none is read for the position.`
    : `The lines give different values for the ${inSentence(label)}, so none is read for the position.`;
  return {
    filled: none,
    findings: [
      say(isOfLine ? 'lines_own' : 'lines_differ', isOfLine ? 'note' : 'warning', message, key),
    ],
  };
}

/** The lines of one position as its first one, with their figures added up. */
function addUp<Line extends PositionLine>(
  lines: readonly Line[],
  first: Line,
  by: 'part' | 'entryDate',
): Line {
  const keys = new Map(
    lines.flatMap(({ values }) => [...values].map(([key, { field }]) => [key, field])),
  );
  const values = new Map<string, Filled>();
  const findings: BookFinding[] = [];
  for (const [key, field] of keys) {
    const { filled, findings: said } = together(field, lines);
    values.set(key, filled);
    findings.push(...said);
  }
  const rows = areOnOneRow(lines)
    ? `The ${String(lines.length)} entries on ${rowsOf(lines)}`
    : upper(rowsOf(lines));
  const added =
    by === 'part'
      ? say(
          'lines_added',
          'note',
          `${rows} are added up as one position: ${listed(lines.map(({ part }) => `"${part ?? ''}"`))}.`,
        )
      : say(
          'lines_added',
          'warning',
          `${rows} are added up as one position, because they give ${lines.length === 2 ? 'two' : lines.length} investment dates: ${listed(lines.map((line) => valueOf(line, 'entryDate') ?? ''))}. Leave one out if it is not a purchase of its own.`,
        );
  return {
    ...first,
    values,
    findings: once([added, ...findings, ...lines.flatMap(({ findings: own }) => own)]),
    unsaid: openIn(lines),
  };
}

/** The one line of the company over the lines of its securities, or null. */
function leadOf<Line extends PositionLine>(
  group: readonly Line[],
): { lead: Line; parts: Line[] } | null {
  const parts = group.filter(({ part }) => part !== null);
  const [lead, ...others] = group.filter(({ part }) => part === null);
  return lead === undefined || others.length > 0 || parts.length === 0 ? null : { lead, parts };
}

/** The amounts that a line of the company leaves to the lines of its securities. */
const leftTo = (lead: PositionLine, parts: readonly PositionLine[]): BookField[] =>
  [...new Map(parts.flatMap(({ values }) => [...values])).values()]
    .map(({ field }) => field)
    .filter(
      (field) =>
        isMoney(field) &&
        valueOf(lead, field.key) === null &&
        parts.some((line) => valueOf(line, field.key) !== null),
    );

const currenciesOf = (lines: readonly PositionLine[]): string[] => [
  ...new Set(lines.flatMap((line) => valueOf(line, 'currency') ?? [])),
];

/**
 * Gives a line of the company what only its securities say: their figures added up, and their day.
 * It is done before anything is said to be missing, and never across currencies. What is left are
 * the lines somebody has to answer for: a security leaves its vehicle and its day to that line.
 */
export function takeFromParts<Line extends PositionLine>(
  kind: BookKind,
  lines: readonly Line[],
): readonly Line[] {
  if (!lines.some(({ part }) => part !== null)) return lines;
  const led = new Set<Line>();
  for (const group of groupsOf(kind, lines)) {
    const { lead, parts = [] } = leadOf(group) ?? {};
    if (lead === undefined || currenciesOf(group).length > 1) continue;
    for (const part of parts) led.add(part);
    const taken = leftTo(lead, parts);
    const fields = new Map(parts.flatMap(({ values }) => [...values]));
    for (const [key, { field }] of fields) {
      if (valueOf(lead, key) !== null) continue;
      // A cell of its own that could not be read says so, and is not passed over.
      if (lead.findings.some((said) => said.severity === 'error' && said.field === key)) continue;
      const { filled, findings } = together(field, parts);
      if (key === 'currency') lead.unsaid = openIn(parts);
      lead.values.set(key, filled);
      lead.findings.push(...findings);
    }
    if (taken.length === 0) continue;
    const what = listed(taken.map(({ label }) => `the ${inSentence(label)}`));
    const how =
      parts.length > 1
        ? `${taken.length > 1 ? 'they are' : 'it is'} added up from its securities`
        : `${taken.length > 1 ? 'they are' : 'it is'} read from its security`;
    const message = `Row ${lead.row} does not give ${what} itself: ${how} on ${rowsOf(parts)}.`;
    lead.findings.push(say('lines_added', 'note', message));
  }
  return lines.filter((line) => !led.has(line));
}

/** Findings without the ones that say the same of the same thing, as each line does of the sheet. */
function once(findings: readonly BookFinding[]): BookFinding[] {
  const said = new Set<string>();
  return findings.filter(({ code, message, field, cell }) => {
    const key = [code, message, field, cell].join('|');
    if (said.has(key)) return false;
    said.add(key);
    return true;
  });
}

/** A line of the company over the lines of its securities: whether they add up to it. */
function checkLead<Line extends PositionLine>(lead: Line, parts: readonly Line[]): BookFinding[] {
  for (const [key, { field, value, cell }] of lead.values) {
    const own = parts.flatMap((line) => valueOf(line, key) ?? []);
    if (!isMoney(field) || value === null || own.length === 0) continue;
    const sum = own.reduce((all, one) => all.plus(one), D('0'));
    if (sum.eq(value)) continue;
    const label = inSentence(field.label);
    const where = parts.every(({ row }) => row < lead.row) ? 'over' : 'under';
    const message = `Row ${lead.row} gives a ${label} of ${moneyWords(value)}, and its securities on ${rowsOf(parts)} add up to ${moneyWords(sum.toFixed(2))}. Leave out row ${lead.row} or the rows ${where} it, whichever is wrong.`;
    return [say('lines_disagree', 'error', message, key, cell)];
  }
  return [];
}

/**
 * The positions some lines are of. What does not say that it is a part stays a line of its own,
 * and so do two that say the same: they are the same thing twice, or one of them is wrong.
 */
export function positionsOf<Line extends PositionLine>(
  kind: BookKind,
  lines: readonly Line[],
): { lines: Line[]; added: AddedLine<Line>[] } {
  // Nothing says of any line that it is a part, as in most sheets: each is a position as it stands.
  if (!lines.some((line) => line.part !== null || valueOf(line, 'entryDate') !== null))
    return { lines: [...lines], added: [] };
  const kept = new Map<Line, Line>();
  const added: AddedLine<Line>[] = [];
  for (const group of groupsOf(kind, lines)) {
    const [first] = group;
    if (first === undefined) continue;
    const led = leadOf(group);
    const currencies = currenciesOf(group);
    if (led !== null && (currencies.length <= 1 || leftTo(led.lead, led.parts).length === 0)) {
      const { lead, parts } = led;
      const isTaken = lead.findings.some(({ code }) => code === 'lines_added');
      kept.set(lead, {
        ...lead,
        findings: [...checkLead(lead, parts), ...lead.findings],
        unsaid: openIn(group),
      });
      const reason = `It is one security of the position on row ${lead.row}, ${isTaken ? 'and is added to it' : 'which has it added up already'}.`;
      added.push(...parts.map((line) => ({ line, reason, lead })));
      continue;
    }
    const by = led !== null ? 'part' : group.length > 1 ? toldBy(group) : null;
    if (by === null || currencies.length > 1) {
      const message = `${upper(rowsOf(group))} are lines of one position in ${listed(currencies)}, so they cannot be added up. Give the position on one row, in one currency.`;
      const apart = by === null ? [] : [say('lines_apart', 'error', message, 'currency')];
      for (const line of group) kept.set(line, { ...line, findings: [...apart, ...line.findings] });
      continue;
    }
    kept.set(first, addUp(group, first, by));
    const reason = `It is another line of the position on row ${first.row}, and is added to it.`;
    added.push(...group.slice(1).map((line) => ({ line, reason })));
  }
  return { lines: lines.flatMap((line) => kept.get(line) ?? []), added };
}
