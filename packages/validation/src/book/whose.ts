import type { BookFinding, BookParty } from '@pb/contracts';
import {
  isCompanyLike,
  isFundLike,
  isNumbered,
  isOneVehicle,
  isOurs,
  isVehicleLike,
  mostAre,
  readAsTerms,
} from './contents.js';
import { isClientLike } from './client-names.js';
import { areClients, haveAccounts } from './clients-across.js';
import { coversOf } from './covers.js';
import { currencyNamed } from './currencies.js';
import {
  fieldsOfHeading,
  knownHeading,
  namesFigure,
  readHeading,
  wordsBeside,
} from './headings.js';
import type { Heading } from './headings.js';
import { BOOK_KIND_ORDER, bookField } from './kinds.js';
import type { FileNames } from './names.js';
import { isNoName } from './no-name.js';
import { isBaseCase, isOtherCase, isPlanned } from './plan-words.js';
import { say } from './say.js';
import { isOfSheet } from './sheet-words.js';
import type { TermLists } from './terms.js';
import { areWhich } from './which-figures.js';

/*
 * Whose the names across the top of a table are (decision 0041, D7): our vehicles, clients, the
 * funds of sponsors or companies. The rest of the file knows best, then the title ("by vehicle"),
 * then the form of the names. What the rows are of cannot stand across them as well. Names that
 * are none, such as strategies and closings, are of nobody, and no name is taken from them.
 */

export type Party = Extract<BookParty, 'vehicle' | 'client' | 'fund' | 'company'>;

/** What stands across a table: names, the years of a plan, or the days of some payments. */
export type Over = Party | 'year' | 'day';
/** What it is called: over a column of its names, and when there are several. */
export const CALLED: Readonly<Record<Over, { heading: string; many: string }>> = {
  vehicle: { heading: 'Vehicle', many: 'vehicles' },
  client: { heading: 'Client', many: 'clients' },
  fund: { heading: 'Fund', many: 'funds' },
  company: { heading: 'Company', many: 'companies' },
  year: { heading: 'Year', many: 'years' },
  day: { heading: 'Date', many: 'days' },
};
export const PARTIES: readonly Party[] = ['vehicle', 'client', 'fund', 'company'];
export const isParty = (party: string | undefined): party is Party =>
  PARTIES.some((one) => one === party);

/** What stands among names and is no name: "Unallocated", "Other", "Available". */
const NOBODY =
  /^(?:(?:un|not (?:yet )?)?(?:allocated|placed|assigned|committed)|(?:all )?others?|remaining|remainder|available|reserved?|balance|open|rest|external|third part(?:y|ies)|syndicat(?:e|ed|ion)|tb[acd]|to be (?:allocated|determined|confirmed)|headroom|capacity|limit|buffer|excess|shortfall|target|budget|plan|actual)\b/i;
export const namesNobody = (name: string): boolean => NOBODY.test(name.trim());

/** What stands before the words a table is parted by, and what ends them. */
const PARTED_BY = /\b(?:by|per|for each|across)\s/i;
const ENDS_THEM = /[,:;()[\]|]| - /;
/** "Prepared by the finance team" parts nothing. */
const DONE_BY = /\b(?:[a-z]+ed|sent|given|made|held|led|run|kept|shown|written) by\b/gi;
const SAID: readonly (readonly [Party, RegExp])[] = [
  ['vehicle', /\b(?:vehicles?|spvs?|program(?:me)?s?|mandates?)\b/i],
  ['client', /\b(?:clients?|investors?|lps?|limited partners?)\b/i],
  ['fund', /\bfunds?\b/i],
  ['company', /\b(?:deals?|investments?|compan(?:y|ies)|positions?|holdings?|assets?)\b/i],
];
/** "By vehicle type" and "by fund strategy" part by no party. */
const OF_A_PARTY =
  /\b(?:vehicles?|clients?|investors?|funds?|deals?|investments?|compan(?:y|ies)|assets?) (?:types?|class(?:es)?|categor(?:y|ies)|strateg(?:y|ies)|styles?|sizes?|status|stages?|regions?|countr(?:y|ies)|currenc(?:y|ies)|years?|vintages?|sectors?)\b/gi;
