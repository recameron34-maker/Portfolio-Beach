import { describe, expect, it } from 'vitest';
import type { BookKind } from '@pb/contracts';
import type { BookGrid } from './reading.js';
import { LISTS, gridOf, readSheets } from './fixtures.js';
import { recognize } from './recognize.js';
import type { Recognition } from './recognize.js';
import { tablesOf } from './table.js';

/*
 * What a sheet is, from its headings first and its name second (decision 0041, D7). Every name
 * and figure is invented.
 */

const seen = (grid: BookGrid, titles: string[] = [], file = 'Book.xlsx'): Recognition => {
  const [table] = tablesOf(grid);
  if (table === undefined) throw new Error('no table');
  return recognize(table, {
    titles,
    fileName: file,
    only: false,
    lists: LISTS,
    bookCurrency: 'USD',
    terms: new Map(),
  });
};
const table = (name: string, headings: string, ...rows: string[]): BookGrid =>
  gridOf(
    name,
    [headings, ...rows].map((line) => line.split('|').map((cell) => cell.trim())),
  );
const reading = (found: Recognition): Record<string, string | null> =>
  Object.fromEntries(found.columns.map(({ column, field }) => [column.heading.text, field]));

type Case = [
  kind: BookKind | null,
  confidence: 'sure' | 'likely' | 'unsure',
  sheet: string,
  headings: string,
  ...rows: string[],
];

