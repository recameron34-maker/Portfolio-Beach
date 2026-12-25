import type { BookKind } from '@pb/contracts';
import { foldAccents } from '../linking.js';
import { contentsOf, mostAre } from './contents.js';
import { keysOf } from './figures.js';
import type { ColumnUse, Recognition } from './recognize.js';
import { isTotalName } from './rows.js';
import { say, upper } from './say.js';
import { columnWords } from './columns.js';
import type { GridTable } from './table.js';

/*
 * A schedule that goes by security (decision 0041, D7): "Class A Common Stock" and "Series B
 * Preferred" of one company, each on a line of its own. The record keeps a position by company,
 * so what is needed here is to tell a security from a company, and which column says it.
 */

/** Kinds whose rows are positions, of which each security has a part. */
export const OF_POSITIONS: ReadonlySet<BookKind> = new Set(['holding', 'mark', 'fund_holding']);

/** Headings over the security a row is of, whatever the cells say. */
const OVER_SECURITIES = keysOf(
  'security|security type|type of security|security description|security class|class of security|' +
    'instrument|instrument type|type of instrument|instrument description|share class|' +
    'class of shares|class of stock|class of units|share type|tranche',
);
/** Headings over which round or which purchase a row is: parts of a position like its securities. */
const OVER_ROUNDS = keysOf(
  'round|financing round|funding round|investment round|cheque|purchase|lot',
);

/** Words of which one must be there for a name to be that of a security. */
const SAYS_SO = new Set(
  (
    'common preferred preference pref prefs ordinary share shares stock unit units warrant ' +
    'warrants note notes loan loans interest interests equity debt debenture debentures bond ' +
    'bonds option options convertible tranche lien mezzanine mezz revolver securities security ' +
    'followon addon'
  ).split(' '),
);
/** Words that go with them. A name with any other word is that of a company. */
const GOES_WITH = new Set(
  (
    'class series due exp expires expiring expiration maturity matures maturing senior sr junior ' +
    'jr subordinated sub secured unsecured first second third 1st 2nd 3rd term delayed draw ' +
    'facility credit line of pik cash pay llc lp limited general partner partnership ' +
    'membership member members profit profits participating participation nonparticipating non ' +
    'voting redeemable cumulative perpetual promissory shareholder stockholder holdco opco topco ' +
    'in and the at to type rollover founder founders restricted new additional initial ' +
    'investment purchase capital fixed floating rate sofr libor euribor plus bps coupon accrued ' +
    'incl including jan feb mar apr may jun jul aug sep sept oct nov dec january february march ' +
    'april june july august september october november december'
  ).split(' '),
);
const LETTER_OR_NUMBER = /^(?:[a-z]|[ivx]{2,4}|[a-z]?\d+[a-z]?)$/;
/** "Series B", "Class A", "Initial investment": a round, a class or a purchase says enough alone. */
const ROUND =
  /^(?:(?:class|series) (?:[a-z]|[ivx]{1,4}|\d{1,2})(?: \d)?|(?:initial|original|first|second|third|additional|further|subsequent) (?:investments?|purchases?|fundings?|clos(?:e|ing)|tranche)(?: \d)?)$/;