/** What a line says it is parted by, each up to the next comma. */
function partsOf(text: string): string[] {
  const [, ...behind] = text.replace(DONE_BY, ' ').split(PARTED_BY);
  return behind.map((words) => words.split(ENDS_THEM)[0] ?? '');
}
/** What a line says that its figures are parted by: "Capital calls by vehicle". */
export function partiesSaid(text: string): Party[] {
  const parted = partsOf(text).map((words) => words.replace(OF_A_PARTY, ''));
  return SAID.flatMap(([party, word]) => (parted.some((by) => word.test(by)) ? [party] : []));
}
/** "By quarter" says what the rows are, and "by manager" and "by segment" what the columns are. */
const OF_TIME = /^(?:the )?(?:quarter|month|year|day|date|period|week)s?\b/i;
/** "Cost by vehicle" says no more of the columns where the rows are vehicles. */
const isOfRows = (words: string, rows: ReadonlySet<Party>): boolean =>
  SAID.some(([party, word]) => rows.has(party) && word.test(words.replace(OF_A_PARTY, '')));
const partsByOther = (text: string, rows: ReadonlySet<Party>): boolean =>
  partsOf(text).some((words) => !OF_TIME.test(words.trim()) && !isOfRows(words, rows));

/** The lists whose words head columns that are of no party. */
const LISTS = [
  'strategy',
  'sector',
  'geography',
  'vehicle_type',
  'deal_type',
  'deal_stage',
  'flow_type',
  'security_type',
];
const areTerms = (names: ReadonlySet<string>, lists: TermLists): boolean =>
  LISTS.some((domain) => readAsTerms(names, domain, lists) * 2 >= names.size);

/** The parties a heading can stand over the names of. A deal goes by the name of its company. */
export function partiesUnder(heading: Heading): Party[] {
  const parties = BOOK_KIND_ORDER.flatMap((kind) =>
    fieldsOfHeading(kind, heading).flatMap(({ field, strength }) => {
      if (field === null || strength !== 'strong') return [];
      const isDeal = kind === 'deal' && field === 'name';
      const party = isDeal ? 'company' : bookField(kind, field)?.party;
      return isParty(party) ? [party] : [];
    }),
  );
  return [...new Set(parties)];
}

/** Whose names stand in a column: "Fund" is over the funds of sponsors, or over vehicles of ours. */
export function partyUnder(
  heading: Heading,
  texts: ReadonlySet<string>,
  names: FileNames,
): Party | null {
  const parties = partiesUnder(heading);
  if (parties.length < 2) return parties[0] ?? null;
  const listed = parties.find((party) => mostAre(texts, (name) => names.has(party, name)));
  if (listed !== undefined) return listed;
  if (parties.includes('vehicle') && mostAre(texts, isOurs)) return 'vehicle';
  return parties.find((party) => party !== 'vehicle') ?? null;
}

/**
 * The heading some rows go by beside names across that it could be over as well: "Fund" over our
 * own vehicles is no second fund beside those of the sponsors.
 */
export function besideOthers(
  heading: Heading,
  texts: ReadonlySet<string>,
  across: Party,
  names: FileNames,
): Heading {
  const could = partiesUnder(heading);
  const own = could.length > 1 && could.includes(across) ? partyUnder(heading, texts, names) : null;
  if (own === null || own === across) return heading;
  return { ...readHeading(CALLED[own].heading), text: heading.text };
}

const isOfSponsor = (name: string): boolean => isFundLike(name) && !isOurs(name);
/** Whether a heading is the name of a vehicle of ours by its form: "Fund overhead" is not, for all its word. */
export const isVehicleName = (heading: Heading, name = heading.text): boolean =>
  !namesFigure(heading) && (isOurs(name) || (isVehicleLike(name) && isOneVehicle(name)));
const ENDS_AS_COMPANY =
  /\b(?:inc(?:orporated)?|corp(?:oration)?|llc|ltd|limited|plc|gmbh|ag|sarl|sas|bv|nv|holdings?|holdco|topco|bidco|midco|company|co|group)\.?$/i;
const ENDS_AS_SPONSOR =
  /\b(?:partners|capital|equity|investors|ventures|advis[eo]rs|management|associates)\.?$/i;
/** Whether a name that a title gives can only be that of one company, by what it is not. */
export const isOneCompany = (name: string): boolean =>
  !isOurs(name) &&
  !isFundLike(name) &&
  !isVehicleLike(name) &&
  !ENDS_AS_SPONSOR.test(name) &&
  !isOfSheet(name);
