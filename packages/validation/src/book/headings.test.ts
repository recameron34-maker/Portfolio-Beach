import { describe, expect, it } from 'vitest';
import type { BookKind } from '@pb/contracts';
import {
  fieldOfHeading,
  fieldsOfHeading,
  headingKey,
  kindOfSheetName,
  knownHeading,
  readHeading,
} from './headings.js';
import { BOOK_KIND_SPECS, READ_KINDS, readFieldsOf } from './kinds.js';

/* The words people put over a column (decision 0041, D7). */

const field = (kind: BookKind, text: string): string | null | undefined =>
  fieldOfHeading(kind, readHeading(text))?.field;

describe('headingKey', () => {
  it('gives one form to one meaning: case, accents, plurals, order, spelling and signs', () => {
    const same = [
      ['Capital Called', 'called capital', 'CAPITAL-CALLED'],
      ['Distributions to date', 'Distribution since inception', 'ITD distributions'],
      ['Unrealised Value', 'unrealized values'],
      ['Investment #', 'investment number', 'Investment No.'],
      ['% Owned', 'Percent owned', 'owned %'],
      ['Net asset value', 'NAV'],
      ['As-of date', 'As at date'],
    ];
    for (const [first = '', ...others] of same)
      for (const other of others) expect(headingKey(other), other).toBe(headingKey(first));
    expect(headingKey('Distribution date')).not.toBe(headingKey('Distributions to date'));
    expect(headingKey('Paid in')).not.toBe(headingKey('Paid'));
  });
});

describe('readHeading', () => {
  it('leaves "in" with what was paid, whatever unit stands behind it', () => {
    const cases = [
      ['Paid In ($m)', '1000000', '$'],
      ['Paid in (USD 000)', '1000', 'USD'],
      ['Paid in, USD 000', '1000', 'USD'],
      ['Paid in USD', null, 'USD'],
      ['PAID IN (US$ thousands)', '1000', 'USD'],
      ['Total paid in (USD)', null, 'USD'],
      ['Amount paid in (EUR m)', '1000000', 'EUR'],
      ['Capital paid in ($)', null, '$'],
      ['Cumulative paid in $mm', '1000000', '$'],
    ] as const;
    for (const [text, unit, currency] of cases) {
      const heading = readHeading(text);
      expect([heading.unit, heading.currency], text).toEqual([unit, currency]);
      expect(field('holding', text), text).toBe('paidIn');
    }
    // What a dividend, a fee or a carry is paid in is said of the money, and "in" goes with it.
    expect(readHeading('Dividends paid in USD').core).toBe(readHeading('Dividends paid').core);
    expect(readHeading('Value in USD m').core).toBe(readHeading('Value').core);
  });

  it('takes the unit and the currency off a heading, wherever they stand', () => {
    const cases: [string, string | null, string | null, string][] = [
      ['Fair Value ($)', null, '$', 'Fair value'],
      ['FMV (USD mm)', '1000000', 'USD', 'FMV'],
      ['Cost ($000s)', '1000', '$', 'Cost'],
      ["Cost ($'000)", '1000', '$', 'Cost'],
      ['Cost ($ in thousands)', '1000', '$', 'Cost'],
      ['NAV in millions', '1000000', null, 'NAV'],
      ['NAV, \u20acm', '1000000', 'EUR', 'NAV'],
      ['NAV EURm', '1000000', 'EUR', 'NAV'],
      ['NAV (T\u20ac)', '1000', 'EUR', 'NAV'],
      ['EV ($bn)', '1000000000', '$', 'EV'],
      ['USD Commitment', null, 'USD', 'Commitment'],
      ['Commitment (000s)', '1000', null, 'Commitment'],
      ['Commitment (in whole dollars)', '1', '$', 'Commitment'],
      ['Commitment', null, null, 'Commitment'],
      ['Amount (USD)', null, 'USD', 'Amount'],
      ['Amount ($mm)', '1000000', '$', 'Amount'],
    ];
    for (const [text, unit, currency, core] of cases) {
      const heading = readHeading(text);
      expect([heading.unit, heading.currency, heading.core], text).toEqual([
        unit,
        currency,
        headingKey(core),
      ]);
    }
    // A class of shares is no unit, and "IRR" is no currency.
    expect(readHeading('Class B shares').unit).toBeNull();
    expect(readHeading('Net IRR').currency).toBeNull();
  });

  it('knows a percentage, a multiple, and a period named in the heading', () => {
    expect(readHeading('Ownership (%)')).toMatchObject({
      percent: true,
      core: headingKey('Ownership'),
    });
    expect(readHeading('TVPI (x)')).toMatchObject({ multiple: true, core: headingKey('TVPI') });
    expect(readHeading('Fair Value as of 9/30/2026')).toMatchObject({
      period: '2026-09-30',
      core: headingKey('Fair value'),
    });
    expect(readHeading('Q3 2026 Revenue')).toMatchObject({
      period: '2026-09-30',
      core: headingKey('Revenue'),
    });
    expect(readHeading('LTM Sep-26')).toMatchObject({
      period: '2026-09-30',
      core: headingKey('LTM'),
    });
    expect(readHeading('2026-06-30')).toMatchObject({ period: '2026-06-30', core: '' });
    expect(readHeading('2025A')).toMatchObject({ period: '2025-12-31', core: '' });
    expect(readHeading('Vintage 2021').period).toBeNull();
    expect(readHeading('2026E').flags.has('forecast')).toBe(true);
    expect(readHeading('Plan commitments').flags.has('forecast')).toBe(true);
    // The plan of a pension scheme is who it is, and no forecast.
    expect([...readHeading('Sample Teachers Pension Plan').flags]).toEqual([]);
    expect([...readHeading('Trial County Retirement Plan commitment').flags]).toEqual([]);
    expect(readHeading('Prior quarter NAV').flags.has('earlier')).toBe(true);
    expect(readHeading('NAV (local)').flags.has('local')).toBe(true);
  });
});

