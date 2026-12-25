import type { BookKind, BookParty } from '@pb/contracts';
import { normalizeName } from '../linking.js';
import { isClientLike } from './client-names.js';
import { isFundLike, isNumbered, isSponsorsFund, isVehicleLike } from './contents.js';
import { firstWord, headingKey, readHeading } from './headings.js';
import { howFarUnder } from './how-far.js';
import { saysHowFar } from './in-pipeline.js';
import { BOOK_KIND_SPECS, bookField } from './kinds.js';
import type { BookField, BookFieldType } from './kinds.js';
import { fieldOfLabel } from './labels.js';
import type { LineOver } from './line-over.js';
import { isNoName } from './no-name.js';
import { canBePlanned, isOfPlans, planOf } from './plan-words.js';
import type { BookQuestion } from './questions.js';
import { listed, spans } from './say.js';
import { termKey, termOf, wordsOfList } from './terms.js';
import type { TermLists } from './terms.js';
import { wayOfTitle } from './way-of-title.js';
import { isHowFar } from './title-words.js';

/*
 * What a name alone over a group of rows says of them (decision 0041, D7): their vehicle, their
 * sponsor, their sector, or in a ledger the investment itself. A name is taken for one of these
 * only when its label says so or something else bears it out; a heading that could be anything is
 * asked about, once for all the headings of a sheet.
 */

/** A line that holds a name and nothing else, or a name with its label. */
export interface AloneRow {
  /** Zero-based. */
  index: number;
  line: LineOver;
  cell: string;
  /** The field of the column it stands in, whose names it is among whatever it is. */
  inColumn: string | null;
  /** The first name under it, for telling a sponsor from its fund's name. */
  under: string;
}

export interface SectionInput {
  kind: BookKind;
  /** Whether a column that is read gives a field. */
  gives: (field: string) => boolean;
  /** Whether another place of the file names a record so. */
  known: (party: BookParty, name: string) => boolean;
  /** What a person said such headings name: a field, 'none', or null. */
  answer: string | null;
  context: TermLists;
}

/** A name alone over a group of rows, by its row from 1. */
export interface NamedRow {
  row: number;
  text: string;
}

/** How many names a question quotes. */
const NAMES_SAID = 3;
/** The question about names over groups of rows that could be of anything, asked once for them all. */
export function askNames(names: readonly NamedRow[]): {
  question: BookQuestion;
  label: string;
  reason: string;
} {
  const quoted = listed(names.slice(0, NAMES_SAID).map(({ text }) => `"${text}"`));
  const rows = spans(names.map(({ row }) => row));
  const which =
    names.length === 1
      ? `Row ${rows} (${quoted}) stands`
      : `Rows ${rows} (${quoted}${names.length > NAMES_SAID ? ' and more' : ''}) stand`;
  return {
    question: 'sections',
    label: 'The headings over the rows name',
    reason: `${which} over a group of rows, and nothing says what a name there is of.`,
  };
}

/** What figures are added up by: "By sector", "Geographic mix", "Vintage summary". */
const DIMENSION =
  '(?:sub-?)?(?:sector|industry|geograph(?:y|ic)|region(?:al)?|country|strategy|style|vintage(?: year)?|stage|currency)';
const OF_SUMS = [
  /^(?:our )?(?:top|largest|biggest) (?:\d{1,3}|five|ten|twenty|exposures?|positions?|holdings?|investments?|companies|funds?|managers?|sponsors?)\b/i,
  new RegExp(
    `\\bby (?:${DIMENSION}|year|sponsor|gp|manager|fund|vehicle|client|investor|(?:deal |fund |asset |investment )?(?:type|size|status)|asset class)$`,
    'i',
  ),
  new RegExp(`^${DIMENSION} (?:summary|overview|analysis|distribution)$`, 'i'),
  new RegExp(
    `^(?:${DIMENSION}|portfolio|asset(?: class)?|sponsor|manager|fund|client|risk) (?:mix|split|breakdown|allocation|exposures?|concentration|diversification)$`,
    'i',
  ),
];
/** Whether a heading says that the rows under it add up others in another way. */
export const isOfSums = (name: string): boolean => OF_SUMS.some((words) => words.test(name));

/** The fields that name what a row is of, by kind: a row without any of them names nothing. */
export const IDENTITY: Readonly<Record<BookKind, readonly string[]>> = {
  holding: ['company', 'investmentNumber'],
  commitment: ['fund'],
  cash_flow: ['company', 'fund', 'investmentNumber'],
  quarter: ['company', 'investmentNumber'],
  mark: ['company', 'fund', 'investmentNumber'],
  statement: ['fund', 'company', 'investmentNumber'],
  notice: ['fund', 'company', 'investmentNumber'],
  vehicle: ['vehicle'],
  sponsor: ['sponsor'],
  fund: ['fund'],
  company: ['company'],
  client: ['client'],
  client_commitment: ['client', 'vehicle'],
  contact: ['fullName', 'email'],
  deal: ['name', 'company'],
  fund_holding: ['company'],
  base_case: ['company', 'investmentNumber'],
  base_case_year: ['company', 'investmentNumber'],
  commitment_plan: ['vehicle'],
  exchange_rate: ['currency'],
  security: ['company', 'investmentNumber'],
  security_right: ['company', 'investmentNumber'],
  client_person: ['fullName'],
  client_meeting: ['client'],
  client_request: ['client'],
  client_report: ['client'],
  client_term: ['client'],
  client_interest: ['client'],
  client_date: ['client'],
  client_answer: ['question'],
  restricted_name: ['name'],
};

