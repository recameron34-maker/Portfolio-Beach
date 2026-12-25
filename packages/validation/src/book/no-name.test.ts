import { describe, expect, it } from 'vitest';
import { areNoNames, isNoName, whyNoName } from './no-name.js';

/*
 * What stands where a name is looked for and is the name of nobody (decision 0041, D51), and the
 * names that have one of those words in them and stay names.
 */

describe('texts that name nobody', () => {
  it.each([
    ['0.7', 'a number'],
    ['0', 'a number'],
    ['25,000,000', 'a number'],
    ['70.0%', 'a number'],
    ['1.5x', 'a number'],
    ['$25m', 'a number'],
    ['2026', 'a number'],
    ['2026-06-30', 'a day or a period'],
    ['30-Sep-26', 'a day or a period'],
    ['Q3 2026', 'a day or a period'],
    ['June 30', 'a day or a period'],
    ['FY25', 'a day or a period'],
    ['LTM', 'a day or a period'],
    ['YTD 2026', 'a day or a period'],
    ['USD', 'a currency or a unit'],
    ['EUR/USD', 'a currency or a unit'],
    ['in $m', 'a currency or a unit'],
    ['Total', 'a total'],
    ['Portfolio total', 'a total'],
    ['Grand total incl. approved', 'a total'],
    ['Total incl. approved, not funded', 'a total'],
    ['Total (incl. SRCI II)', 'a total'],
    ['Totals incl. Granite', 'a total'],
    ['TOTAL INCL. CASH', 'a total'],
    ['All investments', 'a total'],
    ['All portfolio companies taken together', 'a total'],
    ['Average', 'worked out from the lines beside it'],
    ['Other', 'a word for several together'],
    ['Other (4)', 'a word for several together'],
    ['Others', 'a word for several together'],
    ['Other investors', 'a word for several together'],
    ['All other clients', 'a word for several together'],
    ['Unallocated', 'a figure'],
    ['Not yet allocated', 'a figure'],
    ['Remaining capacity', 'a figure'],
    ['To be allocated', 'a figure'],
    ['Syndicated', 'a status'],
    ['Reserve', 'a figure'],
    ['Third parties', 'a word for several together'],
    ['Cash', 'money in hand'],
    ['Opening cash', 'money in hand'],
    ['Closing cash', 'money in hand'],
    ['Cash at bank', 'money in hand'],
    ['Net cash', 'money in hand'],
    ['Opening balance', 'money in hand'],
    ['Operating', 'a bank account'],
    ['Operating account', 'a bank account'],
    ['Operating a/c', 'a bank account'],
    ['USD main', 'a bank account'],
    ['Main account', 'a bank account'],
    ['Escrow', 'a bank account'],
    ['Capital call account', 'a bank account'],
    ['EUR account', 'a bank account'],
    ['Calls expected', 'a figure'],
    ['Draw from clients', 'a figure'],
    ['Est. Q4 calls', 'a figure'],
    ['Expected distributions', 'a figure'],
    ['Distributions from funds', 'a figure'],
    ['New investments', 'a figure'],
    ['NAV', 'a figure'],
    ['Fair value', 'a figure'],
    ['Fair value 30-Sep-26', 'a figure'],
    ['NAV 30-Jun-26 ($m)', 'a figure'],
    ['Cost ($m)', 'a figure'],
    ['Commitment', 'a figure'],
    ['Paid in', 'a figure'],
    ['Dry powder', 'a figure'],
    ['% of deal', 'a figure'],
    ['In % of the vehicle', 'a currency or a unit'],
    ['Share of each vehicle', 'a figure'],
    ['Number of deals', 'a figure'],
    ['Requested', 'a status'],
    ['Approved', 'a status'],
    ['Approved, not funded', 'a status'],
    ['Signed but not funded', 'a status'],
    ['Client', 'the heading of a column'],
    ['Clients', 'the heading of a column'],
    ['Sponsor', 'the heading of a column'],
    ['VEHICLE', 'the heading of a column'],
    ['Company', 'the heading of a column'],
    ['Our vehicles', 'the heading of a column'],
    ['Sector', 'the heading of a column'],
    ['Status', 'the heading of a column'],
    ['First close', 'the heading of a column'],
    ['Q4 mark', 'a figure'],
    ['tbd', 'no name yet'],
    ['TBC (specialty chemicals)', 'no name yet'],
    ['confidential (chemicals)', 'no name yet'],
    ['n/a', 'no name yet'],
    ['Various', 'no name yet'],
  ])('"%s" is %s', (text, why) => {
    expect(whyNoName(text)).toBe(why);
  });
});