describe('fieldOfHeading', () => {
  it('knows the words teams use', () => {
    const cases: [BookKind, string, string | null | undefined][] = [
      ['holding', 'Investment #', 'investmentNumber'],
      ['holding', 'Investment ID', 'investmentNumber'],
      ['holding', 'Portfolio Company', 'company'],
      ['holding', 'Portfolio Company Name', 'company'],
      ['holding', 'Investment', 'company'],
      ['holding', 'Issuer', 'company'],
      ['holding', 'Fair Value ($)', 'value'],
      ['holding', 'FMV (USD mm)', 'value'],
      ['holding', 'Unrealized Value', 'value'],
      ['holding', 'Current Market Value', 'value'],
      ['holding', 'Realized Proceeds', 'distributions'],
      ['holding', 'Invested Capital', 'paidIn'],
      ['holding', 'Amount Invested', 'paidIn'],
      ['holding', 'Cost Basis', 'cost'],
      ['holding', 'Remaining Cost', 'cost'],
      ['holding', 'Unfunded Commitment', 'unfunded'],
      ['holding', 'Net MOIC', 'statedMultiple'],
      ['holding', 'Gross IRR (%)', 'statedIrr'],
      ['holding', 'GP', 'sponsor'],
      ['holding', 'General Partner', 'sponsor'],
      ['holding', 'Industry', 'sector'],
      ['holding', '% Ownership', 'ownership'],
      ['holding', 'Date of Investment', 'entryDate'],
      ['holding', 'Valuation Date', 'asOf'],
      ['holding', 'CCY', 'currency'],
      ['holding', 'DPI', null],
      ['holding', '% of NAV', null],
      ['holding', 'Total Value', null],
      ['holding', 'Prior Quarter Fair Value', null],
      ['holding', 'Change in FV', null],
      ['holding', 'Astrology', undefined],
      ['quarter', 'GP Commentary', 'commentary'],
      ['quarter', 'Sponsor comments', 'commentary'],
      ['deal', 'Rec\u2019d', 'receivedDate'],
      ['deal', "Date rec'd", 'receivedDate'],
      ['deal', 'Exp. close', 'expectedClose'],
      ['deal', 'Status / next step', 'nextStep'],
      ['contact', 'Tel.', null],
      ['contact', 'Mobile no.', null],
      ['commitment', 'Partnership', 'fund'],
      ['commitment', 'Vintage Year', 'vintage'],
      ['commitment', 'Capital Called', 'paidIn'],
      ['commitment', 'Remaining Commitment', 'unfunded'],
      ['commitment', 'Comittment', 'committed'],
      ['commitment', 'Paid-In Capital', 'paidIn'],
      ['cash_flow', 'Transaction Date', 'date'],
      ['cash_flow', 'Transaction Type', 'flowType'],
      ['cash_flow', 'Capital Calls', 'contribution'],
      ['cash_flow', 'Distributions', 'distribution'],
      ['cash_flow', 'Net Cash Flow', 'amount'],
      ['quarter', 'LTM Revenue', 'revenueLtm'],
      ['quarter', 'Adj. EBITDA (LTM)', 'ebitdaLtm'],
      ['quarter', 'Quarter end', 'periodEnd'],
      ['quarter', 'Net debt', 'netDebt'],
      ['quarter', 'EV / EBITDA', null],
      ['quarter', 'EBITDA margin', null],
      ['quarter', 'YTD Revenue', null],
      ['quarter', 'Entry EV', null],
      ['quarter', 'EBITDA at entry', null],
      ['quarter', 'At entry', 'atEntry'],
      ['quarter', 'Entry flag', 'atEntry'],
      ['statement', 'Beginning Balance', 'opening'],
      ['statement', 'Contributions', 'contributionsInPeriod'],
      ['statement', 'Contributions since inception', 'paidIn'],
      ['statement', 'Ending NAV', 'value'],
      ['statement', 'Net Income / (Loss)', 'gainInPeriod'],
      ['notice', 'Payment Due Date', 'dueDate'],
      ['notice', 'Notice Date', 'issueDate'],
      ['contact', 'E-mail', 'email'],
      ['contact', 'Firm', 'sponsor'],
      ['contact', 'Phone', null],
      ['deal', 'Project Name', 'name'],
      ['deal', 'Equity Check', 'targetCommitment'],
      ['deal', 'Stage', 'stage'],
      ['deal', 'Pipeline status', 'stage'],
      ['deal', 'Reason passed', 'note'],
      ['deal', 'Our Target ($mm)', 'targetCommitment'],
      ['deal', 'Our share', 'targetCommitment'],
      ['sponsor', 'HQ', 'geography'],
      ['notice', 'Purpose', 'note'],
      ['cash_flow', 'Purpose', 'note'],
      // German and French headings.
      ['holding', 'Fonds', 'vehicle'],
      ['holding', 'Datum', 'entryDate'],
      ['commitment', 'Fonds', 'fund'],
      ['fund', 'Fund Size ($bn)', 'sizeFinal'],
      ['fund', 'Hard Cap', 'sizeHardCap'],
      ['fund', 'Mgmt Fee (%)', 'managementFee'],
      ['fund', 'Annual management fee', 'managementFee'],
      ['fund', 'Carry', 'carriedInterest'],
      ['fund', 'Performance fee', 'carriedInterest'],
      ['fund', 'Hurdle rate', 'preferredReturn'],
      ['fund', 'Pref', 'preferredReturn'],
      ['fund', 'End of investment period', 'investmentPeriodEnd'],
      ['fund', 'Fund maturity', 'termEnd'],
      ['vehicle', 'Investment period ends', 'investmentPeriodEnd'],
      ['vehicle', 'Commitment period end date', 'investmentPeriodEnd'],
      ['vehicle', 'End of term', 'termEnd'],
      ['vehicle', 'Term expiry', 'termEnd'],
      ['client_commitment', 'Limited Partner', 'client'],
      ['client_commitment', 'Close #', 'closingNumber'],
      ['company', 'AKA', 'alsoKnownAs'],
      ['company', 'HQ City', 'headOfficeCity'],
      ['company', 'City', 'headOfficeCity'],
      ['company', 'Headquarters country', 'headOfficeCountry'],
      ['company', 'Country', 'headOfficeCountry'],
      ['company', 'Region', 'geography'],
      ['holding', 'HQ Country', 'geography'],
    ];
    for (const [kind, text, expected] of cases)
      expect(field(kind, text), `${kind}: ${text}`).toBe(expected);
  });

  it('tells the sponsor of a fund from the fund of a sponsor by the last word', () => {
    const said = (text: string): (string | null | undefined)[] =>
      fieldsOfHeading('holding', readHeading(text)).map(({ field }) => field);
    expect(said('Fund Sponsor')).toEqual(['sponsor']);
    expect(said('Fund Manager Name')).toEqual(['sponsor']);
    expect(said('Sponsor Fund')).toEqual(['fund']);
    expect(said('GP Fund Name')).toEqual(['fund']);
  });

  it('says how it matched: a word of the list, a loose one, or a near spelling', () => {
    const strength = (kind: BookKind, text: string): string | undefined =>
      fieldOfHeading(kind, readHeading(text))?.strength;
    expect(strength('holding', 'Fair value')).toBe('strong');
    expect(strength('holding', 'Fund')).toBe('weak');
    expect(strength('holding', 'Our fund')).toBe('strong');
    expect(strength('commitment', 'Comittment')).toBe('near');
    // One letter apart is not enough to turn a word into its opposite.
    expect(fieldOfHeading('holding', readHeading('Unfunnded'))?.field).toBe('unfunded');
    expect(fieldOfHeading('commitment', readHeading('Recalled'))).toBeNull();
  });

  it('reads back every label the forms and the blank workbook use, as strong words', () => {
    for (const kind of READ_KINDS)
      for (const { label, key } of readFieldsOf(kind))
        expect(fieldOfHeading(kind, readHeading(label)), `${kind}: ${label}`).toMatchObject({
          field: key,
          strength: 'strong',
        });
  });

  it('gives a reason with every column it knows and leaves out', () => {
    expect(fieldOfHeading('holding', readHeading('DPI'))?.reason).toBe(
      'it is worked out from other figures',
    );
    expect(fieldOfHeading('holding', readHeading('Prior quarter NAV'))?.reason).toBe(
      'it is of an earlier date',
    );
    expect(fieldOfHeading('deal', readHeading('Probability'))?.reason).toBe(
      'the pipeline keeps the stage a deal is at, not how likely it is',
    );
    // A heading that says nothing but that is told by it.
    for (const text of ['Change', 'Variance', 'QoQ', 'Change vs. prior quarter', '\u0394 QoQ'])
      expect(fieldOfHeading('mark', readHeading(text))?.reason, text).toBe(
        'it is a change, worked out from other figures',
      );
    for (const text of ['Prior', 'Prior quarter', 'Last quarter', 'Previous'])
      expect(fieldOfHeading('mark', readHeading(text))?.reason, text).toBe(
        'it is of an earlier date',
      );
    expect(fieldOfHeading('mark', readHeading('Change of control'))).toBeNull();
  });
});

