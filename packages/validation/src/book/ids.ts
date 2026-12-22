import type { BookKind, BookParty } from '@pb/contracts';
import { columnWords, placeOf } from './columns.js';
import { contentsOf, isCompanyLike, isFundLike, isVehicleLike } from './contents.js';
import { headingKey, idsUnder } from './headings.js';
import type { NamedParty } from './headings.js';
import { bookField, bookFieldsOf } from './kinds.js';
import type { FileNames, IdOf } from './names.js';
import type { ColumnUse, Recognition } from './recognize.js';
import { inSentence, say } from './say.js';
import type { GridTable, TableColumn } from './table.js';
import { upper } from './table-facts.js';
import { isGap } from './values.js';

/*
 * IDs (decision 0041, D7). A workbook kept like a database names a record once, on the sheet that
 * lists it, and writes its ID everywhere else. The ID means nothing to this portal, so it is read
 * as the name that sheet gives it. An ID no sheet explains is a gap with a word about it, never a
 * new record called by its ID.
 */

/** A sheet that is read, with what its columns are. */
export interface KnownSheet {
  table: GridTable;
  recognition: Recognition;
}

/** Sheets that list the records others point at. */
const LISTED: Partial<Record<BookKind, NamedParty>> = {
  vehicle: 'vehicle',
  sponsor: 'sponsor',
  fund: 'fund',
  company: 'company',
  client: 'client',
};
const keys = (words: string): ReadonlySet<string> => new Set(words.split('|').map(headingKey));
const OWN_ID = keys('id|code|number|ref|reference|identifier|unique id|record id|key');
const COMMITMENT_ID = keys('commitment id|commitment code|commitment number|commitment ref');
const BETWEEN = ['fund', 'vehicle', 'client'] as const;

const partyOf = (kind: BookKind, field: string | null): BookParty | undefined =>
  field === null ? undefined : bookField(kind, field)?.party;

/** The filled cells of two columns, row by row. */
function* pairs(
  { grid, header, end }: GridTable,
  id: TableColumn,
  name: TableColumn,
): Iterable<[id: string, name: string]> {
  for (let row = header + 1; row < end; row += 1) {
    const [a, b] = [grid.rows[row]?.[id.index], grid.rows[row]?.[name.index]];
    if (a === undefined || b === undefined || isGap(a.text) || isGap(b.text)) continue;
    yield [a.text, b.text.trim()];
  }
}

/** Learns what the IDs of a file stand for: first where a name stands beside one, then what each commitment is between. */
export function learnIds(names: FileNames, sheets: readonly KnownSheet[]): void {
  for (const { table, recognition } of sheets) {
    const { kind, columns } = recognition;
    if (kind === null) continue;
    for (const { column } of columns) {
      const own = OWN_ID.has(column.heading.key) ? LISTED[kind] : undefined;
      const party = own ?? idsUnder(column.heading);
      // "Fund ID" beside the vehicle's name is the vehicle's.
      const parties = party === null ? [] : party === 'fund' ? ['fund', 'vehicle'] : [party];
      const named = columns.find(
        (other) =>
          other.column !== column &&
          idsUnder(other.column.heading) === null &&
          parties.includes(partyOf(kind, other.field) ?? ''),
      );
      const of = named === undefined ? undefined : partyOf(kind, named.field);
      if (named === undefined || of === undefined) continue;
      for (const [id, name] of pairs(table, column, named.column)) names.addId(of, id, name);
    }
  }
  for (const { table, recognition } of sheets) {
    if (recognition.kind !== 'commitment') continue;
    const id = recognition.columns.find(
      ({ column: { heading } }) => OWN_ID.has(heading.key) || COMMITMENT_ID.has(heading.key),
    );
    if (id === undefined) continue;
    for (const { field, column } of recognition.columns) {
      const party = BETWEEN.find((one) => one === partyOf('commitment', field));
      if (party === undefined) continue;
      const isId = idsUnder(column.heading) !== null;
      for (const [commitment, text] of pairs(table, id.column, column)) {
        const name = isId ? names.nameOf(party, text) : text;
        if (name !== null) names.addId(`commitment ${party}`, commitment, name);
      }
    }
  }
}

/** "V1", "C-204", "10017": what no name looks like. */
const ID_FORM = /^[a-z]{0,6}[-_.]?\d+$/i;
/** Whether a text among IDs is the name itself. */
const isName = (party: BookParty, text: string, names: FileNames): boolean =>
  !ID_FORM.test(text.trim()) &&
  (names.has(party, text) ||
    (party === 'vehicle' && isVehicleLike(text)) ||
    (party === 'fund' && isFundLike(text)) ||
    (party === 'company' && isCompanyLike(text)));