/** The fields that name an investment, or the fund it is in. */
export const NAMES_INVESTMENT: ReadonlySet<string> = new Set(IDENTITY.cash_flow);

/** The field that holds the day the figures of a kind are of. */
export const DAY_OF: Partial<Record<BookKind, string>> = {
  holding: 'asOf',
  commitment: 'asOf',
  mark: 'asOf',
  statement: 'asOf',
  quarter: 'periodEnd',
  fund_holding: 'asOf',
  exchange_rate: 'date',
};
/**
 * The date that figures stand under where a sheet has a column for each. The years of a base case
 * are no day its figures are of, so nothing but the columns over them gives it.
 */
export const dateOver = (kind: BookKind): string | undefined =>
  kind === 'base_case_year' ? 'periodEnd' : DAY_OF[kind];

/** A name without the numeral at its end: "Sample Beach II" and "Sample Beach III" are one family. */
const family = (name: string): string | null => {
  const found = /^(.*\S)\s+(?:[ivx]{1,5}|\d{1,2})(?:-?[a-d])?$/i.exec(name);
  return found === null ? null : headingKey(found[1] ?? '');
};
const singular = (text: string): string => text.replace(/s$/i, '');

/** The parties a heading over a group can name, likeliest first. */
const PARTIES: readonly BookParty[] = ['vehicle', 'client', 'sponsor', 'fund', 'company'];

/** What a heading over a group is. */
export type SectionGives =
  /** It gives every row under it a field. */
  | { is: 'given'; field: string; text: string }
  /** What it names is known, and a column gives that on each row. */
  | { is: 'in column'; field: string }
  /** What its label says, or the list its name is on, has no place in a record of the kind. */
  | { is: 'placeless'; what?: string }
  /** It gives a figure, by the words of its label. */
  | { is: 'figure' }
  | { is: 'nobody' }
  | { is: 'how far' }
  /** It says that what is under it is planned, or that it came true. */
  | { is: 'planned' }
  | { is: 'actual' }
  /** It says that what is under it was not signed, paid or invested, or nobody can tell whether it was. */
  | { is: 'not made'; isAsked: boolean }
  /** It says that what is under it adds up other rows in another way. */
  | { is: 'sums' }
  | { is: 'unknown' };

const FIGURES: ReadonlySet<BookFieldType> = new Set([
  'amount',
  'signed',
  'percent',
  'multiple',
  'quantity',
  'count',
]);

/** Names that stay as they are written, because without their currency two of them would be one. */
function sisters(rows: readonly AloneRow[]): ReadonlySet<string> {
  const currencies = new Map<string, Set<string>>();
  for (const { line } of rows) {
    const { currency } = line.said;
    if (line.isNobody || currency === null) continue;
    const key = normalizeName(line.name);
    currencies.set(key, (currencies.get(key) ?? new Set()).add(currency));
  }
  return new Set([...currencies].flatMap(([key, named]) => (named.size > 1 ? [key] : [])));
}

/** The lists whose values rows are grouped or added up by, as a person calls one of each. */
export const GROUPED_BY: Readonly<Record<string, string>> = {
  sector: 'sector',
  geography: 'region',
  strategy: 'strategy',
  deal_type: 'type of deal',
};
/** What a name is by the list that has it: a sector, a region, a strategy. */
export function groupedBy(name: string, context: TermLists): string | null {
  const isOn = onLists(name, context);
  return Object.entries(GROUPED_BY).find(([list]) => isOn(list))?.[1] ?? null;
}
/** Whether a name, or one of what it names, is on a list. */
function onLists(name: string, context: TermLists): (domain: string) => boolean {
  const one = singular(name);
  const [key, keyOfOne] = [termKey(name), one === name ? null : termKey(one)];
  return (domain) => {
    const words = wordsOfList(context, domain);
    return (
      termOf(name, words, key) !== null ||
      (keyOfOne !== null && termOf(one, words, keyOfOne) !== null)
    );
  };
}

/** What a list of payments is about, and no type of those under it: "Investments", "Fund income". */
const OF_THE_LIST =
  /^(?:co-?)?(?:invest(?:ment)?s?|acquisitions?|purchases?|incomes?|gains?|costs?|exits?)$/i;
/** Whether a heading over some payments says which they are: "Contributions" and, further down, "Distributions". */
const isTypeOfPayments = (name: string, context: TermLists): boolean =>
  !OF_THE_LIST.test(name.trim()) && onLists(name, context)('flow_type');