describe('knownHeading', () => {
  const known = (words: string): (string | null)[] =>
    words.split('|').map((word) => knownHeading(readHeading(word)));

  it('leaves the words of a pipeline that stand in its cells too to the list they head', () => {
    const inCells = 'Lead|Follow up|To do|DO|Revisit|Term sheet|LOI|Approved|Deadline|Passed';
    expect(known(inCells)).toEqual(inCells.split('|').map(() => null));
    // Over the cells of a deal some of them are its columns all the same.
    expect(field('deal', 'Lead')).toBe('owner');
    expect(field('deal', 'Allocated')).toBe('receivedAmount');
    expect(field('deal', 'Follow up')).toBe('nextStep');
  });

  it('knows for certain those that no cell of a list says', () => {
    const headings = 'Next step|Round|Raise|Offered|Offer|On offer|Size of the round';
    expect(known(headings)).toEqual(headings.split('|').map(() => 'certain'));
  });
});

describe('a remark over a table', () => {
  // Each time in it was taken off in turn and each rest looked up twice: twelve took six seconds.
  it('is not taken apart time by time', () => {
    const remark = 'Values are given as of the quarter end in the currency of the fund. '.repeat(
      40,
    );
    expect(fieldOfHeading('quarter', readHeading(remark))).toBeNull();
  });
});

