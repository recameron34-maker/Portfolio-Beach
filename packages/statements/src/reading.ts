import type { Unit } from '@pb/ai';
import type { IsoDate } from '@pb/calc';
import type { PaperKind } from './figures.js';
import { quoteOf } from './quotes.js';
import type { Words } from './quotes.js';
import type { PaperLine } from './paper.js';

/** One figure as the paper states it, or a gap and why it is one. */
export interface ReadFigure {
  /**
   * As printed, in plain digits: a money figure in its own unit, a percentage as a share of one,
   * a date as year, month and day. Null is a gap: it was not found on the paper, or is not clear there.
   */
  value: string | null;
  /** Null for a money figure that is not in US dollars or whose currency the paper never names, for a multiple, and for a name. */
  unit: Unit | null;
  page: number | null;
  /** The words on that page the value came from, at most 150 characters. */
  quote: string | null;
  /** Label, column and unit are known, nothing on the paper says otherwise, and the sums that cover it add up. */
  sure: boolean;
  /** Why it is a gap, or why it is not sure. */
  why: string | null;
  /** A money figure in whole units of the paper's own currency, whatever that is. */
  amount: string | null;
  /** Its unit is printed with it, as in "$25.0 million": what the paper or a person says of the others does not change it. */
  ownUnit?: true;
  /** A date of which only the month is printed, kept by the last day of it. */
  monthOnly?: true;
}

export interface PaperCheck {
  name: string;
  agrees: boolean;
  says: string;
  /** The figures it is about, by their keys, and what is said of the doubted ones where it does not agree. */
  about?: { keys: readonly string[]; why: string };
}

/** A row of a fund's schedule of investments: a company, or one of the securities held in it. */
export interface PaperHolding {
  company: string;
  /** "Class A units", where the schedule lists what is held in each company. */
  security: string | null;
  cost: ReadFigure;
  value: ReadFigure;
  /** How much of the company is the fund's. */
  ownership: ReadFigure;
  /** The day the fund first invested in it. */
  since: ReadFigure;
  /** What the company does and where it is, in the paper's own words. */
  sector: ReadFigure;
  place: ReadFigure;
  /** The paper lists it among those the fund has sold, or gives it no value and what came back. */
  sold: boolean;
  /** Which of the paper's schedules the row is of, counted from 0. */
  schedule: number;
}

/** A total that a schedule prints, against the rows it stands under. */
export interface PaperTotal {
  page: number;
  /** Its own words on the paper, which may be none. */
  label: string;
  of: 'cost' | 'value';
  stated: ReadFigure;
  /** What the rows come to, in the unit of the total. */
  added: ReadFigure;
  agrees: boolean;
}

/** An account a statement or a notice gives figures of its own for, by the name the paper has for it. */
export interface PaperAccount {
  name: string;
  page: number;
  /** The words that name it there. */
  quote: string;
  /** What it closes on, or what is called from it or paid to it, in whole units; null where it stays open. */
  amount: string | null;
}

export interface PaperReading {
  kind: PaperKind | null;
  /** The words that decided it. */
  evidence: string[];
  /** As written on the paper; linking to the record is not done here. */
  fund: ReadFigure;
  investor: ReadFigure;
  manager: ReadFigure;
  company: ReadFigure;
  /** The code of the currency the paper is in, or null when it does not say. */
  currency: string | null;
  figures: Record<string, ReadFigure>;
  /** What adds up and what does not, in plain words. */
  checks: PaperCheck[];
  /** What a person should know: a page is a scan, two columns could both be ours, a figure appears twice with different values. */
  notes: string[];
  /** The companies of a fund report's schedule of investments. Their figures are sure where they add up to its totals. */
  holdings: PaperHolding[];
  /** What its schedules print as the total of their rows. */
  totals: PaperTotal[];
  /** The accounts a statement or a notice gives apart, by name; none where it is for one. */
  accounts: PaperAccount[];
}

/** No more than is known: the paper may give it under a name that is not on the lists. */
export const NOT_STATED = 'It was not found on the paper.';

/** A gap: nothing is answered, and why. */
export const gap = (
  why: string = NOT_STATED,
  at?: { page: number; quote: string },
): ReadFigure => ({
  value: null,
  unit: null,
  page: at?.page ?? null,
  quote: at?.quote ?? null,
  sure: false,
  why,
  amount: null,
});

/** Something found on the paper with where it stands. */
export interface Found {
  page: number;
  quote: string;
}

/** A date read from the paper. */
export function dateFigure(iso: IsoDate, found: Found, why: string | null): ReadFigure {
  const { page, quote } = found;
  return { value: iso, unit: 'DATE', page, quote, sure: why === null, why, amount: null };
}

/** Where words and the figure after them stand, as a page and a quote. */
export function foundAt(
  lines: readonly PaperLine[],
  words: readonly Words[],
  at: number,
  place: { from: number; end: number },
): Found {
  return { page: lines[at]?.page ?? 1, quote: quoteOf(lines, words, at, place) };
}