const CASES: Case[] = [
  // Holdings, as eight teams would keep them.
  [
    'holding',
    'sure',
    'Sheet1',
    'Investment ID|Investment name|Vehicle|Cost|Fair value|Currency|Reporting date',
    'T1|Trial Cedar|Sample Beach I|3250000|4700000|USD|2026-09-30',
  ],
  [
    'holding',
    'sure',
    'SOI',
    'Portfolio Company|Investing Entity|Sector|Invested Capital|Realized Proceeds|Unrealized Value|Total Value|MOIC|IRR|Valuation Date',
    'Trial Cedar|Sample Beach I|Software|1000000|0|1500000|1500000|1.5x|12%|9/30/2026',
  ],
  [
    'holding',
    'likely',
    'Portfolio',
    'Company|Fund|Sector|Investment Date|Cost|FMV|MOIC',
    'Trial Cedar|Sample Beach I|Tech|2021-06-30|1000000|1500000|1.5',
  ],
  [
    'holding',
    'likely',
    'Data',
    'Company|Sponsor|Geography|Date|Remaining cost|Total cost|Distributions|NAV',
    'Trial Cedar|Example Partners|US|2021-06-30|900000|1000000|100000|1500000',
    'Trial Birch|Example Partners|US|2022-03-31|500000|500000|0|600000',
  ],
  [
    'holding',
    'likely',
    'Sample Beach I',
    'Issuer|Security type|Currency|Cost basis|Market value|% of NAV',
    'Trial Cedar|Common|USD|1000000|1500000|12%',
  ],
  // Fund commitments.
  [
    'commitment',
    'sure',
    'Primaries',
    'Vehicle|Fund|Manager|Vintage|Strategy|Commitment|Paid-in|Distributions|NAV|TVPI|DPI|Net IRR|As of',
    'Sample Beach I|Example Growth III|Example Partners|2021|Growth|10000000|4000000|0|4500000|1.1x|0.0x|8%|2026-09-30',
  ],
  [
    'commitment',
    'likely',
    'Fund tracker',
    'Fund Name|GP|Vintage Year|Commitment ($)|Contributed|Distributed|Remaining Commitment|NAV',
    'Example Growth III|Example Partners|2021|10000000|4000000|0|6000000|4500000',
  ],
  [
    'commitment',
    'likely',
    'Sheet2',
    'Investment|Commitment|Called|Distributed|NAV|Unfunded',
    'Example Growth Fund III, L.P.|10000000|4000000|0|4500000|6000000',
    'Sample Buyout Fund VI|5000000|1000000|0|900000|4000000',
  ],
  // Cash flows.
  [
    'cash_flow',
    'sure',
    'Cash flows',
    'Investment|Date|Type|Amount|Currency',
    'Trial Cedar|2021-06-30|Capital call|-3250000|USD',
  ],
  [
    'cash_flow',
    'sure',
    'Ledger',
    'Date|Fund|Vehicle|Contributions|Distributions|Comment',
    '2021-06-30|Example Growth III|Sample Beach I|1000000||First call',
  ],
  [
    'cash_flow',
    'likely',
    'Example Growth III',
    'Transaction Date|Transaction Type|Net Amount',
    '2021-06-30|Capital call|1000000',
    '2022-06-30|Distribution|200000',
  ],
  // Company figures.
  [
    'quarter',
    'sure',
    'Quarterly financials',
    'Company|Quarter end|LTM Revenue|LTM EBITDA|Net debt',
    'Trial Cedar|2026-09-30|120|24|60',
  ],
  [
    'quarter',
    'likely',
    'Financials',
    'Company|Quarter|Revenue|EBITDA|EV|Net Debt|EV / EBITDA',
    'Trial Cedar|Q3 2026|120|24|240|60|10.0x',
  ],
  [
    'quarter',
    'likely',
    'KPIs',
    'Portfolio Company|LTM Revenue ($mm)|LTM Adj. EBITDA ($mm)|Total Enterprise Value|Net leverage',
    'Trial Cedar|120|24|240|2.5x',
  ],
  // Values over time.
  [
    'mark',
    'sure',
    'NAV history',
    'Investment|Vehicle|Valuation Date|Fair Value|Method',
    'Trial Cedar|Sample Beach I|2026-06-30|4500000|Sponsor mark',
    'Trial Cedar|Sample Beach I|2026-09-30|4700000|Sponsor mark',
  ],
  [
    'mark',
    'sure',
    'Sheet1',
    'Investment|As of|NAV',
    'Trial Cedar|2026-06-30|4500000',
    'Trial Cedar|2026-09-30|4700000',
    'Trial Birch|2026-06-30|900000',
  ],
  // Capital accounts.
  [
    'statement',
    'sure',
    'PCAPs',
    'Fund|Vehicle|Period end|Beginning balance|Contributions|Distributions|Management fees|Net gain/(loss)|Ending balance',
    'Example Growth III|Sample Beach I|2026-09-30|4000000|500000|0|-20000|120000|4600000',
  ],
  [
    'statement',
    'likely',
    'Capital accounts',
    'Fund|Quarter end|Commitment|Paid in|Distributed|NAV|Unfunded',
    'Example Growth III|2026-06-30|10000000|3500000|0|4000000|6500000',
    'Example Growth III|2026-09-30|10000000|4000000|0|4500000|6000000',
  ],
  // Notices.
  [
    'notice',
    'likely',
    'Capital calls',
    'Fund|Vehicle|Notice date|Due date|Amount called',
    'Example Growth III|Sample Beach I|2026-10-01|2026-10-15|500000',
  ],
  [
    'notice',
    'sure',
    'Notices',
    'Type|Fund|Vehicle|Date of notice|Payment date|Amount',
    'Capital call|Example Growth III|Sample Beach I|2026-10-01|2026-10-15|500000',
  ],
  // Lists.
  [
    'vehicle',
    'sure',
    'Vehicles',
    'Name|Type|Vintage|Currency',
    'Sample Beach I|Co-invest|2021|USD',
  ],
  [
    'sponsor',
    'sure',
    'Managers',
    'Manager|Tier|HQ Region|Description',
    'Example Partners|Core|North America|Mid market',
  ],
  ['sponsor', 'sure', 'GPs', 'Name|HQ|Tier|Notes', 'Example Partners|US|Core|Met in May'],
  [
    'fund',
    'sure',
    'Sponsor funds',
    'Fund|Sponsor|Vintage|Strategy|Fund size ($mm)|Hard cap',
    'Example Growth III|Example Partners|2021|Growth|2500|3000',
  ],
  [
    'company',
    'sure',
    'Companies',
    'Company|Industry|Country|Description',
    'Trial Cedar|Software|US|Makes software',
  ],
  [
    'company',
    'sure',
    'Portfolio companies',
    'Name|Sector|Region|Also known as',
    'Trial Cedar|Software|US|Project Oak',
  ],
  [
    'client',
    'sure',
    'Clients',
    'Client name|Type|Contact',
    'Trial Endowment|Endowment|Probe Person',
  ],
  [
    'client_commitment',
    'sure',
    'LP commitments',
    'Investor|Vehicle|Commitment|Closing date|% of fund',
    'Trial Endowment|Sample Beach I|25000000|2021-03-31|25%',
  ],
  [
    'client_commitment',
    'likely',
    'Sample Beach I',
    'Limited Partner|Commitment|Closing|Pro rata share',
    'Trial Endowment|25000000|1|25%',
  ],
  [
    'contact',
    'sure',
    'Contacts',
    'Name|Title|Firm|Email|Phone',
    'Probe Person|Partner|Example Partners|probe@example.com|n/a',
  ],
  [
    'contact',
    'sure',
    'Sheet1',
    'First name|Last name|Company|Job title|E-mail',
    'Probe|Person|Example Partners|Partner|probe@example.com',
  ],
  [
    'deal',
    'sure',
    'Pipeline',
    'Deal|Company|GP|Sector|Stage|Date received|Equity check ($mm)|Source',
    'Project Oak|Trial Oak|Example Partners|Software|Screening|2026-10-01|15|Inbound',
  ],
  [
    'deal',
    'likely',
    'Deal flow',
    'Company|Sponsor|Sector|Deal size|Stage|Date',
    'Trial Oak|Example Partners|Software|400|Screening|2026-10-01',
  ],
  [
    'fund_holding',
    'sure',
    'Fund holdings',
    'Fund|Company|Sector|Country',
    'Example Growth III|Trial Oak|Software|US',
  ],
  // Near relations: what would be taken for something else by a hasty reader.
  [
    'holding',
    'likely',
    'Co-investments',
    'Company|GP|Vintage|Commitment|Funded|Unfunded|Realized|NAV|Gross MOIC|Net MOIC|Status',
    'Trial Cedar|Example Partners|2021|10000000|8000000|2000000|0|12000000|1.5|1.4|Active',
  ],
  [
    'mark',
    'unsure',
    'Loans',
    'Borrower|Facility|Principal|Fair value|Spread|Maturity',
    'Trial Cedar|TL B|1000000|980000|5.5%|2030-01-01',
  ],
  [
    'holding',
    'likely',
    'Loans',
    'Borrower|Facility|Vehicle|Fair value',
    'Trial Cedar|TL B|Sample Beach Credit I|980000',
  ],
  [
    'commitment',
    'likely',
    'Sheet1',
    'Name|Commitment|Contributions|Distributions|Balance',
    'Example Growth III|10000000|2000000|300000|4000000',
  ],
  [
    'commitment',
    'likely',
    'Performance',
    'Investment|Vintage|Commitment|Paid-In Capital|Distributions|NAV|Total Value|DPI|RVPI|TVPI|Net IRR',
    'Example Growth III|2021|1|2|3|4|7|1x|1x|2x|10%',
  ],
  [
    'cash_flow',
    'sure',
    'Transactions',
    'Trade date|Settlement date|Security|Transaction|Amount (USD)|Comment',
    '2026-01-02|2026-01-05|Trial Cedar|Buy|100000|x',
  ],
  [
    'cash_flow',
    'sure',
    'Cash flow',
    'Fund|Date|Called|Distributed|Fees|Net cash flow',
    'Example Growth III|2026-01-02|100000||5000|-105000',
  ],
  // Nothing falls from one date to the next, but a row of totals would have them all.
  [
    'cash_flow',
    'sure',
    'Sheet1',
    'Fund|Date|Contributions|Distributions',
    'Example Growth III|2020-01-15|191000|',
    'Example Growth III|2021-02-15||209200',
    'Example Growth III|2022-03-15|197400|-',
    'Example Growth III|2023-04-15||209200',
  ],
  [
    'cash_flow',
    'likely',
    'Capital activity',
    'Date|Investment|Return of capital|Realized gain|Dividend|Contribution',
    '2026-01-02|Trial Cedar|100000|20000|5000|',
  ],
  [
    'notice',
    'likely',
    'Upcoming calls',
    'Fund|Due date|Amount',
    'Example Growth III|2026-10-15|500000',
  ],
  [
    'notice',
    'likely',
    'Notices',
    'Received|Due|GP|Fund|Call / Distribution|Amount|Wire sent',
    '2026-10-01|2026-10-15|Example Partners|Example Growth III|Call|500000|Yes',
  ],
  [
    'quarter',
    'likely',
    'Sheet9',
    'Company|Revenue|EBITDA|Margin|Net debt|Leverage|Fair value',
    'Trial Cedar|120|24|20%|60|2.5x|100',
  ],
  [
    'client',
    'sure',
    'Investors',
    'Name|Type|Country|Contact',
    'Trial Endowment|Endowment|US|Probe',
  ],
  [
    'client_commitment',
    'likely',
    'LPs',
    'Investor|Type|Country|Commitment',
    'Trial Endowment|Endowment|US|25000000',
  ],
  [
    'deal',
    'sure',
    'Tracker',
    'Project|Sponsor|Sector|EV|Equity check|Status|Next step|Lead',
    'Oak|Example Partners|Software|400|25|IC|Call|Me',
  ],
  [
    'fund_holding',
    'likely',
    'Look-through',
    'As of|Company name|Sector|Geography|Cost|Fair value',
    '2026-09-30|Trial Oak|Software|US|1000000|2000000',
  ],
  // What is left out, and what is asked.
  [
    null,
    'sure',
    'Lists',
    'Sector|Geography|Strategy',
    'Software|US|Buyout',
    'Healthcare|Europe|Growth',
  ],
];

