import { filterText, uuid } from '@pb/contracts';
import type { CompanyFund, CompanyList, CompanyNoPart, CompanyRow } from '@pb/contracts';
import { namesHold } from '@pb/workflows';
import {
  formatDate,
  formatMoneyM,
  formatMoneyMIn,
  formatPct,
  joinList,
  plural,
  withSign,
} from '../../lib/format.js';

/*
 * Companies across our vehicles and the funds they are in, as their pages show them (docs/08 rule
 * 27.3; decision 0041, D27): what the address of the list may say, which companies that is, and
 * the words for who holds one. Every figure is the API's. Pure.
 */

/* ---- Which companies ---- */

/** The ways to hold a company, as the list offers them. */
export const SHOWS = {
  held: 'Held now',
  direct: 'Held by our vehicles',
  funds: 'Held by funds we are in',
  flagged: 'On the watchlist',
  sold: 'Sold',
  all: 'Every company',
} as const;
export type Show = keyof typeof SHOWS;
export const isShow = (value: unknown): value is Show =>
  typeof value === 'string' && value in SHOWS;

/** What the list is narrowed by, by the words of its address. */
export interface CompanySearch {
  q?: string;
  /** Absent, those held now. */
  show?: Exclude<Show, 'held'>;
  vehicle?: string;
  sector?: string;
}

/** A value the address cannot mean is dropped, never an error page. */
export function parseCompanySearch(search: Record<string, unknown>): CompanySearch {
  const { show } = search;
  const [q, vehicle, sector] = [
    filterText.safeParse(search.q),
    uuid.safeParse(search.vehicle),
    filterText.safeParse(search.sector),
  ];
  return {
    ...(q.success ? { q: q.data } : {}),
    ...(isShow(show) && show !== 'held' ? { show } : {}),
    ...(vehicle.success ? { vehicle: vehicle.data } : {}),
    ...(sector.success ? { sector: sector.data } : {}),
  };
}

export const isNarrowed = (address: CompanySearch): boolean => Object.keys(address).length > 0;

/** Held by a vehicle, or sold and still owed for: what is still to come is in the NAV (docs/08 section 2). */
export const isDirect = ({ direct }: CompanyRow): boolean =>
  direct.held > 0 || direct.value !== null;
export const isThroughFunds = ({ through }: CompanyRow): boolean => through.funds.length > 0;

const IS: Readonly<Record<Show, (company: CompanyRow) => boolean>> = {
  held: (company) => isDirect(company) || isThroughFunds(company),
  direct: isDirect,
  funds: isThroughFunds,
  flagged: ({ flags }) => flags.bad + flags.watch > 0,
  sold: ({ direct }) => direct.held === 0 && direct.sold > 0,
  all: () => true,
};

/** Whoever and whatever a company is looked for by. */
const namesOf = ({ name, sponsors, direct, through }: CompanyRow): string[] => [
  name,
  ...[...sponsors, ...direct.vehicles, ...through.funds, ...through.otherFunds].map(
    (one) => one.name,
  ),
];

/** The companies an address means, in the order they came. */
export const companiesShown = (
  items: readonly CompanyRow[],
  { q, show, vehicle, sector }: CompanySearch,
): CompanyRow[] =>
  items.filter(
    (company) =>
      IS[show ?? 'held'](company) &&
      (q === undefined || namesHold(namesOf(company), q)) &&
      (vehicle === undefined || company.direct.vehicles.some(({ id }) => id === vehicle)) &&
      (sector === undefined || company.sector === sector),
  );

/* ---- Who holds one ---- */

/** Names one after the other; of more than three the first two and how many more. */
const named = (all: readonly { name: string }[]): string => {
  const names = all.map(({ name }) => name);
  return names.length <= 3
    ? joinList(names)
    : `${names.slice(0, 2).join(', ')} and ${String(names.length - 2)} more`;
};

const NOT_OURS = 'None of our vehicles is in this fund';

/** Who holds a company, and what a second line adds. */
export function heldBy(company: CompanyRow): { main: string; sub: string | undefined } {
  const { direct, through } = company;
  const holding = direct.vehicles.filter(({ holds }) => holds);
  const sellers = direct.vehicles.filter(({ holds }) => !holds);
  if (holding.length > 0) return { main: named(holding), sub: undefined };
  if (isDirect(company)) return { main: 'Sold, money still to come', sub: `By ${named(sellers)}` };
  const soldBy = sellers.length === 0 ? null : named(sellers);
  if (isThroughFunds(company))
    return {
      main: named(through.funds),
      sub:
        soldBy !== null
          ? `Sold by ${soldBy}`
          : through.funds.length === 1
            ? 'A fund we are in'
            : 'Funds we are in',
    };
  if (soldBy !== null) return { main: 'Sold', sub: `By ${soldBy}` };
  return through.otherFunds.length === 0
    ? { main: 'Nobody on record', sub: undefined }
    : {
        main: named(through.otherFunds),
        sub: through.otherFunds.length === 1 ? NOT_OURS : 'None of our vehicles is in these funds',
      };
}

