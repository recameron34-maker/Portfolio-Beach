import type { BookKind } from '@pb/contracts';
import { UNIT_WORDS } from './measures.js';
import { upper } from './say.js';
import type { Fact } from './sheet-facts.js';
import type { TableColumn } from './table.js';
import type { Unit } from './values.js';
import { LEAVES_OUT } from './workbook-facts.js';
import type { SaidElsewhere } from './workbook-facts.js';

/*
 * The unit of the amounts of a sheet that states none, where another page of the workbook does
 * (decision 0041, D51): "All figures in USD thousands unless stated otherwise" on the cover. It is
 * taken where the amounts bear it out. Amounts that are typed in full, that stay too small, or that
 * stand beside a heading with another unit make it a question, which names what each of them says:
 * one sheet of a workbook in full is as common as a cover that is right for them all.
 */

/** How many digits half the amounts of a sheet have at the least and at the most in the unit of the page. */
const FEWEST: Partial<Record<BookKind, number>> = {
  fund: 7,
  cash_flow: 5,
  notice: 4,
  security: 4,
  commitment_plan: 6,
};
const FEWEST_ELSE = 6;
const MOST: Partial<Record<BookKind, number>> = {
  quarter: 12,
  fund: 12,
  // A payment of hundreds of millions is one that was typed in full, on a sheet the cover forgot.
  cash_flow: 8,
  notice: 8,
  security: 8,
};
const MOST_ELSE = 9;

export interface UnitInput {
  kind: BookKind;
  elsewhere: SaidElsewhere | undefined;
  /** The digits before the decimal mark of the amounts that state no unit, in the order of their size. */
  digits: readonly number[];
  /** The columns whose heading states a unit of its own. */
  headed: readonly { column: TableColumn; unit: Unit }[];
  /** The currency of small units adds some: a million yen is little. */
  more: number;
}

export interface UnitElsewhere {
  /** The unit to apply to the amounts that state none, with where it stands. */
  taken: { unit: Unit; from: string } | null;
  /** The question for the sheet, where something speaks against it. */
  question: string | null;
}

const WHICH = 'Are the amounts whole, in thousands or in millions?';
const says = ({ from, value }: Fact): string => `${from} says ${value}`;
const quotes = ({ from, value }: Fact): string => `${from} says "${value}"`;

/** What the pages of the workbook give for the unit of a sheet; null when they give nothing. */
export function unitElsewhere(input: UnitInput): UnitElsewhere | null {
  const { kind, elsewhere, digits, headed, more } = input;
  const [first, second] = elsewhere?.units ?? [];
  const middle = digits[Math.floor(digits.length / 2)];
  if (first === undefined || middle === undefined) return null;
  const ask = (question: string): UnitElsewhere => ({ taken: null, question });
  if (second !== undefined) return ask(`${WHICH} ${upper(says(first))}, and ${says(second)}.`);
  const { unit, from } = first;
  // What cannot be read is no reason to ask of amounts that look whole.
  if (unit === null) return { taken: null, question: null };
  const other = headed.find((one) => one.unit !== unit);
  if (other !== undefined && !first.isUnless)
    return ask(
      `${WHICH} ${upper(says(first))}, and the heading of column ${other.column.letter} says ${UNIT_WORDS[other.unit]}. One answer is for every amount here, so where both are right, write the unit into the other headings and add the file again.`,
    );
  if (unit === '1') return { taken: null, question: null };
  const size = middle + unit.length - 1;
  if (size > (MOST[kind] ?? MOST_ELSE) + more)
    return ask(
      `Are the amounts whole, or in ${UNIT_WORDS[unit]}? ${upper(says(first))}, and the figures look whole already.`,
    );
  if (size < (FEWEST[kind] ?? FEWEST_ELSE))
    return ask(`${WHICH} ${upper(says(first))}, and most of them are small for that too.`);
  return { taken: { unit, from }, question: null };
}

/** The question about amounts that are small for whole ones, with what the pages do say of it. */
export function whySmall(elsewhere: SaidElsewhere | undefined): string {
  const [first] = elsewhere?.units ?? [];
  if (first?.unit === null)
    return `${WHICH} ${upper(quotes(first))}, and ${first.isOpen ? LEAVES_OUT : 'that is none of them'}.`;
  if (first !== undefined)
    return `${WHICH} ${upper(says(first))}, and most of them are small for that.`;
  const own = elsewhere?.unitOfItsOwn ?? null;
  const hint = own === null ? '' : ` ${upper(says(own))} of its own figures.`;
  return `${WHICH} Nothing on the sheet says, and most of them are small for whole amounts.${hint}`;
}

/** The one unit the pages of the workbook state, for rows that stand under no heading with one. */
export function unitOfPages(
  elsewhere: SaidElsewhere | undefined,
): { unit: Unit; from: string } | null {
  const [first, second] = elsewhere?.units ?? [];
  if (first === undefined || second !== undefined || first.unit === null) return null;
  return { unit: first.unit, from: first.from };
}
