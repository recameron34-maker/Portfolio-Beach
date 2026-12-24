import { D } from '@pb/calc';
import { bookField, countryIn, countryNameOf } from '@pb/validation';
import type { Said } from './book-facts.js';
import { sameName } from './companies.js';
import { groupedBy } from './groups.js';
import type { PointedType } from './pointed.js';
import { gap } from './reading.js';
import type { PaperHolding, ReadFigure } from './reading.js';

/*
 * A schedule has a row for each security, a report has several schedules, and the record has one
 * line for each company a fund holds, at a day. This is the way from the one to the other: the
 * securities of a company are added up, the schedule that names the most companies goes before
 * those that name fewer, and what the fund has sold is not among what it holds.
 */

/** A company of a fund as one line of the record. Its cost and its value may each be several figures. */
export interface HeldCompany {
  company: string;
  cost: ReadFigure[];
  value: ReadFigure[];
  ownership: ReadFigure;
  since: ReadFigure;
  sector: ReadFigure;
  place: ReadFigure;
  /** What is added up, where that is more than one. */
  securities: string[];
}

export interface HeldCompanies {
  held: HeldCompany[];
  /** The companies its paper lists as sold. */
  sold: string[];
}

export function heldCompanies(holdings: readonly PaperHolding[]): HeldCompanies {
  const sizes = new Map<number, number>();
  for (const [schedule, rows] of groupedBy(holdings, (one) => one.schedule))
    sizes.set(schedule, new Set(rows.map(({ company }) => sameName(company))).size);
  const out: HeldCompanies = { held: [], sold: [] };
  for (const rows of groupedBy(holdings, ({ company }) => sameName(company)).values()) {
    const [largest] = [...new Set(rows.map(({ schedule }) => schedule))].toSorted(
      (a, b) => (sizes.get(b) ?? 0) - (sizes.get(a) ?? 0) || a - b,
    );
    const own = rows.filter(({ schedule }) => schedule === largest);
    const [first] = own;
    if (first === undefined) continue;
    const kept = own.filter(({ sold }) => !sold);
    if (kept.length === 0) out.sold.push(first.company);
    else out.held.push(oneOf(first.company, kept, rows));
  }
  return out;
}

function oneOf(
  company: string,
  rows: readonly PaperHolding[],
  all: readonly PaperHolding[],
): HeldCompany {
  const said = (key: 'since' | 'sector' | 'place'): ReadFigure[] =>
    [...rows, ...all].map((row) => row[key]).filter(({ value }) => value !== null);
  // A dash beside the figure of another security says nothing more.
  const some = (figures: readonly ReadFigure[]): ReadFigure[] => {
    const told = figures.filter(({ value }) => value !== null);
    return told.length > 0 ? told : figures.slice(0, 1);
  };
  const [share = gap(), ...others] = some(rows.map(({ ownership }) => ownership));
  const isOne = others.every(({ value }) => D(value ?? '0').eq(share.value ?? '0'));
  const [earliest] = said('since').toSorted((a, b) => ((a.value ?? '') < (b.value ?? '') ? -1 : 1));
  return {
    company,
    cost: some(rows.map(({ cost }) => cost)),
    value: some(rows.map(({ value }) => value)),
    // The shares of two securities are not one of the company.
    ownership: isOne ? share : gap(),
    since: earliest ?? rows.find(({ since }) => since.quote !== null)?.since ?? gap(),
    sector: said('sector')[0] ?? gap(),
    place: said('place')[0] ?? gap(),
    securities:
      rows.length < 2 ? [] : rows.map(({ security }, index) => security ?? `line ${index + 1}`),
  };
}

/** The value of a list that a paper means by its own words, or a gap. */
export type TermReader = (field: string, words: ReadFigure) => ReadFigure;

/** What a paper says of one company, each thing with the field of the record it goes to. */
export function saidOf(one: HeldCompany, termOf: TermReader): Said[] {
  const { company, cost, value, ownership, since, sector, place } = one;
  const said = (field: string, type: PointedType, figure: ReadFigure): Said => ({
    key: field,
    heading: bookField('fund_holding', field)?.label ?? field,
    type,
    figure,
    field,
    of: company,
  });
  // "Munich, Germany" gives the country, and with it the region it is in.
  const country = countryIn(place.value ?? '');
  const region = country === null ? place : { ...place, value: countryNameOf(country) };
  return [
    said('sector', 'term', termOf('sector', sector)),
    said('geography', 'term', termOf('geography', region)),
    ...(country === null ? [] : [said('headOfficeCountry', 'term', { ...place, value: country })]),
    said('firstInvested', 'date', since),
    ...cost.map((figure) => said('cost', 'money', figure)),
    ...value.map((figure) => said('value', 'money', figure)),
    said('ownership', 'percent', ownership),
  ];
}