describe('what a sheet is', () => {
  it.each(CASES)('%s, %s: %s', (kind, confidence, sheet, headings, ...rows) => {
    const found = seen(table(sheet, headings, ...rows));
    expect({ kind: found.kind, confidence: found.confidence }).toEqual({ kind, confidence });
  });

  it('is asked when two kinds fit as well, with the best one named and nothing read', () => {
    for (const sheet of ['Sheet1', 'Funds']) {
      const found = seen(table(sheet, 'Name|Vintage|Currency', 'Sample Beach I|2021|USD'));
      expect(found, sheet).toMatchObject({ confidence: 'unsure', use: false });
      expect(found.finding?.code).toBe('which_kind');
      expect(found.finding?.message).toMatch(/sponsor funds/);
      expect(found.finding?.message).toMatch(/vehicles/);
    }
  });

  it('is a list of vehicles when it calls them so, whatever their size', () => {
    const vehicles = [
      ['Vehicle', 'Type', 'Vintage', 'Size ($m)'],
      ['Sample Beach Co-Invest I, L.P.', 'Co-invest fund', '2020', '150'],
      ['Sample Beach Primary Program', 'Fund of funds', '2019', '400'],
    ];
    expect(seen(gridOf('Sheet1', vehicles)).kind).toBe('vehicle');
    const funds = vehicles.map(([, ...row], i) => [i === 0 ? 'Fund' : `Example Fund ${i}`, ...row]);
    expect(seen(gridOf('Vehicles', funds)).kind).toBe('vehicle');
    expect(seen(gridOf('Sheet1', funds)).kind).toBe('fund');
  });

  it('is settled by the values where the headings leave it open', () => {
    const kindOf = (type: string): BookKind | null =>
      seen(table('Funds', 'Name|Type|Vintage|Currency', `Sample Beach I|${type}|2021|USD`)).kind;
    expect(kindOf('Buyout')).toBe('fund');
    expect(kindOf('Co-invest')).toBe('vehicle');
  });
});

