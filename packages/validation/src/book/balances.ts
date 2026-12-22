import type { BookFinding } from '@pb/contracts';
import { OF_A_PERIOD } from './columns.js';
import type { Line } from './figure-rows.js';
import { fieldsOfHeading, readHeading } from './headings.js';
import type { Heading } from './headings.js';
import { say } from './say.js';

/*
 * Which balance of an account is which (decision 0041, D7), where its figures stand under each
 * other. One can say its day and no more: "Net asset value as of June 30, 2026" before what moved,
 * and the same of September 30 behind it. The first is the opening balance, and the day of the
 * second is the one of the statement. With more that moved behind that, it opens the next one.
 */

const OPENING = readHeading('Opening balance');

const fieldOf = ({ heading }: Line): string =>
  fieldsOfHeading('statement', heading)[0]?.field ?? '';
const saysADay = ({ period, yearless }: Heading): boolean => period !== null || yearless !== null;
const isOfTheEnd = ({ key }: Heading): boolean => /\b(?:end|closing)\b/.test(key);
const asOpening = ({ text, unit, currency }: Heading): Heading => ({
  ...OPENING,
  text,
  unit,
  currency,
});
/** The balances of several days are one figure, once each has its day. */
const withoutDay = (heading: Heading): Heading => ({
  ...heading,
  key: heading.core,
  period: null,
  yearless: null,
});

/** Where the figures of the rows stand, and what the amounts of a row are. */
interface Around {
  column: number;
  amountsOf: (row: number) => string;
}

/** Whether some balances with what moved between them are each the opening one of what follows. */
function areInTurn(balances: readonly Line[], { amountsOf }: Around): boolean {
  const [first, second] = balances;
  if (first === undefined || second === undefined) return false;
  const days = balances.map(({ heading }) => heading.period);
  if (days.every((day) => day !== null))
    return days.every((day, i) => i === 0 || day > (days[i - 1] ?? ''));
  if (balances.length > 2 || isOfTheEnd(first.heading)) return false;
  if (saysADay(first.heading)) return true;
  // Without a day the first can also be the closing balance in a summary over the account.
  const isAlike = first.heading.key === second.heading.key || isOfTheEnd(second.heading);
  return (isAlike || saysADay(second.heading)) && amountsOf(first.row) !== amountsOf(second.row);
}

/** The lines of one account with the day of each, and with its opening balance read as one. */
function settled(
  own: readonly Line[],
  around: Around,
  findings: BookFinding[],
): ReadonlyMap<Line, Line[]> {
  const fields = own.map(fieldOf);
  const ends: number[] = [];
  fields.forEach((field, at) => {
    const between = fields.slice((ends.at(-1) ?? at) + 1, at);
    if (field !== 'value') return;
    if (ends.length === 0 || between.some((one) => OF_A_PERIOD.has(one))) ends.push(at);
  });
  const balances = ends.flatMap((at) => own[at] ?? []);
  const inTurn = !fields.includes('opening') && areInTurn(balances, around);
  const [over = null] = own.map(({ day }) => day);
  const dayOf = (line: Line | undefined): Line['day'] => {
    const { period = null, text = '' } = line?.heading ?? {};
    if (line === undefined || period === null || period === over?.day) return over;
    const at = { row: line.row, column: around.column };
    return { day: period, text, at, ofAYear: false, start: null };
  };
  const latest = own
    .filter((_, at) => fields[at] === 'value')
    .reduce<Line | undefined>(
      (last, line) => ((line.heading.period ?? '') > (last?.heading.period ?? '') ? line : last),
      undefined,
    );
  if (!inTurn) return new Map(own.map((line) => [line, [{ ...line, day: dayOf(latest) }]]));

  const [first, second] = balances;
  if (first !== undefined && second !== undefined && !saysADay(first.heading))
    findings.push(
      say(
        'opening_taken',
        'note',
        `Row ${first.row + 1} ("${first.heading.text}") is read as the opening balance, because what moved stands between it and row ${second.row + 1} ("${second.heading.text}").`,
      ),
    );
  return new Map(
    own.map((line, at) => {
      const next = ends.find((end) => end > at);
      const closing = next === undefined ? balances.at(-1) : own[next];
      const isEnd = ends.indexOf(at);
      const opens = { ...line, heading: asOpening(line.heading), day: dayOf(closing) };
      const closes = { ...line, heading: withoutDay(line.heading), day: dayOf(line) };
      // The figures over and under all of it are those of the last day.
      if (at < (ends[0] ?? 0)) return [line, [{ ...line, day: dayOf(balances.at(-1)) }]];
      if (isEnd === 0) return [line, [opens]];
      if (isEnd < 0) return [line, [{ ...line, day: dayOf(closing) }]];
      return [line, next === undefined ? [closes] : [closes, opens]];
    }),
  );
}

/** The lines of each account of a sheet: of one investment, and of one day where lines over them give it. */
function accountsOf(lines: readonly Line[]): Line[][] {
  const accounts = new Map<string, Line[]>();
  for (const line of lines) {
    const key = `${line.group.key}\n${line.day?.day ?? line.day?.text ?? ''}`;
    const own = accounts.get(key);
    if (own === undefined) accounts.set(key, [line]);
    else own.push(line);
  }
  return [...accounts.values()];
}

/**
 * The accounts of a sheet. Where the day of the opening balance stands over it and that of the
 * closing one over that, the two are one account, of the second day.
 */
export function accountsIn(lines: readonly Line[]): (readonly Line[])[] {
  const joined: (readonly Line[])[] = [];
  for (const own of accountsOf(lines)) {
    const before = joined.at(-1);
    const isNext = before !== undefined && before[0]?.group.key === own[0]?.group.key;
    const [first, last] = [before ?? [], own].map((lines) => lines.map(fieldOf));
    const isOne =
      first?.includes('opening') === true &&
      !first.includes('value') &&
      last?.includes('value') === true &&
      !last.includes('opening');
    if (!isNext || !isOne) joined.push(own);
    else {
      const day = own[0]?.day ?? null;
      joined.splice(-1, 1, [...before.map((line) => ({ ...line, day })), ...own]);
    }
  }
  return joined;
}

/**
 * The lines of another balance that is worked out in the middle of an account, each with the row
 * of the heading over it: "Unapplied offset balance" begins and ends before the account does.
 */
export function innerBalances(
  lines: readonly Line[],
  headingOver: (row: number) => number | null,
): ReadonlyMap<Line, number> {
  const inner = new Map<Line, number>();
  for (const own of accountsOf(lines)) {
    const fields = own.map(fieldOf);
    const first = fields.indexOf('opening');
    const closes = fields.lastIndexOf('value');
    for (let at = first + 1; first >= 0 && at < closes; at += 1) {
      const heading = fields[at] === 'opening' ? headingOver(own[at]?.row ?? 0) : null;
      if (heading === null || fields.slice(first, at).includes('value')) continue;
      const end = own.findIndex((line, i) => i > at && isOfTheEnd(line.heading));
      if (end < 0 || end >= closes) continue;
      for (const line of own.slice(at, end + 1)) inner.set(line, heading);
      at = end;
    }
  }
  return inner;
}

/** The lines of a sheet of accounts with the day their balances give, each opening one known for it. */
export function withBalances(
  lines: readonly Line[],
  around: Around,
): { lines: Line[]; findings: BookFinding[] } {
  const findings: BookFinding[] = [];
  const read = accountsIn(lines).flatMap((own) =>
    [...settled(own, around, findings).values()].flat(),
  );
  return { lines: read.sort((a, b) => a.row - b.row), findings };
}