/** Reads the IDs of a sheet as the names they stand for, and says which columns that is. */
export function linkIds(table: GridTable, recognition: Recognition, names: FileNames): Recognition {
  const { kind } = recognition;
  if (kind === null || !recognition.use) return recognition;
  const contents = contentsOf(table);
  const columns = recognition.columns.map((use) => ({ ...use }));
  const notes = [...(recognition.notes ?? [])];
  const loose = new Set(recognition.loose);
  const missing = new Set(recognition.missing);
  const giver = (field: string): ColumnUse | undefined =>
    columns.find((use) => use.field === field);
  const labelOf = (field: string): string => inSentence(bookField(kind, field)?.label ?? '');
  /** Leaves out the IDs of what another column names. */
  const leave = (use: ColumnUse, field: string, { column }: ColumnUse): void => {
    use.field = null;
    use.reason = `it is the ID of the ${labelOf(field)} that ${placeOf(column)} names`;
  };
  const link = (use: ColumnUse, field: string, of: IdOf, party: BookParty): void => {
    Object.assign(use, { field, strength: 'strong', reason: null });
    use.stands = (id) => names.nameOf(of, id) ?? (isName(party, id, names) ? id.trim() : null);
    loose.delete(field);
    missing.delete(field);
  };
  const sayLinked = (column: TableColumn, field: string): void => {
    const words = `${upper(columnWords(column))} holds IDs, and each is read as the name the file gives it.`;
    notes.push(say('ids_named', 'note', words, field, column.cell));
  };

  for (const use of columns) {
    const { column, field, second, strength } = use;
    if (field === null && use.unknown === true && OWN_ID.has(column.heading.key)) {
      use.reason = 'it is the ID the file knows the row by';
      delete use.unknown;
    }
    const party = idsUnder(column.heading);
    if (field === null) {
      const other = second === undefined ? undefined : giver(second.field);
      if (party !== null && other !== undefined && second !== undefined && strength !== 'given')
        leave(use, second.field, other);
      continue;
    }
    const named = partyOf(kind, field);
    const texts = [...(contents.get(column.index)?.texts ?? [])];
    const stand = (one: BookParty): number =>
      texts.filter((id) => names.nameOf(one, id) !== null).length;
    if (party === null || strength === 'given') {
      // A column of names, by its heading or by what the person said, can still hold the IDs.
      if (named === undefined || stand(named) * 2 <= texts.length) continue;
      link(use, field, named, named);
      use.strength = strength;
      sayLinked(column, field);
      continue;
    }
    const parties: NamedParty[] = party === 'fund' ? ['fund', 'vehicle'] : [party];
    const known = parties.find(
      (one) => stand(one) > 0 || texts.some((text) => isName(one, text, names)),
    );
    const own = bookFieldsOf(kind).find((one) => one.party === known)?.key;
    // "Company code" is the investment's own number where no sheet lists companies by it.
    if (known === undefined && named === undefined) continue;
    if (known !== undefined && own !== undefined) {
      const other = own === field ? undefined : giver(own);
      if (other !== undefined) {
        leave(use, own, other);
        continue;
      }
      link(use, own, known, known);
      if (stand(known) > 0) sayLinked(column, own);
      continue;
    }
    use.field = null;
    use.unknown = true;
    use.reason = `it holds IDs, and no sheet of this file says which ${labelOf(field)} each one is`;
    loose.delete(field);
    missing.add(field);
  }

  const between = columns.find(
    ({ column, field }) => field === null && COMMITMENT_ID.has(column.heading.key),
  );
  if (between !== undefined) {
    const texts = [...(contents.get(between.column.index)?.texts ?? [])];
    for (const party of BETWEEN) {
      const of: IdOf = `commitment ${party}`;
      const field = bookFieldsOf(kind).find((one) => one.party === party)?.key;
      if (field === undefined || giver(field) !== undefined) continue;
      if (!texts.some((id) => names.nameOf(of, id) !== null)) continue;
      const { unknown: _unknown, ...rest } = between;
      const use: ColumnUse = between.field === null ? between : { ...rest };
      link(use, field, of, party);
      if (use === between) sayLinked(between.column, field);
      else columns.push(use);
    }
  }
  return { ...recognition, columns, notes, loose: [...loose], missing: [...missing] };
}