describe('a column that other lists have too', () => {
  // An owner, a next step, a day to answer by and an outcome say nothing of what the rows are.
  it('makes no list of deals of a call log or of the open points', () => {
    const calls = table(
      'Calls',
      'Date|Sponsor|Company|Spoke to|By|Notes|Next step',
      '2026-10-06|Example Partners|Trial Cedar|Sam Example|AB|Volumes are down|Ask for October',
      '2026-10-08|Sample Capital|Trial Birch|Alex Example|AB|Banks are chosen|Send our view',
    );
    const points = table(
      'Points',
      'No.|Company|Sponsor|Point|Raised|Due|Status|Owner',
      '1|Trial Cedar|Example Partners|Letter of the lenders|2026-09-02|2026-10-15|Open|AB',
      '2|Trial Birch|Sample Capital|Forecast for 2027|2026-09-14|2026-11-16|Closed|CD',
    );
    for (const sheet of [calls, points]) {
      const { kind, use } = seen(sheet);
      expect(use && kind === 'deal', sheet.name).toBe(false);
    }
  });

  it('settles nothing between two kinds, so a list of consents or of signatures is asked about', () => {
    const consents = table(
      'Consents',
      'Fund|Subject|Received|Reply by|Our answer|Decided by|Sent',
      'Example Growth III|Longer term|2026-08-03|2026-08-24|Agreed|Sam Example|2026-08-20',
      'Sample Buyout VI|New key person|2026-09-14|2026-10-05|Agreed|Alex Example|2026-10-01',
    );
    const signed = table(
      'Sign-off',
      'Company|Vehicle|Preparer|Reviewer|Draft|Committee|Outcome|Paper',
      'Trial Cedar|Sample Beach I|AB|CD|2026-10-12|2026-10-22|As proposed|VC-1',
      'Trial Birch|Sample Beach I|AB|CD|2026-10-14|2026-10-29|Deferred|VC-2',
    );
    for (const sheet of [consents, signed])
      expect(seen(sheet), sheet.name).toMatchObject({ confidence: 'unsure', use: false });
  });

  it('gives no weight to a figure of another sort: returns by deal type stay without a line each', () => {
    const found = seen(
      table(
        'By type',
        'Deal type|Deals|Invested|Distributed|NAV|MOIC|IRR',
        'Co-investment|9|162.9|15.7|214.6|1.41x|8.2%',
        'Continuation vehicle|2|45.8|9.5|97.0|2.33x|17.0%',
      ),
    );
    expect(found).toMatchObject({ kind: null, use: false });
    expect(found.finding?.code).toBe('added_up');
  });

  it('makes no vehicle of a line about the deals across the top of a grid of shares', () => {
    const reading = readSheets(
      table(
        'Grid',
        'Vehicle|Demo Quartz II|Sample Harbour|Trial Signal|Mock Cedar|Allocated|Dry powder',
        'Sponsor|Trial Partners|Sample Capital|Example Capital|Mock Partners||',
        'Status|Closed 14 Aug|Closed 30 Sep|IC approved|Passed||',
        'Trial Beach III|12.0|20.0|15.0|-|47.0|38.5',
        'Demo Mandate|8.0|-|10.0|-|18.0|22.0',
      ),
    );
    expect(reading.sheets.some(({ use }) => use)).toBe(false);
    expect(reading.rows).toEqual([]);
  });

  it('leaves a list of what was closed, with our vehicles and amounts, to the holdings', () => {
    const found = seen(
      table(
        'Closed',
        'Deal|Company|Sponsor|Type|Closed on|Vehicle|Amount ($m)',
        'Alder|Trial Alder|Example Partners|Co-invest|2026-12-04|Sample Beach I|17.5',
        'Birch|Trial Birch|Sample Capital|Co-invest|2026-06-30|Sample Beach I|15.0',
      ),
    );
    expect(found.kind).toBe('holding');
  });
});