const LONGEST = 12;
/** "LLC, 8% Note": the form of the company, which belongs to its name. */
const OF_COMPANY = /^(?:l\.?l\.?c|l\.?p|limited)\b\.?\s*(?:[-,;:(/|]|$)/i;

const wordsOf = (text: string): string[] =>
  foldAccents(text)
    .replace(/\bl\.?l\.?c\b\.?/g, 'llc')
    .replace(/\bl\.?p\b\.?/g, 'lp')
    .replace(/\b(follow|add)[ -]on\b/g, '$1on')
    .split(/[^a-z\d]+/)
    .filter((word) => word !== '');

/** Whether a name is that of a security and of no company: "Common Units", "8% Note, due 2028". */
export function isSecurity(text: string): boolean {
  const words = wordsOf(text);
  if (words.length === 0 || words.length > LONGEST) return false;
  if (ROUND.test(words.join(' '))) return true;
  return (
    words.some((word) => SAYS_SO.has(word)) &&
    words.every((word) => SAYS_SO.has(word) || GOES_WITH.has(word) || LETTER_OR_NUMBER.test(word))
  );
}

/** A company with its security behind it, taken apart: "Trial Cedar, Inc. - Common Stock". */
export function withoutSecurity(text: string): { name: string; security: string } | null {
  const line = text.trim().replace(/\s+/g, ' ');
  const marks = /(?: [-\u2013\u2014/|] |[,:;] | ?\()/g;
  for (let mark = marks.exec(line); mark !== null; mark = marks.exec(line)) {
    const name = line.slice(0, mark.index).trim();
    let security = line.slice(mark.index + mark[0].length).trim();
    const isInside = mark[0].endsWith('(');
    if (isInside && !security.endsWith(')')) continue;
    if (isInside) security = security.slice(0, -1).trim();
    if (name === '' || isSecurity(name) || OF_COMPANY.test(security)) continue;
    if (isSecurity(security)) return { name, security };
  }
  return null;
}

const ADDED_UP = 'and the rows of one company are added up';

/** What we paid for a security, which says that a list of a company's securities is of ours. */
const PAID = new Set(['cost', 'paidIn']);

/** A list of nothing but the securities we have of one company: no column gives that company. */
function ofOneCompany(found: Recognition, securities: ColumnUse): Recognition {
  const { column } = securities;
  const own: ColumnUse = {
    column,
    field: null,
    strength: null,
    reason: `it says which security each row is, ${ADDED_UP}`,
    part: 'own',
  };
  return {
    ...found,
    columns: found.columns.map((use) => (use === securities ? own : use)),
    missing: [...found.missing, 'company'],
  };
}

/**
 * Marks the column that says which security a row is. Where the securities stand among the names
 * of the companies, that is the column of the companies.
 */
export function withSecurities(found: Recognition, table: GridTable): Recognition {
  if (found.kind === null || !OF_POSITIONS.has(found.kind)) return found;
  const contents = contentsOf(table);
  const texts = ({ column }: ColumnUse): readonly string[] => [
    ...(contents.get(column.index)?.texts ?? []),
  ];
  const company = found.columns.find(({ field }) => field === 'company');
  if (company === undefined || company.stands !== undefined) return found;
  // Under "Security" with no company among them, the company is the one a title names. Without a
  // cost they can as well be all the securities of that company, whoever has them.
  const named = texts(company).filter((text) => !isTotalName(text));
  const isOurs = found.columns.some(({ field }) => PAID.has(field ?? ''));
  if (isOurs && named.length > 0 && named.every(isSecurity)) return ofOneCompany(found, company);
  if (texts(company).some(isSecurity)) {
    const said = `${upper(columnWords(company.column))} names the securities under each company, ${ADDED_UP}.`;
    return {
      ...found,
      columns: found.columns.map((use) => (use === company ? { ...use, part: 'mixed' } : use)),
      notes: [...(found.notes ?? []), say('by_security', 'note', said, null, company.column.cell)],
    };
  }
  const security = found.columns.find((use) => {
    const isOther = use.field !== null && use.field !== 'note' && use.byCells !== true;
    if (use === company || isOther) return false;
    const { key } = use.column.heading;
    return OVER_SECURITIES.has(key) || OVER_ROUNDS.has(key) || mostAre(texts(use), isSecurity);
  });
  if (security === undefined || texts(security).length === 0) return found;
  const part: ColumnUse = { ...security, part: 'own' };
  if (part.field === null) {
    const what = OVER_ROUNDS.has(part.column.heading.key) ? 'round' : 'security';
    part.reason = `it says which ${what} each row is, ${ADDED_UP}`;
    delete part.unknown;
  }
  return { ...found, columns: found.columns.map((use) => (use === security ? part : use)) };
}