/** What each heading over a group gives, by its label, by the rest of the file or by its form. */
export function whatSectionsGive(
  rows: readonly AloneRow[],
  { kind, gives, known, answer, context }: SectionInput,
): SectionGives[] {
  const open = new Map<string, BookField>();
  for (const field of BOOK_KIND_SPECS[kind].fields)
    if (!gives(field.key)) open.set(field.key, field);
  const terms = [...open.values()].filter(({ type }) => type === 'term');
  const families = rows.map(({ line }) => family(line.name));
  const unidentified = !IDENTITY[kind].some(gives);
  const canPlan = canBePlanned(kind) || isOfPlans(kind);
  // "Estimated" is planned beside "Actual", and over payments. Over values it is how they were made.
  const isLoose =
    kind === 'cash_flow' || rows.some(({ line }) => planOf(line, kind, false) === 'actual');
  const isSaid = ({ label }: LineOver): boolean => label === null || saysHowFar(readHeading(label));
  const howFar = howFarUnder(
    rows.flatMap(({ line }) => (isSaid(line) ? [line.whole] : [])),
    kind,
    context,
  );
  const parted = sisters(rows);
  const give = (field: string, text: string): SectionGives =>
    open.has(field) ? { is: 'given', field, text } : { is: 'in column', field };
  const textOf = ({ name, whole }: LineOver): string =>
    parted.has(normalizeName(name)) ? whole : name;
  /** The name as another place of the file has it for a party; null when none does. */
  const listed = (party: BookParty, { name, whole }: LineOver): string | null =>
    known(party, whole) ? whole : known(party, name) ? name : null;

  const byLabel = (line: LineOver, label: string): SectionGives => {
    const field = fieldOfLabel(kind, readHeading(label), line.name);
    if (field === null) return { is: 'placeless' };
    if (FIGURES.has(field.type)) return { is: 'figure' };
    const own = field.party === undefined ? null : listed(field.party, line);
    return give(field.key, own ?? textOf(line));
  };
  const byForm = (name: string, i: number): string | null => {
    const isOn = onLists(name, context);
    for (const { key, domain = '' } of terms) if (isOn(domain)) return key;
    if (isHowFar(name)) return null;
    if (open.get('client')?.required === true && isClientLike(name)) return 'client';
    if (open.has('vehicle')) {
      const kin = families[i];
      // A ledger must say what it is of, and nothing but the fund over its lines does.
      const isOfFund = unidentified && open.has('fund') && isFundLike(name);
      if (isVehicleLike(name) && !(isOfFund && isSponsorsFund(name))) return 'vehicle';
      // The funds of one manager are a family too.
      const hasKin = kin !== null && families.filter((other) => other === kin).length > 1;
      if (hasKin && !isOfFund) return 'vehicle';
    }
    // A look through several funds has each of them over what it holds.
    if (kind === 'fund_holding' && open.has('fund') && (isFundLike(name) || isNumbered(name)))
      return 'fund';
    if (unidentified && open.has('company'))
      return isFundLike(name) && open.has('fund') ? 'fund' : 'company';
    if (unidentified && open.has('fund')) return 'fund';
    // "Example Partners" over "Example Growth III".
    const under = rows[i]?.under ?? '';
    if (open.has('sponsor') && under !== '' && firstWord(under) === firstWord(name))
      return 'sponsor';
    return null;
  };
  return rows.map(({ line, inColumn }, i): SectionGives => {
    const { name, label, isNobody } = line;
    const plan = canPlan ? planOf(line, kind, isLoose) : null;
    const isListed = PARTIES.some((party) => party !== inColumn && listed(party, line) !== null);
    if (plan !== null && !isListed) return { is: plan };
    if (open.has('flowType') && wayOfTitle(termKey(name)) !== null) return give('flowType', name);
    const verdict = isListed || !isSaid(line) ? undefined : howFar.get(line.whole);
    if (verdict !== undefined)
      return verdict === 'made'
        ? { is: 'how far' }
        : { is: 'not made', isAsked: verdict === 'unknown' };
    if (label !== null && !isNobody) return byLabel(line, label);
    const names = PARTIES.flatMap((party) => {
      const own = bookField(kind, party) === undefined ? null : listed(party, line);
      return own === null ? [] : [{ party, own }];
    });
    const known = names.find(({ party }) => open.has(party));
    if (known !== undefined) return give(known.party, known.own);
    if (isNobody)
      return open.has('flowType') && isTypeOfPayments(name, context)
        ? give('flowType', name)
        : { is: 'nobody' };
    if (isOfSums(name)) return { is: 'sums' };
    const field = byForm(name, i);
    const isOfParty = field !== null && bookField(kind, field)?.party !== undefined;
    if (field !== null && !(isOfParty && isNoName(name))) return give(field, textOf(line));
    const other = names.find(({ party }) => party !== inColumn);
    if (other !== undefined) return give(other.party, other.own);
    if (isHowFar(name)) return { is: 'how far' };
    if (answer !== null && open.has(answer)) return give(answer, textOf(line));
    const what = groupedBy(name, context);
    return what === null ? { is: 'unknown' } : { is: 'placeless', what };
  });
}