describe('the register of restricted names', () => {
  const rows = [
    'Trial Cedar|We sit on its board|2026-01-05|',
    'Trial Birch|Our adviser|2025-06-01|',
  ];

  it('is a sheet that says so, in its name or over its columns', () => {
    const named = table('Restricted list', 'Name|Reason|From|To', ...rows);
    const headed = table(
      'Sheet1',
      'Restricted company|Reason for restriction|Restricted since|Restricted until',
      ...rows,
    );
    for (const sheet of [named, headed])
      expect(seen(sheet), sheet.name).toMatchObject({ kind: 'restricted_name', use: true });
  });

  it('is no list of who is away, and none of what was left out', () => {
    for (const name of ['Away', 'Sheet1']) {
      const away = table(
        name,
        'Name|Reason|From|To',
        'Sam Example|Holiday|2026-12-21|2027-01-04',
        'Alex Example|Training|2026-11-09|2026-11-13',
      );
      const { kind, use } = seen(away);
      expect(use && kind === 'restricted_name', name).toBe(false);
    }
  });
});

describe('sheets that hold no records of their own', () => {
  it('says what a sheet adds up by, when it has no line for an investment', () => {
    const found = seen(table('Summary', 'Vehicle|Cost|Fair value|MOIC', 'Sample Beach I|1|2|1.5'));
    expect(found).toMatchObject({ kind: null, confidence: 'sure', use: false });
    expect(found.finding).toMatchObject({ code: 'added_up' });
    expect(found.finding?.message).toMatch(/by vehicle/);
  });

  it('takes no table of dates, rates and remarks for figures of a company', () => {
    // One of exchange rates is what it is (exchange-rates.test.ts).
    const rates = table(
      'Sheet1',
      'As of|Currency|Rate to USD|Comment',
      '2026-09-30|EUR|1.17|',
      '2026-09-30|GBP|1.34|',
    );
    expect(seen(rates)).toMatchObject({ kind: 'exchange_rate', use: true });
    const tables = [
      table(
        'Sheet1',
        'Date|Comment',
        '2026-09-30|Sent the file',
        '2026-06-30|Asked for the report',
      ),
      table('Sheet1', 'Quarter|Currency|Management fee|Comment', 'Q3 2026|USD|125000|'),
    ];
    for (const one of tables)
      expect(seen(one)).toMatchObject({ kind: null, use: false, confidence: 'unsure' });
    const remarks = 'Company|Quarter end|Commentary';
    const row = 'Trial Cedar|2026-09-30|Revenue grew.';
    expect(seen(table('Sheet1', remarks, row))).toMatchObject({ kind: 'quarter', use: true });
    // The sheet's own name is enough to ask only which company they are of.
    const named = table('Company quarters', 'Quarter end|Commentary', '2026-09-30|Revenue grew.');
    expect(seen(named)).toMatchObject({ kind: 'quarter', use: true });
  });

  it('knows a list that says more of investments and gives no figure', () => {
    const found = seen(
      table(
        'Investments',
        'Investment|Vehicle|Sponsor|Deal type|Investment date|Sector',
        'Trial Cedar|Sample Beach I|Example Partners|Co-invest|2021-06-30|Software',
      ),
    );
    expect(found).toMatchObject({ kind: 'holding', details: true });
    const companies = seen(
      table(
        'Companies',
        'Company|Sector|Country|Sponsor',
        'Trial Cedar|Software|US|Example Partners',
      ),
    );
    expect(companies.kind).toBe('company');
    expect(companies.details).toBeUndefined();
  });
});

