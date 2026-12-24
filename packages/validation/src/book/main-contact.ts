import type { BookKind } from '@pb/contracts';
import { fieldsOfHeading } from './headings.js';
import type { ColumnUse } from './recognize.js';
import { rowsUnder } from './table.js';
import type { GridTable, TableColumn } from './table.js';

/*
 * The people on a list with a firm on each line (decision 0041, D51). "GP, Main contact, Title,
 * Email, IR contact, IR email" is a list of people, and it was read as one of firms, with a remark
 * about a person for the description of a firm. A line is read for one person: who else stands on it
 * is said to be left out, and a line that names two is nobody's.
 */

/** A partner is a firm or a person, and the address beside the name tells which. */
const PARTNER =
  /^(?:(?:lead|main|senior|managing|relationship|deal|investment|operating) )?partner(?: name)?$/i;
/** Whoever else stands on the line of a person. */
const SOMEBODY_ELSE =
  /^(?:(?:ir|investor relations|second|secondary|other|alternat(?:e|ive)|back ?-?up|deputy|assistant|ea|pa|finance|operations|ops|reporting|legal|compliance|accounting|additional)(?: (?:contact|contacts|person|people|name|names|e-?mail|e-?mails|address|phone|tel|mobile|cell|title))?|(?:contact|name|person|e-?mail|phone|title)(?: name)? ?#?[2-9])$/i;
const BESIDE =
  'it is of a second person on the line, and a line is read for one. Give each a line of their own to have them read';
const AT_EACH =
  'it names a person at each sponsor. To have them, load the file once more and say that its rows are contacts';

const namesPeople = ({ heading }: TableColumn): boolean =>
  fieldsOfHeading('contact', heading).some(
    ({ field, strength }) => field === 'fullName' && strength === 'strong',
  ) && !/^name$/i.test(heading.text.trim());
const holdsAddresses = ({ heading }: TableColumn): boolean =>
  fieldsOfHeading('contact', heading).some(
    ({ field, strength }) => field === 'email' && strength === 'strong',
  );

/** Whether the names of a column are of those whose addresses stand beside them: "Sample Drew", "drew@". */
function haveTheirAddress(table: GridTable, names: TableColumn, emails: TableColumn): boolean {
  let [both, same] = [0, 0];
  for (const row of rowsUnder(table)) {
    if (row <= table.header) continue;
    const cells = table.grid.rows[row] ?? [];
    const name = cells[names.index]?.text.toLowerCase() ?? '';
    const [mailbox = '', host] = (cells[emails.index]?.text.toLowerCase() ?? '').split('@');
    if (name.trim() === '' || host === undefined) continue;
    both += 1;
    if (name.split(/[^\p{L}]+/u).some((word) => word.length > 2 && mailbox.includes(word)))
      same += 1;
  }
  return same > 0 && same * 2 >= both;
}

/** Finds the person on each line of a list of firms, and says of the others that they are left. */
export function takePeople(kind: BookKind, table: GridTable, uses: readonly ColumnUse[]): void {
  const of = (field: string): ColumnUse | undefined => uses.find((use) => use.field === field);
  if (kind === 'sponsor' && uses.some(({ column }) => holdsAddresses(column)))
    for (const use of uses)
      if (use.field === null && use.strength !== 'given' && namesPeople(use.column))
        use.reason = AT_EACH;
  if (kind !== 'contact') return;
  const [sponsor, email] = [of('sponsor'), of('email')];
  if (of('fullName') === undefined && sponsor !== undefined && email !== undefined) {
    const partner = uses.find(
      ({ field, strength, column }) =>
        field === null &&
        strength !== 'given' &&
        PARTNER.test(column.heading.text.trim()) &&
        haveTheirAddress(table, column, email.column),
    );
    if (partner !== undefined) {
      Object.assign(partner, { field: 'fullName', strength: 'weak', reason: null });
      delete partner.unknown;
    }
  }
  if (of('fullName') === undefined) return;
  for (const use of uses) {
    if (use.field !== null || use.strength === 'given') continue;
    if (SOMEBODY_ELSE.test(use.column.heading.text.trim()))
      Object.assign(use, { reason: BESIDE, unknown: true });
  }
}

/* ---- A line with two people on it ---- */

const A_PERSON = /^\p{Lu}[\p{L}.'\u2019-]*(?: \p{Lu}[\p{L}.'\u2019-]*){1,3}$/u;
const A_FIRST_NAME = /^\p{Lu}[\p{L}.'\u2019-]*(?: \p{Lu}[\p{L}.'\u2019-]*){0,3}$/u;
/** What somebody is, or a desk with several people at it, and no name beside another. */
const NO_PERSON =
  /\b(?:team|desk|relations|finance|operations|accounting|reporting|services|office|department|legal|compliance|support|group|president|director|officer|partner|partners|principal|associate|analyst|manager|founder|counsel|chief|head|controller|treasurer|assistant|admin|ir|hr|it|ea|pa|cfa|cpa|phd|mba|jr|sr)\b/i;

/** Whether a list writes a person's last name first: "Anders, Sample". */
export function isLastFirst(names: Iterable<string>): boolean {
  let [all, turned] = [0, 0];
  for (const name of names) {
    all += 1;
    if (/^[^,]+,[^,]+$/.test(name)) turned += 1;
  }
  return turned * 2 >= all;
}

function areTwo(name: string, isTurned: boolean, addresses: number): boolean {
  const parts = (between: RegExp): string[] =>
    name
      .split(between)
      .map((part) => part.trim())
      .filter((part) => part !== '');
  const joined = parts(/\s(?:and|&|\+)\s|\//i);
  if (joined.length > 1 && joined.every((one) => A_FIRST_NAME.test(one) && !NO_PERSON.test(one)))
    return true;
  const listed = parts(/[,;\n\u2022]|\s(?:and|&)\s/i);
  const arePeople = listed.length > 1 && listed.every((one) => A_PERSON.test(one));
  // "De La Cruz, Maria" is one person on a list that writes them so, unless two addresses follow.
  return arePeople && !listed.some((one) => NO_PERSON.test(one)) && (!isTurned || addresses > 1);
}

/** Why the line of a contact is nobody's when it names several people; null when it names one. */
export function severalPeople(
  names: readonly { field: string; text: string }[],
  isTurned: boolean,
): string | null {
  const textOf = (field: string): string =>
    names.find((one) => one.field === field)?.text.trim() ?? '';
  const name = textOf('fullName').replace(/[ \t]+/g, ' ');
  return areTwo(name, isTurned, textOf('email').split('@').length - 1)
    ? `"${name.replace(/\s+/g, ' ')}" names more than one person, and a line is read for one. Give each a line of their own to have them read.`
    : null;
}