describe('names that stay names', () => {
  it.each([
    'Trial Cash Logistics Group',
    'Whole Trial Foods',
    'Target Example Holdings',
    'Total Cedar Systems',
    'Total Example Energies',
    'Sample Harbor Co-Invest 2021',
    'Trial 2020 Health Holdings',
    'Sample Open Systems',
    'Other Example Worlds',
    'Reserve Trial Capital',
    'Available Light Example',
    'Opening Day Example Sports',
    'Main Street Example Foods',
    'Example Bank',
    'Demo Operating Company LLC',
    'Sample Account Software',
    'Demo First Close Software',
    'Trial Dividend Capital',
    'Fund II',
    'Fund 1',
    'Fund A',
    'Company A',
    'Client B',
    'Sponsor X',
    'Vehicle 1',
    'Deal 3',
    'Project Crane',
    'Heron',
    'Delta',
    'Summit',
    'Vertical',
    'Target',
    'Anchor',
    'Mark',
    'Horizon',
    'Active',
    'Current',
    'CI-003',
    'SRCI II',
    'SBCI I',
    'SB FoF III',
    '3M',
    '7 Oaks Example',
    'A',
    'Demo Teachers Mandate',
    'Placeholder Teachers Pension',
    'Sample Audit LLP',
    'Trial Total Return Fund',
    'Allocated Example Partners',
    'Ledger Asset Management',
    'Delta Bank',
    'Transfer Capital',
    'Reserve Capital',
  ])('"%s" can be a name', (text) => {
    expect(whyNoName(text)).toBeNull();
    expect(isNoName(text)).toBe(false);
  });
});

describe('names that are none for a good part', () => {
  it('takes three of four for proof, and never one alone', () => {
    expect(areNoNames(['Opening cash', 'Calls expected', 'Trial Cedar', 'Closing cash'])).toBe(
      true,
    );
    expect(areNoNames(['Opening cash', 'Trial Cedar', 'Closing cash'])).toBe(false);
    expect(areNoNames(['Opening cash'])).toBe(false);
    expect(areNoNames(['Trial Cedar', 'Demo Quartz', 'Cash', 'Sample Elm'])).toBe(false);
    const many = Array.from({ length: 9 }, (_, i) => `Trial Cedar ${String(i)} Holdings`);
    expect(areNoNames([...many, 'Cash', 'Other'])).toBe(false);
  });

  it('takes the labels of a page for that, from the first of them', () => {
    expect(areNoNames(['Vehicle', 'Sponsor', 'Sector', 'Trial Cedar', 'Demo Quartz'])).toBe(true);
    expect(areNoNames(['Trial Cedar', 'Vehicle', 'Sponsor', 'Demo Quartz'])).toBe(false);
  });

  it('leaves a company its parts, and a list what closes it', () => {
    expect(
      areNoNames(['Trial Cedar Holdings', 'Initial investment', 'Follow-on', 'Demo Oak Foods']),
    ).toBe(false);
    expect(areNoNames(['Trial Cedar', 'Total', 'Average', 'Other investors'])).toBe(false);
  });

  it('counts a word that heads columns too, where it does not stand alone', () => {
    expect(areNoNames(['Vertical', 'Stage'])).toBe(true);
    expect(areNoNames(['Vertical', 'Heron', 'Lark'])).toBe(false);
  });

  it('keeps companies without a name for what they are', () => {
    expect(areNoNames(['Company A', 'Company B', 'Company C'])).toBe(false);
    expect(areNoNames(['Fund I', 'Fund II'])).toBe(false);
  });
});
