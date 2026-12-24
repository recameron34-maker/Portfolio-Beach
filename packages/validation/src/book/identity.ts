import type { BookKind, BookParty } from '@pb/contracts';
import { contentsOf, isCompanyLike, isFundLike, mostAre } from './contents.js';
import { EITHER_INVESTMENT, fieldsOfHeading, knownHeading } from './headings.js';
import type { Heading } from './headings.js';
import type { KnownSheet } from './ids.js';
import { bookField } from './kinds.js';
import { FileNames } from './names.js';
import { isNoName } from './no-name.js';
import type { Recognition } from './recognize.js';
import { isNote } from './rows.js';
import { IDENTITY } from './sections.js';
import type { GridTable } from './table.js';
import { isGap } from './values.js';

/*
 * Whose names stand in a column (decision 0041, D7), where its heading leaves that open: "Fund"
 * over our own vehicles, "Description" over companies. What another sheet of the file lists a
 * name as settles it; anything less is left for the person to say.
 */

const partyOf = (kind: BookKind, field: string | null): BookParty | undefined =>
  field === null ? undefined : bookField(kind, field)?.party;

/** The parties a heading can name in a kind: "Fund" is a sponsor's, or a vehicle of ours. */
const partiesOf = (kind: BookKind, heading: Heading): BookParty[] => [
  ...new Set(fieldsOfHeading(kind, heading).flatMap(({ field }) => partyOf(kind, field) ?? [])),
];

/**
 * The names a file gives its records, from the columns that give them for certain. A heading
 * that could name two parties counts only for what no plainer one calls something else.
 */
export function namesOf(sheets: readonly KnownSheet[]): FileNames {
  const names = new FileNames();
  const open: [party: BookParty, name: string, others: BookParty[]][] = [];
  for (const { table, recognition } of sheets) {
    const { kind, columns } = recognition;
    if (kind === null) continue;
    // Who is left out by name is no party of the book, whatever the heading over it.
    const left = new Set(columns.flatMap(({ planned }) => [...(planned?.keys() ?? [])]));
    for (const { field, strength, column, either } of columns) {
      const party = partyOf(kind, field);
      if (party === undefined || (strength !== 'strong' && strength !== 'given')) continue;
      if (either === true || EITHER_INVESTMENT.has(column.heading.key)) continue;
      // The sheet that lists a party says "Fund" or "Investor" of that party alone.
      const isPlain = strength === 'given' || field === kind;
      const others = isPlain
        ? []
        : partiesOf(kind, column.heading).filter((other) => other !== party);
      for (let row = table.header + 1; row < table.end; row += 1) {
        const cell = table.grid.rows[row]?.[column.index];
        if (cell?.kind !== 'text' || isGap(cell.text) || left.has(row)) continue;
        if (recognition.plain !== true && isNoName(cell.text)) continue;
        if (others.length === 0) names.add(party, cell.text, field === kind);
        else open.push([party, cell.text, others]);
      }
    }
  }
  const unsaid = open.filter(
    ([party, name, others]) =>
      names.has(party, name) || !others.some((other) => names.has(other, name)),
  );
  for (const [party, name] of unsaid) names.add(party, name);
  return names;
}

/**
 * Settles a heading that could name two parties by what the rest of the file calls the names
 * under it: "Fund" over what another sheet lists as vehicles is the vehicle, for certain.
 */
export function nameByLists(
  table: GridTable,
  recognition: Recognition,
  names: FileNames,
): Recognition {
  const { kind, use } = recognition;
  if (kind === null || !use) return recognition;
  const contents = contentsOf(table);
  const loose = new Set(recognition.loose);
  const missing = new Set(recognition.missing);
  const columns = recognition.columns.map((one) => ({ ...one }));
  for (const one of columns) {
    const { field, strength, either, column } = one;
    const party = partyOf(kind, field);
    if (field === null || party === undefined || strength === 'given' || either === true) continue;
    const texts = contents.get(column.index)?.texts ?? [];
    const isKnownAs = (as: BookParty): boolean => mostAre(texts, (name) => names.has(as, name));
    const other = isKnownAs(party)
      ? undefined
      : fieldsOfHeading(kind, column.heading).find((match) => {
          const as = partyOf(kind, match.field);
          const isFree = columns.every((given) => given.field !== match.field);
          return as !== undefined && as !== party && isFree && isKnownAs(as);
        })?.field;
    if (typeof other !== 'string' && !isKnownAs(party)) continue;
    loose.delete(field);
    one.strength = 'strong';
    if (typeof other !== 'string') continue;
    one.field = other;
    missing.delete(other);
    if (bookField(kind, field)?.required === true) missing.add(field);
  }
  return { ...recognition, columns, loose: [...loose], missing: [...missing] };
}

/**
 * The column that names what each row is of, when no heading says so: "Description" over the
 * names of companies another sheet lists, or over names with the form of a fund. It is taken
 * only when most of its cells bear it out; anything else is left for the person to say.
 */
export function nameByContents(
  table: GridTable,
  recognition: Recognition,
  names: FileNames,
): Recognition {
  const { kind, columns } = recognition;
  if (kind === null) return recognition;
  const identity = IDENTITY[kind];
  const isInvestment = identity.includes('company') || identity.includes('fund');
  if (!isInvestment || columns.some(({ field }) => field !== null && identity.includes(field)))
    return recognition;
  const contents = contentsOf(table);
  const hasFund = columns.some(({ field }) => field === 'fund');
  for (const use of columns) {
    if (use.strength === 'given' || (use.field !== null && use.field !== 'note')) continue;
    // A deal with its fund has a name already: "Strategy" over "Venture" is no second one.
    if (hasFund && knownHeading(use.column.heading) === 'certain') continue;
    const texts = [...(contents.get(use.column.index)?.texts ?? [])];
    const count = (is: (name: string) => boolean): number => texts.filter(is).length;
    const known = count((name) => names.has('company', name) || names.has('fund', name));
    // "The manager plans its next fund for 2027." has a word of a fund, and is a remark.
    const formed = count((name) => !isNote(name) && (isCompanyLike(name) || isFundLike(name)));
    if (texts.length === 0 || Math.max(known, formed) * 2 < texts.length) continue;
    const funds = count((name) => names.has('fund', name) || (known === 0 && isFundLike(name)));
    const wanted = funds * 2 > texts.length ? ['fund', 'company'] : ['company', 'fund'];
    // A deal can have its fund already, and then a second column is none.
    const field = wanted.find(
      (key) => bookField(kind, key) !== undefined && columns.every((given) => given.field !== key),
    );
    if (field === undefined) return recognition;
    const { unknown: _known, ...rest } = use;
    const read = { ...rest, field, strength: 'weak' as const, reason: null, either: true as const };
    return {
      ...recognition,
      loose: [...recognition.loose, field],
      missing: recognition.missing.filter((key) => !identity.includes(key)),
      columns: columns.map((other) => (other === use ? read : other)),
    };
  }
  return recognition;
}