describe('which column is what', () => {
  it('reads two costs as what is left and what was paid, whichever comes first', () => {
    const columns = reading(
      seen(
        table(
          'Holdings',
          'Company|Vehicle|Total cost|Remaining cost|Fair value|As of',
          'Trial Cedar|Sample Beach I|1000000|900000|1500000|2026-09-30',
        ),
      ),
    );
    expect(columns).toMatchObject({ 'Total cost': 'paidIn', 'Remaining cost': 'cost' });
  });

  it('takes "Fund" for our vehicle, unless a vehicle column or the names say it is the sponsor\u2019s', () => {
    const row = 'Trial Cedar|Sample Beach I|1000000|1500000|2026-09-30';
    expect(reading(seen(table('Holdings', 'Company|Fund|Cost|Value|As of', row)))).toMatchObject({
      Fund: 'vehicle',
    });
    const both = 'Trial Cedar|Sample Beach I|Example Growth III|1000000|1500000|2026-09-30';
    expect(
      reading(seen(table('Holdings', 'Company|Vehicle|Fund|Cost|Value|As of', both))),
    ).toMatchObject({ Fund: 'fund' });
    const lead =
      'Trial Cedar|Example Growth Partners|Example Growth III|1000000|1500000|2026-09-30';
    expect(
      reading(seen(table('Holdings', 'Company|Sponsor|Fund|Cost|Value|As of', lead))),
    ).toMatchObject({ Fund: 'fund' });
  });

  it('takes the investor for our vehicle when it is named like one, and for a client otherwise', () => {
    const ledger = (investor: string): Recognition =>
      seen(
        table(
          'Commitments',
          'Fund|Investor|Commitment',
          `Example Growth III|${investor}|1000000`,
          `Example Buyout VII|${investor}|2000000`,
        ),
      );
    expect(ledger('Sample Beach Fund of Funds I').columns[1]).toMatchObject({
      field: 'vehicle',
      strength: 'strong',
    });
    expect(ledger('Trial Endowment').columns[1]).toMatchObject({ field: 'client' });
  });

  it('takes one date on every row for the day of the figures, and many for the days invested', () => {
    const same = seen(
      table(
        'Holdings',
        'Company|Vehicle|Cost|Value|Date',
        'Trial Cedar|V|1000000|2|2026-09-30',
        'Trial Birch|V|1000000|2|2026-09-30',
      ),
    );
    expect(reading(same)).toMatchObject({ Date: 'asOf' });
    const many = seen(
      table(
        'Holdings',
        'Company|Vehicle|Cost|Value|Date',
        'Trial Cedar|V|1000000|2|2021-06-30',
        'Trial Birch|V|1000000|2|2022-03-31',
      ),
    );
    expect(reading(many)).toMatchObject({ Date: 'entryDate' });
  });

  it('takes the days of a history for the days of its figures', () => {
    const dated = (name: string, headings: string, ...rows: string[]): Recognition =>
      seen(table(name, headings, ...rows));
    // The quarters come back for every company, and so do the last working days of them.
    for (const days of [
      ['2026-03-31', '2026-06-30'],
      ['2026-03-30', '2026-06-29'],
      ['3/31/2026', '6/30/2026'],
      ['2026-02-12', '2026-05-14'],
    ]) {
      const found = dated(
        'Holdings',
        'Company|Vehicle|Date|Cost|Value',
        ...days.flatMap((day) => [
          `Trial Cedar|Sample Beach I|${day}|1000000|2000000`,
          `Trial Birch|Sample Beach I|${day}|1000000|2000000`,
        ]),
      );
      expect(found.kind, days.join()).toBe('holding');
      expect(reading(found), days.join()).toMatchObject({ Date: 'asOf' });
    }
    // One company by quarter, its name written once.
    const alone = dated(
      'Holdings',
      'Company|Date|Cost|Value',
      'Trial Cedar|2026-03-31|1000000|2000000',
      '|2026-06-30|1000000|2100000',
      '|2026-09-30|1000000|2200000',
    );
    expect(reading(alone)).toMatchObject({ Date: 'asOf' });
    // Two reported for September and one is still at June.
    const late = dated(
      'Holdings',
      'Company|Vehicle|Date|Cost|Value',
      'Trial Cedar|V|2026-09-30|1000000|2000000',
      'Trial Birch|V|2026-06-30|1000000|2000000',
      'Trial Elm|V|2026-09-30|1000000|2000000',
    );
    expect(reading(late)).toMatchObject({ Date: 'asOf' });
  });

  it('takes days of their own for the days invested, whatever comes back', () => {
    for (const [why, ...rows] of [
      [
        'bought again',
        'Trial Cedar|Sample Beach I|2021-02-16|1000000|2000000',
        'Trial Cedar|Sample Beach I|2022-07-08|500000|600000',
        'Trial Birch|Sample Beach I|2020-11-03|1000000|2000000',
      ],
      [
        'bought twice by two vehicles on the same days',
        'Trial Cedar|Sample Beach I|2021-02-16|1000000|2000000',
        'Trial Cedar|Sample Beach II|2021-02-16|1000000|2000000',
        'Trial Cedar|Sample Beach I|2022-07-08|500000|600000',
        'Trial Cedar|Sample Beach II|2022-07-08|500000|600000',
      ],
      [
        'bought at ends of quarters over the years, two of them together',
        'Trial Cedar|Sample Beach I|2019-06-30|1000000|2000000',
        'Trial Birch|Sample Beach I|2019-06-30|1000000|2000000',
        'Trial Elm|Sample Beach I|2022-12-31|1000000|2000000',
        'Trial Oak|Sample Beach I|2024-03-31|1000000|2000000',
      ],
    ] as const) {
      const found = seen(table('Holdings', 'Company|Vehicle|Date|Cost|Value', ...rows));
      expect(reading(found), why).toMatchObject({ Date: 'entryDate' });
    }
  });

  it('tells the days of commitments from the quarters of an account the same way', () => {
    const headings = 'Fund|Vehicle|Date|Commitment|Paid in|NAV';
    const line = (fund: string, day: string): string =>
      `Example Growth ${fund}|Sample Beach Primary|${day}|25000000|20000000|30000000`;
    const signed = seen(
      table('Sheet1', headings, line('III', '2019-05-14'), line('IV', '2021-11-03')),
    );
    expect(signed.kind).toBe('commitment');
    expect(reading(signed)).toMatchObject({ Date: 'commitmentDate' });
    const listed = seen(
      table('Sheet1', headings, line('III', '2026-09-30'), line('IV', '2026-09-30')),
    );
    expect(listed.kind).toBe('commitment');
    expect(reading(listed)).toMatchObject({ Date: 'asOf' });
    const byQuarter = seen(
      table(
        'Sheet1',
        headings,
        ...['2026-03-31', '2026-06-30'].flatMap((day) => [line('III', day), line('IV', day)]),
      ),
    );
    expect(byQuarter.kind).toBe('statement');
    expect(reading(byQuarter)).toMatchObject({ Date: 'asOf' });
  });

  it('takes a value at several dates for a history of values, whatever the days', () => {
    for (const [first, second] of [
      ['2026-03-31', '2026-06-30'],
      ['2024-02-16', '2025-08-01'],
    ] as const) {
      const found = seen(
        table(
          'Sheet1',
          'Company|Date|Fair value',
          `Trial Cedar|${first}|4500000`,
          `Trial Cedar|${second}|4700000`,
          `Trial Birch|${first}|1000000`,
        ),
      );
      expect(found.kind, first).toBe('mark');
      expect(reading(found), first).toMatchObject({ Date: 'asOf', 'Fair value': 'value' });
    }
  });

  it('keeps one of two columns for a figure: net over gross, the book\u2019s currency over another', () => {
    const found = seen(
      table(
        'Holdings',
        'Company|Vehicle|Cost|NAV (EUR)|NAV (USD)|Gross IRR|Net IRR|As of',
        'Trial Cedar|V|1000000|900000|1000000|15%|12%|2026-09-30',
      ),
    );
    expect(reading(found)).toMatchObject({
      'NAV (EUR)': null,
      'NAV (USD)': 'value',
      'Gross IRR': null,
      'Net IRR': 'statedIrr',
    });
    expect(found.columns.find(({ column }) => column.letter === 'D')?.reason).toMatch(/column E/);
  });

  it('takes a loose word only when the cells bear it out', () => {
    const deal = reading(
      seen(
        table(
          'Holdings',
          'Company|Vehicle|Strategy|Cost|Value|As of',
          'Trial Cedar|V|Co-invest|1000000|2|2026-09-30',
        ),
      ),
    );
    expect(deal).toMatchObject({ Strategy: 'dealType' });
    const other = seen(
      table(
        'Holdings',
        'Company|Vehicle|Strategy|Cost|Value|As of',
        'Trial Cedar|V|Buyout|1000000|2|2026-09-30',
      ),
    );
    expect(reading(other)).toMatchObject({ Strategy: null });
  });

  it('leaves out what is worked out, what counts the rows and what is of another date, each with the reason', () => {
    const found = seen(
      table(
        'Holdings',
        '#|Company|Vehicle|Cost|Fair value|Prior quarter NAV|DPI|Board seat|As of',
        '1|Trial Cedar|V|1000000|2|1|0.0x|Yes|2026-09-30',
        '2|Trial Birch|V|1000000|2|1|0.0x|No|2026-09-30',
      ),
    );
    const why = Object.fromEntries(
      found.columns.map(({ column, reason }) => [column.letter, reason]),
    );
    expect(why).toMatchObject({
      A: 'it only counts the rows',
      B: null,
      F: 'it is of an earlier date',
      G: 'it is worked out from other figures',
      H: 'nothing this portal keeps of a holding goes by that name',
    });
  });

  it('leaves out the net of two columns, and what is part of another one', () => {
    const ledger = seen(
      table(
        'Ledger',
        'Date|Company|Contributions|Distributions|of which recallable|Net',
        '2026-01-15|Trial Cedar|100|0|0|-100',
      ),
    );
    expect(reading(ledger)).toEqual({
      Date: 'date',
      Company: 'company',
      Contributions: 'contribution',
      Distributions: 'distribution',
      'of which recallable': null,
      Net: null,
    });
    expect(ledger.columns.map(({ reason }) => reason).slice(-2)).toEqual([
      'it is the part of the amount that can be called again, and is read as that',
      'it is the net of the columns beside it',
    ]);
  });

  it('takes the first column for the names when it has no heading', () => {
    const found = seen(
      gridOf('Holdings', [
        ['', 'Vehicle', 'Cost', 'Fair value'],
        ['Trial Cedar', 'Sample Beach I', '100', '150'],
        ['Trial Oak', 'Sample Beach I', '200', '250'],
      ]),
    );
    expect(found).toMatchObject({ kind: 'holding', confidence: 'likely', loose: ['company'] });
    expect(found.columns[0]).toMatchObject({ field: 'company', strength: 'weak' });
    // A column of numbers without a heading names nothing.
    const counted = seen(
      gridOf('Holdings', [
        ['', 'Company', 'Vehicle', 'Cost', 'Fair value'],
        ['1', 'Trial Cedar', 'Sample Beach I', '100', '150'],
        ['2', 'Trial Oak', 'Sample Beach I', '200', '250'],
      ]),
    );
    expect(counted.columns[0]).toMatchObject({ field: null, reason: 'it only counts the rows' });
    expect(counted.columns[0]?.unknown).toBeUndefined();
  });

  it('takes what a person says of the kind and of a column before anything a heading says', () => {
    const grid = table(
      'Holdings',
      'Company|Vehicle|Cost|Fair value|Book value|As of',
      'Trial Cedar|Sample Beach I|1000000|1500000|1400000|2026-09-30',
    );
    const [found] = tablesOf(grid).map((one) =>
      recognize(one, {
        titles: [],
        fileName: 'Book.xlsx',
        only: false,
        lists: LISTS,
        bookCurrency: 'USD',
        terms: new Map(),
        kind: 'holding',
        given: { D: null, E: 'value', C: 'nothing like it' },
      }),
    );
    expect(found?.columns.map(({ field, reason }) => [field, reason])).toEqual([
      ['company', null],
      ['vehicle', null],
      [null, 'you left it out'],
      [null, 'you left it out'],
      ['value', null],
      ['asOf', null],
    ]);
  });

  it('reads the later of two dated columns of one figure', () => {
    const found = seen(
      table(
        'Holdings',
        'Company|Vehicle|Cost|FV 6/30/2026|FV 9/30/2026',
        'Trial Cedar|Sample Beach I|1000000|1400000|1500000',
      ),
    );
    expect(found.kind).toBe('holding');
    expect(reading(found)).toMatchObject({ 'FV 6/30/2026': null, 'FV 9/30/2026': 'value' });
    expect(found.dated).toEqual({ value: '2026-09-30', cell: 'E1' });
  });
});