/** What the estimate of our part through funds is of, or why there is none. */
export function throughWords({ through: { funds, estimated } }: CompanyRow): {
  sub?: string;
  why?: string;
} {
  if (funds.length === 0) return { why: 'No fund we are in holds it' };
  if (estimated === 0)
    return { why: 'Our part cannot be estimated yet: its page says what is missing' };
  return {
    sub:
      estimated === funds.length
        ? plural(funds.length, 'fund')
        : `${String(estimated)} of ${plural(funds.length, 'fund')}`,
  };
}

/** Why a figure of what we hold ourselves, or of the company, is open. */
export function openDirectWords({ direct, through }: CompanyRow): {
  value: string;
  cost: string;
  figures: string;
} {
  if (direct.held > 0)
    return {
      value: 'No value of it is on record',
      cost: 'What was invested is not on record',
      figures: 'No quarter of its own figures is on record',
    };
  const own = direct.sold > 0 ? 'Sold, and nothing is still owed' : 'Not held by our vehicles';
  return {
    value: own,
    cost: direct.sold > 0 ? 'Sold: nothing is invested in it any more' : own,
    figures:
      direct.sold > 0 || through.funds.length + through.otherFunds.length === 0
        ? 'No quarter of its own figures is on record'
        : 'Only a fund holds it: its quarters are kept with a position of ours',
  };
}

/** "+12.5% YoY" under a figure of the twelve months; nothing where the year before is open. */
export const yoyText = (growth: string | null | undefined): string | undefined =>
  growth === null || growth === undefined ? undefined : `${withSign(formatPct(growth))} YoY`;

/* ---- What they come to ---- */

/** How the values of the list come to the NAV of Home; empty with nothing held. */
export function tieWords({ totals }: CompanyList): string {
  const { nav, withoutValue, inFunds, direct } = totals;
  const one = withoutValue === 1;
  if (nav === null)
    return withoutValue === 0
      ? ''
      : one
        ? 'The one position held has no value on record yet.'
        : `None of the ${String(withoutValue)} positions held has a value on record yet.`;
  const held = `Held directly ${formatMoneyM(direct.value ?? '0')}`;
  const funds =
    inFunds.positions === 1
      ? 'our position in a fund'
      : `our ${String(inFunds.positions)} positions in funds`;
  const both = `${held} and ${funds} ${formatMoneyM(inFunds.value ?? '0')} make`;
  if (withoutValue === 0)
    return inFunds.positions === 0
      ? `${held}: that is the whole NAV on Home.`
      : `${both} the NAV of ${formatMoneyM(nav)} on Home.`;
  const open = `${plural(withoutValue, 'position')} held ${one ? 'has' : 'have'} no value on record and ${one ? 'is' : 'are'} in no sum, so Home shows no NAV yet.`;
  return `${inFunds.positions === 0 ? held : `${both} ${formatMoneyM(nav)}`}. ${open}`;
}

/* ---- Our part of what a fund holds ---- */

/** What our share of a fund is worked out from: what we committed, of what it closed at. */
export function ofFinalSize({ finalSize, ours }: CompanyFund): string | undefined {
  if (ours.committed.length === 0) return undefined;
  const committed = joinList(
    ours.committed.map(({ amount, currency }) => formatMoneyMIn(amount, currency)),
  );
  return finalSize === null
    ? committed
    : `${committed} of ${formatMoneyMIn(finalSize.amount, finalSize.currency)}`;
}

const NO_PART: Readonly<Record<CompanyNoPart, (fund: CompanyFund) => string>> = {
  no_commitment: () => NOT_OURS,
  no_final_size: () => "The fund's final size is not on record",
  other_currency: () => 'Our commitment, the final size and the figures are not in one currency',
  above_final_size: () => "We committed more than the fund's final size: check both",
  not_stated: () => 'The fund has stated no value of it on or before this day',
  no_longer_stated: ({ asOf, statedOn }) =>
    `The fund's figures of ${formatDate(statedOn)} leave it out: those of ${formatDate(asOf)} no longer count`,
};

/** Why our part of what a fund holds is open; undefined where it is not. */
export const openPartWords = (fund: CompanyFund): string | undefined =>
  fund.ours.reason === null ? undefined : NO_PART[fund.ours.reason](fund);

/** Whether a fund has stated newer figures of other companies than it has of this one. */
export const isOlder = ({ asOf, statedOn }: CompanyFund): boolean =>
  asOf !== null && statedOn !== null && asOf < statedOn;
