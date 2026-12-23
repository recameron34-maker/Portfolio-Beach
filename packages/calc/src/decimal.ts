import { Decimal as DecimalBase } from 'decimal.js';

/**
 * A private Decimal constructor so the library's precision and rounding never depend on, or
 * change, the global decimal.js configuration of a consumer (docs/17 section 4).
 */
export const Decimal = DecimalBase.clone({
  precision: 34,
  rounding: DecimalBase.ROUND_HALF_UP,
  toExpNeg: -30,
  toExpPos: 30,
});
export type Decimal = DecimalBase;

/** Money, rates and multiples enter as strings or Decimals. JS numbers are rejected on purpose. */
export type DecimalInput = string | DecimalBase;

export class CalcError extends Error {
  constructor(
    message: string,
    public readonly code: string,
  ) {
    super(message);
    this.name = 'CalcError';
  }
}

export function D(value: DecimalInput): Decimal {
  if (typeof value === 'number') {
    throw new CalcError(
      'JS numbers are not accepted for money or rates; pass a string',
      'number_input',
    );
  }
  // One of the library's own is handed back as it is: a decimal is never changed once it is made.
  const isOurs = value instanceof Decimal && value.constructor === Decimal;
  const d = isOurs ? value : new Decimal(value);
  if (!d.isFinite()) throw new CalcError(`not a finite decimal: ${String(value)}`, 'not_finite');
  return d;
}

/** The decimal places a result travels with (docs/08 section 1). */
export const RESULT_PLACES = 10;

/**
 * A result as the API contract's decimal string: rounded half up to ten places with this
 * library's settings, never an exponent, trailing zeros dropped ("0.2", not "0.2000000000");
 * null stays null, the missing placeholder (docs/06 section 3). The one rendering the API and the
 * preview simulation share.
 */
export function toDecimalString(value: Decimal | null): string | null {
  return value === null ? null : decimalStringOf(value);
}

/** `toDecimalString` for a result that is there: the same rendering, and a string for certain. */
export function decimalStringOf(value: Decimal): string {
  return trimFractionZeros(value.toFixed(RESULT_PLACES));
}

/**
 * A decimal string without the zeros that end its fraction, nor a point left bare: "0.2000" is
 * "0.2" and "5.00" is "5". A string with no point is a whole number and keeps its zeros. Counted
 * in a loop, so the time taken grows with the length of the text and no faster.
 */
export function trimFractionZeros(text: string): string {
  if (!text.includes('.')) return text;
  let end = text.length;
  while (text[end - 1] === '0') end -= 1;
  if (text[end - 1] === '.') end -= 1;
  return text.slice(0, end);
}

/**
 * A figure held to the places a result travels with, before it is used again: what a reader
 * receives is then what the next figure was worked out from, to the last place. A figure that
 * rounds to nothing is zero, never a negative zero.
 */
export function heldAsItTravels(value: Decimal): Decimal {
  const rounded = value.toDecimalPlaces(RESULT_PLACES);
  return rounded.isZero() ? ZERO : rounded;
}

export function isZero(value: Decimal): boolean {
  return value.isZero();
}

export const ZERO = new Decimal(0);
export const ONE = new Decimal(1);

/**
 * Arithmetic wide enough that a product of any three figures the record can hold is exact, so a
 * value is the exact quotient rounded once and not a rounding of a rounding.
 */
const Wide = DecimalBase.clone({ precision: 120, rounding: DecimalBase.ROUND_HALF_UP });

/** An exact figure in the wide arithmetic. */
export const wide = (value: DecimalInput): Decimal => new Wide(D(value));

/**
 * A figure worked in the wide arithmetic, brought back to the 34 significant digits every answer
 * of the library holds: the last digits of a long chain of divisions are dropped once, here.
 */
export const narrow = (value: Decimal): Decimal =>
  new Decimal(value.toSignificantDigits(34, DecimalBase.ROUND_HALF_UP));

/** Rounded half up to the cent; what rounds to nothing is zero, never a negative zero. */
export function toCents(value: Decimal): Decimal {
  const rounded = new Decimal(value.toDecimalPlaces(2, DecimalBase.ROUND_HALF_UP).toFixed());
  return rounded.isZero() ? ZERO : rounded;
}

/** A figure as it travels (docs/08 section 1): held to ten places first, so nothing travels as a negative zero. */
export function travels(value: Decimal): string;
export function travels(value: Decimal | null): string | null;
export function travels(value: Decimal | null): string | null {
  return value === null ? null : decimalStringOf(heldAsItTravels(value));
}
