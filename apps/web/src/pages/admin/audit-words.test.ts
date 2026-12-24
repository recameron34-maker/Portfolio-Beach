import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { changeLines, recordAddress, whatWasDone } from './audit-words.js';

const API = join(import.meta.dirname, '../../../../api/src');
const sources = readdirSync(API, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.ts') && !file.startsWith('test'))
  .map((file) => readFileSync(join(API, file), 'utf8'));

/** Every action the API writes in full, `action: 'valuation.lock'`. */
const actions = [
  ...new Set(
    sources.flatMap((text) =>
      [...text.matchAll(/action: '([a-z_]+(?:\.[a-zA-Z_]+)+)'/g)].map((found) => found[1] ?? ''),
    ),
  ),
];

describe('what an audit event says was done', () => {
  it.each([
    ['cash_flow.create', 'Cash flow added'],
    ['cash_flow.update', 'Cash flow changed'],
    ['valuation.lock', 'Valuation locked'],
    ['valuation.dealTeamApprove', 'Valuation approved by the deal team'],
    ['intake.approve', 'File added to the book'],
    ['intake.import', 'File received'],
    ['intake.totals', 'Totals of a file given, to hold it against'],
    ['document.file.read', 'Document file opened'],
    ['analytics.value_creation.read', 'Value creation opened'],
    ['report_package.file_download', 'Client package downloaded'],
    ['position_statement.create', 'Statement added'],
    ['fund_holding_value.create', 'Figures of a fund holding added'],
    ['fund_holding_value.supersede', 'Figures of a fund holding taken out'],
    ['position_statement.supersede', 'Statement taken out'],
    ['quarterly_performance.promote', 'Company quarter added'],
    ['fund.create', 'Sponsor fund added'],
    ['company.keep_name', 'Company: another name for it kept'],
    ['task.done', 'Task done'],
    ['task.reopen', 'Task reopened'],
    ['comment.add', 'Comment added'],
    ['expected_documents.remind', 'Manager asked for documents that are late'],
    ['underwriting_case.edit', 'Base case changed'],
    ['pacing_plan.create', 'Commitment plan added'],
    ['vehicle_reserve.create', 'Reserve of a vehicle added'],
    ['vehicle_reserve.supersede', 'Reserve of a vehicle replaced by a newer one'],
    ['exposure_limit.create', 'Limit added'],
    ['exposure_limit.supersede', 'Limit replaced by a newer one'],
    ['investment.securities.read', 'Securities of an investment opened'],
    ['security_terms.update', 'Terms of a class changed'],
    ['holding_movement.withdraw', 'Shares held withdrawn'],
    ['capital_table.update', 'Shares outstanding changed'],
    ['security_class_list.record', 'Said whether all the classes of a company are on record'],
    // Written by the engine of the private portal (apps/engine/src/seats.ts), not by the API.
    ['app_user.create', 'Person on the team added'],
    ['app_user.rename', 'Person on the team given another name'],
    ['app_user.access_changed', 'Access of a person on the team changed'],
  ])('%s: %s', (action, words) => {
    expect(whatWasDone(action)).toBe(words);
  });

  it('has words for every action the API writes, with no code left in them', () => {
    expect(actions.length).toBeGreaterThan(80);
    for (const action of actions) {
      expect(whatWasDone(action), action).toMatch(/^[A-Z][A-Za-z ,-]+$/);
      expect(whatWasDone(action), action).not.toMatch(/[a-z][A-Z]/);
    }
  });

  it('spells out an action nobody has worded yet', () => {
    expect(whatWasDone('side_letter.setAside')).toBe('Side letter: set aside');
    expect(whatWasDone('seed')).toBe('Seed');
  });
});

describe('what an audit event says of a change', () => {
  const event = {
    entity: 'mon.cash_flow',
    changes: [
      { field: 'amount', before: '-10000000.00', after: '-12500000.00' },
      { field: 'date', before: '2024-03-15', after: '2024-03-18' },
      { field: 'note', before: null, after: 'Paid late' },
    ],
  };

  it('gives the old value and the new in the words of the form, without the sign of the ledger', () => {
    expect(changeLines(event)).toEqual([
      'Amount: $12,500,000, was $10,000,000',
      'Date: Mar 18, 2024, was Mar 15, 2024',
    ]);
  });

  it('says a value that was taken away, and spells out a fact no form has', () => {
    expect(
      changeLines({
        entity: 'mon.capital_notice',
        changes: [
          { field: 'dueDate', before: '2024-03-15', after: null },
          { field: 'appliedPeriod', before: '2024-Q1', after: '2024-Q2' },
        ],
      }),
    ).toEqual(['Due date: none, was Mar 15, 2024', 'Applied period: 2024-Q2, was 2024-Q1']);
  });

  it('says what changed in a base case by the names of its form, and in its plan on which date', () => {
    expect(
      changeLines({
        entity: 'mon.underwriting_case',
        changes: [
          { field: 'terms.plannedExitDate', before: '2027-05-31', after: '2028-05-31' },
          { field: 'terms.grossMoic', before: '2.200000', after: '2.400000' },
          { field: 'terms.grossIrr', before: '0.18000000', after: '0.16500000' },
          { field: 'terms.sourcePage', before: '12', after: '14' },
          { field: 'points', before: '2', after: '3' },
          {
            field: 'plan.revenueLtm',
            on: '2022-12-31',
            before: '150000000.00',
            after: '160000000.00',
          },
          { field: 'plan.netDebt', on: '2022-12-31', before: null, after: '90000000.00' },
        ],
      }),
    ).toEqual([
      'Planned exit: May 31, 2028, was May 31, 2027',
      'Gross multiple: 2.40x, was 2.20x',
      'Gross IRR: 16.5%, was 18.0%',
      'Source page: 14, was 12',
      'Dates of the plan: 3, was 2',
      'Revenue, last twelve months, on Dec 31, 2022: $160,000,000, was $150,000,000',
    ]);
  });

  it('says what a schedule stated of a part that was sold, and leaves out what paid for it', () => {
    expect(
      changeLines({
        entity: 'mon.position_statement',
        changes: [
          { field: 'cost', before: '5000000.00', after: '6000000.00' },
          { field: 'shareSold', before: '0.50000000', after: '0.4' },
          { field: 'costSold', before: '5000000.00', after: '4000000.00' },
          { field: 'saleFlowId', before: '10000000-0000-4000-8000-000000000031', after: null },
        ],
      }),
    ).toEqual([
      'Cost: $6,000,000, was $5,000,000',
      'Part sold: 40.0%, was 50.0%',
      'Cost of the part sold: $4,000,000, was $5,000,000',
    ]);
  });

  it('says what a vehicle had planned for the year', () => {
    expect(
      changeLines({
        entity: 'mon.pacing_plan',
        changes: [{ field: 'targetCommitments', before: '50000000.00', after: '60000000.00' }],
      }),
    ).toEqual(['Planned commitments: $60,000,000, was $50,000,000']);
  });

  it('says what a vehicle kept back before, what for and from when', () => {
    expect(
      changeLines({
        entity: 'mon.vehicle_reserve',
        changes: [
          { field: 'amount', before: '5000000.00', after: '7000000.00' },
          { field: 'reason', before: 'Costs', after: 'Follow-on for Trial Cedar Holdings' },
          { field: 'asOf', before: '2025-01-01', after: '2025-02-01' },
        ],
      }),
    ).toEqual([
      'Reserve: $7,000,000, was $5,000,000',
      'Reason: Follow-on for Trial Cedar Holdings, was Costs',
      'Kept from: Feb 1, 2025, was Jan 1, 2025',
    ]);
  });

  it('says what a limit was before, and where it is written', () => {
    expect(
      changeLines({
        entity: 'mon.exposure_limit',
        changes: [
          { field: 'share', before: '0.15', after: '0.175' },
          { field: 'document', before: 'Agreement', after: 'Side letter' },
          { field: 'page', before: '24', after: null },
        ],
      }),
    ).toEqual([
      'At most: 17.5%, was 15.0%',
      'Document: Side letter, was Agreement',
      'Page: none, was 24',
    ]);
  });

  it('says what a person on the team was called before, and that they have no access any more', () => {
    expect(
      changeLines({
        entity: 'core.app_user',
        changes: [
          { field: 'name', before: 'Lee Trial', after: 'Lee Trial-Jones' },
          { field: 'access', before: 'Active', after: 'Inactive' },
        ],
      }),
    ).toEqual(['Name: Lee Trial-Jones, was Lee Trial', 'Access: Inactive, was Active']);
  });

  it('says of which record beside it a fact is, and leaves out what is only an id', () => {
    expect(
      changeLines({
        entity: 'mon.capital_notice',
        changes: [
          { field: 'state', before: 'Proposed', after: 'Approved' },
          { field: 'ticket.state', before: 'Drafted', after: 'Approved' },
          {
            field: 'ticket.preparedBy',
            before: '10000000-0000-4000-8000-000000000031',
            after: '10000000-0000-4000-8000-000000000032',
          },
        ],
      }),
    ).toEqual(['State: Approved, was Proposed', 'Ticket state: Approved, was Drafted']);
  });
});

const lines = (entity: string, changes: [string, string | null, string | null][]): string[] =>
  changeLines({
    entity,
    changes: changes.map(([field, before, after]) => ({ field, before, after })),
  });

describe('what an event says of a record that is changed in one piece', () => {
  it('gives the figures of a quarter by the names of its form, promoted or read from a report', () => {
    const figures = (of: string): string[] =>
      lines(of === '' ? 'mon.quarterly_performance' : 'doc.extraction_run', [
        [`${of}revenueLtm`, '100000000.00', '110000000.00'],
        [`${of}ebitdaLtm`, '-1000000.00', '2000000.00'],
        [`${of}netDebt`, null, '35000000.00'],
      ]);
    const said = [
      'Revenue, last twelve months: $110,000,000, was $100,000,000',
      'EBITDA, last twelve months: $2,000,000, was -$1,000,000',
    ];
    expect(figures('')).toEqual(said);
    expect(figures('figures.')).toEqual(said);
    expect(lines('mon.quarterly_performance', [['isEntrySnapshot', 'false', 'true']])).toEqual([
      'The quarter at entry: Yes, was No',
    ]);
  });

  it('gives an amount, a day and a term no form asks for as every page does', () => {
    expect(
      lines('deal.opportunity', [
        ['lines', '2', '3'],
        ['requested', '25000000.00', '30000000.00'],
        ['received', '10000000.00', null],
      ]),
    ).toEqual([
      'Lines: 3, was 2',
      'Requested: $30,000,000, was $25,000,000',
      'Received: none, was $10,000,000',
    ]);
    expect(
      lines('deal.closing', [
        ['closeDate', '2025-06-30', '2025-07-15'],
        ['commitmentAmount', '20000000.00', '25000000.00'],
      ]),
    ).toEqual([
      'Close date: Jul 15, 2025, was Jun 30, 2025',
      'Commitment amount: $25,000,000, was $20,000,000',
    ]);
    expect(lines('mon.capital_notice', [['ticket.amount', '5000000.00', '6000000.00']])).toEqual([
      'Ticket amount: $6,000,000, was $5,000,000',
    ]);
    expect(
      lines('doc.document', [
        ['docType', 'doc_type.quarterly_letter', 'doc_type.capital_call'],
        ['periodEnd', '2025-03-31', '2025-06-30'],
      ]),
    ).toEqual([
      'Type of document: Capital call, was Quarterly letter',
      'Period end: Jun 30, 2025, was Mar 31, 2025',
    ]);
  });
});

describe('what an event says of the size of a fund', () => {
  it('gives it without a sign, because a fund counts in a currency of its own', () => {
    expect(
      lines('core.sponsor_fund', [
        ['sizeFinal', '500000000.00', '600000000.00'],
        ['currency', 'EUR', 'GBP'],
      ]),
    ).toEqual(['Final size: 600,000,000, was 500,000,000', 'Currency: GBP, was EUR']);
  });
});

describe('what an event says of the shares of a company', () => {
  it('gives a term in the words of the form of its class', () => {
    expect(
      lines('mon.security_class_version', [
        ['termsFrom', '2021-05-14', '2021-06-01'],
        ['preferenceMultiple', '1', '1.5'],
        ['issuePrice', '10', '12.5'],
        ['dividendRate', '0.08', '0.095'],
        ['convertible', 'false', 'true'],
        ['conversionRatio', '1', null],
      ]),
    ).toEqual([
      'Terms from: Jun 1, 2021, was May 14, 2021',
      'Liquidation preference: 1.50x, was 1.00x',
      'Issue price: $12.50, was $10.00',
      'Dividend or interest rate: 9.5%, was 8.0%',
      'Convertible: Yes, was No',
      'Conversion ratio: none, was 1:1',
    ]);
    expect(lines('mon.security_class', [['securityClass', 'Common', 'Class A Common']])).toEqual([
      'Class: Class A Common, was Common',
    ]);
    expect(lines('mon.security_right', [['affectsWaterfall', 'false', 'true']])).toEqual([
      'Changes who is paid what: Yes, was No',
    ]);
  });

  it('gives what was added to a holding and a count, which no form asks for by itself', () => {
    expect(
      lines('mon.holding_movement', [
        ['movementDate', '2021-05-14', '2021-06-01'],
        ['movementKind', 'movement_kind.purchase', 'movement_kind.split'],
        ['sharesAdded', '500000', '510000'],
        ['costAdded', '5000000.00', '5100000.00'],
      ]),
    ).toEqual([
      'Date: Jun 1, 2021, was May 14, 2021',
      'What happened: Split, was Purchase',
      'Shares added: 510,000, was 500,000',
      'Cost added: $5,100,000, was $5,000,000',
    ]);
    expect(lines('mon.capital_table', [['sharesOutstanding', '2000000', null]])).toEqual([
      'Shares outstanding: none, was 2,000,000',
    ]);
  });
});

describe('what an event says of a yes and a no', () => {
  it('says the word and not the value, also for a fact no form has', () => {
    expect(
      changeLines({
        entity: 'mon.class_list_statement',
        changes: [{ field: 'allClassesOnRecord', before: 'true', after: 'false' }],
      }),
    ).toEqual(['All classes on record: No, was Yes']);
  });
});

describe('where the record of an event is', () => {
  const id = '10000000-0000-4000-8000-000000000031';
  it.each([
    ['core.investment', `/portfolio/${id}`],
    ['core.vehicle', `/portfolio/vehicles/${id}`],
    ['core.sponsor', `/sponsors/${id}`],
    ['mon.valuation', `/valuations/${id}`],
    ['mon.capital_notice', `/capital-activity/${id}`],
    ['doc.document', `/documents/${id}`],
    ['deal.opportunity', `/pipeline/${id}`],
    ['rpt.package', `/reporting/packages/${id}`],
    ['mon.cash_flow', null],
  ])('%s: %s', (entity, address) => {
    expect(recordAddress({ entity, entityId: id })).toBe(address);
  });
});