/** The names each party can be known by where nothing but their form tells. */
const FORMS: readonly (readonly [Party, (heading: Heading) => boolean])[] = [
  ['client', ({ text }) => isClientLike(text)],
  ['vehicle', (heading) => isVehicleName(heading)],
  [
    'fund',
    (heading) => !namesFigure(heading) && isOfSponsor(heading.text) && isOneVehicle(heading.text),
  ],
  ['company', (heading) => !namesFigure(heading) && ENDS_AS_COMPANY.test(heading.text)],
];
/** Whether a heading has the form of a name, or another sheet of the file has it as one. */
export const isKnownName = (heading: Heading, name: string, file: FileNames): boolean =>
  FORMS.some(([party, is]) => is(heading) || file.has(party, name)) || file.has('client', name);

/** Whether the year in a heading is part of a name: "Sample Harbor Co-Invest 2021". */
export function isNameWithYear(heading: Heading, file: FileNames): boolean {
  if (!heading.isYear || knownHeading(heading) !== null) return false;
  const words = readHeading(wordsBeside(heading));
  return isKnownName(heading, heading.text, file) || isKnownName(words, words.text, file);
}

/** Whether headings give one name with several years: "Sample Beach Co-Invest I 2025" beside 2026. */
export function areYearsOfOne(headings: readonly Heading[]): boolean {
  const names = headings.filter(({ isYear }) => isYear).map(wordsBeside);
  return new Set(names).size < names.length && names.every(isOneVehicle);
}

/** Whose some names are, by the lists of the file or by the form of every one of them. */
export function partyOfNames(names: readonly string[], file: FileNames): Party | null {
  const listed = PARTIES.find((party) => mostAre(names, (name) => file.has(party, name)));
  if (listed !== undefined) return listed;
  const headings = names.map(readHeading);
  return FORMS.find(([, is]) => headings.every((heading) => is(heading)))?.[0] ?? null;
}

/** What parts a figure and names nobody: "Gross" beside "Net", "Base case", "Senior". */
const OF_A_FIGURE =
  /^(?:gross|net|(?:un)?reali[sz]ed|opening|closing|high|low|mid|mean|median|average|min(?:imum)?|max(?:imum)?|ours?|theirs?|gp|lp|sponsor|manager|client|investor|level \d|debt|equity|common|preferred|senior|junior|mezzanine|principal|interest|public|private|direct|indirect|onshore|offshore|local|usd|current|prior|previous|new|old|before|after)$/i;
/** Whether a heading can be a name: it is none that is known, no figure and no case of a plan. */
export const canBeName = (heading: Heading): boolean => {
  const { text } = heading;
  return (
    knownHeading(heading) === null &&
    // "YTD", "Since inception": how long some amounts run.
    coversOf(heading)?.isSure !== true &&
    !namesFigure(heading) &&
    currencyNamed(text) === null &&
    !OF_A_FIGURE.test(text.trim()) &&
    !isBaseCase(text) &&
    !isOtherCase(text) &&
    !isPlanned(text, true) &&
    !isNoName(text)
  );
};

/** Whether words over figures can be the names of somebody: no strategies, no periods, no cases. */
export const couldBeNames = (names: readonly string[], lists: TermLists): boolean =>
  !areWhich(names) &&
  !areTerms(new Set(names), lists) &&
  names.every((name) => canBeName(readHeading(name)));

export interface NamesAcross {
  /** The names, each with the heading it is. */
  names: readonly { name: string; heading: Heading }[];
  /** Whose names the rows have already. */
  rows: ReadonlySet<Party>;
  /** The lines around the table. */
  said: readonly string[];
  file: FileNames;
  lists: TermLists;
  /** The rows are days and what stands under the names is known, so it is of somebody. */
  areOfSomebody: boolean;
  /** A title names one company: names without a form beside it are of its parts. */
  isOfOne: boolean;
  /** A line under them gives the sponsor or the sector of each, which only an investment has. */
  areInvestments?: boolean;
  /** What stands under them was committed. */
  areCommitments?: boolean;
}
export interface Whose {
  party: Party;
  /** The file or a title says it: "by vehicle". */
  isSaid: boolean;
  /** Nothing says it, and not even the form of the names does. */
  isGuess?: true;
  /** The same where only a person can tell: until one says what the rows are, they are asked about. */
  isOpen?: true;
}