describe('kindOfSheetName', () => {
  it('knows what a sheet is called when it is called something', () => {
    const cases: [string, BookKind | null][] = [
      ['Holdings', 'holding'],
      ['Schedule of Investments', 'holding'],
      ['SOI 9.30.26', 'holding'],
      ['Fund Commitments', 'commitment'],
      ['Cash Flows', 'cash_flow'],
      ['Quarterly financials', 'quarter'],
      ['Financials', 'quarter'],
      ['Pipeline', 'deal'],
      ['Deal Pipeline Q3', 'deal'],
      ['GP Contacts', 'contact'],
      ['LP Commitments', 'client_commitment'],
      ['PCAPs', 'statement'],
      ['Capital calls', 'notice'],
      ['Managers', 'sponsor'],
      ['Beteiligungen', 'holding'],
      ['Sheet1', null],
      ['Data', null],
    ];
    for (const [name, kind] of cases) expect(kindOfSheetName(name), name).toBe(kind);
    for (const kind of READ_KINDS)
      expect(kindOfSheetName(BOOK_KIND_SPECS[kind].plural), kind).toBe(kind);
    // What investor relations keeps is known by the whole sheet of its own workbook alone.
    for (const name of ['Requests', 'Interest', 'Key dates', 'Special terms'])
      expect(kindOfSheetName(name), name).toBeNull();
  });
});
