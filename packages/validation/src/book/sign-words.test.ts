import { describe, expect, it } from 'vitest';
import { signsIn, signsOfHeading } from './sign-words.js';

const said = (signs: { above: string; below: string } | null): string =>
  signs === null ? 'nothing' : `${signs.above} above, ${signs.below} below`;

describe('what a heading says of the signs under it', () => {
  it.each([
    ['Contributions / (distributions)', 'paid above, back below'],
    ['Contributions/(Distributions)', 'paid above, back below'],
    ['Contributions (distributions)', 'paid above, back below'],
    ['Net contributions / (distributions) (USD m)', 'paid above, back below'],
    ['Paid / (received)', 'paid above, back below'],
    ['Capital calls / (distributions), $', 'paid above, back below'],
    ['Drawdown / (repayment)', 'paid above, back below'],
    ['Purchases / (sales)', 'paid above, back below'],
    ['Net to pay / (receive)', 'paid above, back below'],
    ['Contributions less distributions', 'paid above, back below'],
    ['Calls (+) / distributions (-)', 'paid above, back below'],
    ['+ Calls / - Distributions', 'paid above, back below'],
    ['Amount (calls +, distributions -)', 'paid above, back below'],
    ['Amount (distributions negative)', 'paid above, back below'],
    ['(Out) / in', 'back above, paid below'],
    ['In / (out)', 'back above, paid below'],
    ['Cash in / (out)', 'back above, paid below'],
    ['(Contributions) / distributions', 'back above, paid below'],
    ['Paid (-) / received (+)', 'back above, paid below'],
    ['Paid (-) and received (+)', 'back above, paid below'],
    ['Received / (paid)', 'back above, paid below'],
    ['Amount (money out is negative)', 'back above, paid below'],
  ])('%s: %s', (heading, expected) => {
    expect(said(signsOfHeading(heading))).toBe(expected);
  });

  it.each([
    'Amount',
    'Amount (USD m)',
    'Net cash flow',
    'Gain / (loss)',
    'Net income / (loss)',
    'Increase / (decrease)',
    'Contributions',
    '(Distributions)',
    'Contributions (negative)',
    'Distributions (incl. recallable)',
    'Contributions / distributions',
    'Contributions and distributions',
    'Calls (net of fees)',
    'Net debt / (cash)',
    'Over / (under) funded',
    'Called / committed',
    'C/D',
  ])('%s: nothing', (heading) => {
    expect(said(signsOfHeading(heading))).toBe('nothing');
  });
});

describe('what a line of text says of the signs', () => {
  it.each([
    ['Money out in brackets, money in without', 'back above, paid below'],
    ['money paid in is negative', 'back above, paid below'],
    ['Capital calls negative', 'back above, paid below'],
    ['(-) contributions', 'back above, paid below'],
    ['Negative = capital called', 'back above, paid below'],
    ['Amounts in USD. Contributions are shown as negative numbers.', 'back above, paid below'],
    ['Note: money out is negative', 'back above, paid below'],
    ['- = paid, + = received', 'back above, paid below'],
    ['Outflows in red', 'back above, paid below'],
    ['Brackets mean money back to us.', 'paid above, back below'],
    ['Net = called less distributed, brackets mean we receive.', 'paid above, back below'],
    ['Calls are plus and money back is minus, as the sponsor books it.', 'paid above, back below'],
    ['Distributions in brackets', 'paid above, back below'],
    ['Brackets: distributions', 'paid above, back below'],
    ['Contributions / (distributions), 2026', 'paid above, back below'],
    ['Positive amounts are contributions', 'paid above, back below'],
  ])('%s: %s', (text, expected) => {
    expect(said(signsIn(text))).toBe(expected);
  });

  it.each([
    'Contributions and distributions, 2026',
    'Capital calls and distributions (USD m)',
    'C = capital called, D = distributed, V = value at the quarter end.',
    'Negative distributions are corrections of an earlier one',
    '- Distributions are paid at the end of June',
    'Contributions without fees',
    'Distributions to Red Cedar Demo',
    'Contributions and distributions (received)',
    'Payments (contributions) by date',
    'A loss is shown in brackets',
    'Distributions are net of withholding tax',
    'Brackets are negative',
    'Fees in brackets',
  ])('%s: nothing', (text) => {
    expect(said(signsIn(text))).toBe('nothing');
  });
});