/** "Fund II", "SRCI IV (indicated)": a name of a row of vehicles, and of no company. */
const isOneOfOurs = (name: string): boolean => {
  const bracket = name.trim().endsWith(')') ? name.lastIndexOf('(') : -1;
  const own = (bracket > 0 ? name.slice(0, bracket) : name).trim();
  return !isCompanyLike(own) && (isNumbered(own) || isOurs(own) || isFundLike(own));
};

/** Whose the names across a table are, and whether more than their form tells; null when nothing does. */
export function partyAcross({
  names: all,
  rows,
  said,
  file,
  lists,
  areOfSomebody,
  isOfOne,
  areInvestments = false,
  areCommitments = false,
}: NamesAcross): Whose | null {
  const names = all.map(({ name }) => name);
  const free = PARTIES.filter((party) => !rows.has(party));
  // "Common | Preferred" and "Low | Base | High" are nobody's names, whatever else was made of them.
  if (areWhich(names)) return null;
  const listed = free.find((party) => mostAre(names, (name) => file.has(party, name)));
  if (listed !== undefined) return { party: listed, isSaid: true };
  if (areTerms(new Set(names), lists)) return null;
  const inTitle = new Set(said.flatMap(partiesSaid));
  // Clients commit to vehicles of ours, whatever a title calls those.
  const areOurs = rows.has('client') || mostAre(names, isOurs);
  if (inTitle.delete('fund')) inTitle.add(areOurs ? 'vehicle' : 'fund');
  if (inTitle.delete('company')) inTitle.add(mostAre(names, isOfSponsor) ? 'fund' : 'company');
  const [party, another] = [...inTitle].filter((one) => free.includes(one));
  if (party !== undefined && another === undefined) return { party, isSaid: true };
  // What clients commit to is ours, and a fund of a manager only where the file lists it as one.
  if (areCommitments && rows.has('client') && free.includes('vehicle') && names.every(isOneOfOurs))
    return { party: 'vehicle', isSaid: false };
  const areNames = all.every(({ heading }) => canBeName(heading));
  if (areCommitments && areNames && areClients(names, { rows, said, file }))
    return { party: 'client', isSaid: false };
  const formed = FORMS.find(
    ([one, is]) => free.includes(one) && all.every(({ heading }) => is(heading)),
  );
  if (formed !== undefined) return { party: formed[0], isSaid: false };
  if (!areNames) return null;
  if (areInvestments && free.includes('company') && !mostAre(names, isOurs))
    return { party: mostAre(names, isOfSponsor) ? 'fund' : 'company', isSaid: true };
  if (isOfOne || said.some((text) => partsByOther(text, rows))) return null;
  // Among vehicles that are called what they are, one goes by the name of its client.
  if (free.includes('vehicle') && mostAre(names, isOurs))
    return { party: 'vehicle', isSaid: false };
  // Those who invest with us have accounts with our vehicles, and are no companies.
  if (haveAccounts(names, { rows, said, file })) return { party: 'client', isSaid: false };
  // Beside companies, clients or funds stand the vehicles that hold them, and beside those companies.
  const areTheirs = !areOurs && mostAre(names, isFundLike);
  const areHolders = areOurs || (!areTheirs && rows.size > 0 && !rows.has('vehicle'));
  const guess = areHolders ? 'vehicle' : areTheirs ? 'fund' : 'company';
  if (rows.has(guess) || (rows.size === 0 && !areOfSomebody)) return null;
  return { party: guess, isSaid: false, ...(areOfSomebody ? { isGuess: true } : { isOpen: true }) };
}

/** What to ask of names across a table that nothing explains; `figure` is what stands under them. */
export function askWhose({ party, has, which, figure, cell }: OpenNames): BookFinding {
  const by = figure === '' ? `By ${party}` : `${figure} by ${party}`;
  return say(
    'by_party',
    'warning',
    `It has ${has} for each name (${which}), and nothing says whose names they are, so nothing on it is read. Say what the rows are to have the names read as ${CALLED[party].many}, or write whose they are in a line over the table: "${by}".`,
    null,
    cell,
  );
}
export interface OpenNames {
  party: Party;
  /** How many columns each of them has: "a column". */
  has: string;
  /** The names, with the column of each. */
  which: string;
  figure: string;
  /** The cell of the first of them. */
  cell: string | null;
}
