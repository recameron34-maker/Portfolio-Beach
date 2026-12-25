import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AuditChange } from '@pb/contracts';
import { changeLines, currencyOfFact, recordAddress, whatWasDone } from './audit-words.js';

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
    ['exchange_rate.create', 'Exchange rate added'],
    ['investment.securities.read', 'Securities of an investment opened'],
    ['security_terms.update', 'Terms of a class changed'],
    ['holding_movement.withdraw', 'Shares held withdrawn'],
    ['capital_table.update', 'Shares outstanding changed'],
    ['security_class_list.record', 'Said whether all the classes of a company are on record'],
    ['client_person.create', 'Person at a client added'],
    ['client_meeting.create', 'Meeting or call with a client added'],
    ['client_request.update', 'Request of a client changed'],
    ['client_report.create', 'Reporting need of a client added'],
    ['client_term.update', 'Special term of a client changed'],
    ['client_interest.create', 'Interest of a client added'],
    ['client_date.create', 'Key date of a client added'],
    ['client_answer.update', 'Answered question changed'],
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

  // A file taken back leaves one event for each record it wrote, of every table there is.
  it('says of every record of the book what it is, when it leaves or goes back', () => {
    const tables = sources.flatMap((text) =>
      text.includes('export const OUT_TABLES')
        ? [...text.matchAll(/^ {2}'([a-z]+\.[a-z_]+)': \{/gm)].map((found) => found[1] ?? '')
        : [],
    );
    expect(tables).toHaveLength(46);
    const said = tables.map((table) => whatWasDone('record.take_out', table));
    for (const [i, words] of said.entries()) {
      expect(words, tables[i]).toMatch(/^[A-Z][A-Za-z ,-]+ taken out of the book$/);
      expect(words, tables[i]).not.toMatch(/^Record /);
    }
    expect(whatWasDone('record.take_out', 'mon.cash_flow')).toBe('Cash flow taken out of the book');
    expect(whatWasDone('record.put_back', 'core.sponsor_fund')).toBe(
      'Sponsor fund given back what it said before',
    );
  });

  // Joining two records leaves one event for each record that names the other one from then on.
  it('says what every record is that is moved when two are joined', () => {
    const linked = sources.flatMap((text) =>
      text.includes('const LINKS:')
        ? [...text.matchAll(/^ {4}'([a-z]+\.[a-z_]+)\.[a-z_]+',$/gm)].map((found) => found[1] ?? '')
        : [],
    );
    expect(linked.length).toBeGreaterThan(30);
    const noted = ['ops.task', 'ops.comment', 'ops.schedule_entry', 'ops.data_exception'];
    for (const table of new Set([...linked, ...noted]))
      expect(whatWasDone('record.move', table), table).toMatch(
        /^(?!Record )[A-Z][A-Za-z ,-]+ moved from one record to another$/,
      );
    expect(whatWasDone('record.join', 'core.sponsor')).toBe('Sponsor joined with its double');
    expect(whatWasDone('record.close', 'core.portfolio_company')).toBe(
      'Company closed, and another one stands for it',
    );
    expect(whatWasDone('record.part_withdraw', 'rel.contact')).toBe(
      'Request to undo the joining of two records withdrawn',
    );
    // An id says nothing to a reader; the trail gives the names of those they may read.
    expect(
      changeLines({
        entity: 'core.investment',
        changes: [
          {
            field: 'sponsorId',
            before: 'Example Growth Partners LLC',
            after: 'Example Growth Partners',
          },
          {
            field: 'sponsorFundId',
            before: '10000000-0000-4000-8000-000000000031',
            after: '10000000-0000-4000-8000-000000000032',
          },
        ],
      }),
    ).toEqual(['Sponsor: Example Growth Partners, was Example Growth Partners LLC']);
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

  it('says where a deal stands once its answer is put right, and what was noted of it before', () => {
    expect(
      changeLines({
        entity: 'deal.opportunity',
        changes: [
          { field: 'outcome', before: 'deal_outcome.passed', after: 'deal_outcome.taken' },
          { field: 'stage', before: 'Passed', after: 'Closed' },
          { field: 'passNote', before: 'Too early for the fund', after: null },
        ],
      }),
    ).toEqual([
      'Outcome: Taken, was Passed',
      'Stage: Closed, was Passed',
      'Pass note: none, was Too early for the fund',
    ]);
  });

  it('says an answer about a conflict and a vote as the page of the deal says them', () => {
    const said = (entity: string, field: string, before: string, after: string): string[] =>
      changeLines({ entity, changes: [{ field, before, after }] });
    expect(said('deal.conflict_check', 'result', 'none', 'cleared_with_conditions')).toEqual([
      'Answer: Cleared with conditions, was No conflict',
    ]);
    expect(said('deal.ic_vote', 'vote', 'for', 'aside')).toEqual(['Vote: Stood aside, was For']);
  });

  it('says what a figure was that left the book, and which state a value has again', () => {
    expect(
      changeLines({
        entity: 'mon.valuation',
        changes: [{ field: 'fairValue', before: '12000000.00', after: null }],
      }),
    ).toEqual(['Value: none, was $12,000,000']);
    expect(
      changeLines({
        entity: 'mon.position_statement',
        changes: [
          { field: 'status', before: 'record_status.superseded', after: 'record_status.approved' },
        ],
      }),
    ).toEqual(['State: Approved, was Superseded']);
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

  it('says what a vehicle had planned for the year', () => {
    expect(
      changeLines({
        entity: 'mon.pacing_plan',
        changes: [{ field: 'targetCommitments', before: '50000000.00', after: '60000000.00' }],
      }),
    ).toEqual(['Planned commitments: $60,000,000, was $50,000,000']);
  });

  it('writes an amount in the currency its record is kept in', () => {
    expect(
      changeLines({
        entity: 'mon.cash_flow',
        record: { name: 'Trial Alder Works in Vehicle A', date: '2021-03-15', currency: 'EUR' },
        changes: [{ field: 'amount', before: '-10000000.00', after: '-12500000.00' }],
      }),
    ).toEqual(['Amount: EUR 12,500,000, was EUR 10,000,000']);
  });

  /** The names under which the trail keeps amounts: those of a whole book of which each was changed. */
  const AMOUNTS: Readonly<Record<string, readonly string[]>> = {
    'core.commitment': ['committed'],
    'core.lp_commitment': ['committed'],
    'core.sponsor_fund': ['sizeTarget', 'sizeHardCap', 'sizeFinal'],
    'deal.closing': ['commitmentAmount'],
    'deal.opportunity': ['targetCommitment', 'requested', 'received'],
    'mon.capital_notice': ['amount', 'ticket.amount'],
    'mon.cash_flow': ['amount'],
    'mon.fund_holding_value': ['cost', 'value'],
    'mon.holding_movement': ['costAdded'],
    'mon.pacing_plan': ['targetCommitments'],
    'mon.position_statement': ['committed', 'cost', 'paidIn', 'distributions', 'unfunded', 'value'],
    'mon.quarterly_performance': ['revenueLtm', 'ebitdaLtm', 'ev', 'netDebt', 'cash'],
    'mon.security_class_version': ['issuePrice', 'conversionPrice', 'exercisePrice'],
    'mon.valuation': ['fairValue'],
  };
  /** The same as a way back keeps them: by the column each figure left the book in (docs/18 section 28). */
  const COLUMNS: Readonly<Record<string, readonly string[]>> = {
    'core.commitment': ['amount'],
    'core.lp_commitment': ['amount'],
    'core.sponsor_fund': ['sizeTarget', 'sizeHardCap', 'sizeFinal'],
    'deal.opportunity': ['targetCommitment'],
    'mon.capital_notice': ['amount'],
    'mon.cash_flow': ['amount'],
    'mon.fund_holding_value': ['cost', 'value'],
    'mon.holding_movement': ['cost'],
    'mon.pacing_plan': ['targetCommitments'],
    'mon.position_statement': [
      ...['committed', 'cost', 'paidIn', 'distributions', 'recallable', 'unfunded', 'value'],
      ...['opening', 'contributionsInPeriod', 'distributionsInPeriod', 'feesInPeriod'],
      'gainInPeriod',
    ],
    'mon.quarterly_performance': [
      'revenueLtm',
      'ebitdaLtm',
      'ev',
      'netDebt',
      'cash',
      'totalEquity',
    ],
    'mon.security_class_version': [
      ...['parValue', 'originalIssuePrice', 'preferenceStatedAmount', 'pikIssuePrice'],
      'conversionPrice',
    ],
    'mon.trade_ticket': ['amount'],
    'mon.underwriting_case_point': ['revenueLtm', 'ebitdaLtm', 'netDebt'],
    'mon.valuation': ['fairValue'],
  };
  const all = [...Object.entries(AMOUNTS), ...Object.entries(COLUMNS)];
  it.each(all)('says the currency of each amount of %s', (entity, names) => {
    const changes = names.map((field) => ({ field, before: '1000000.00', after: '2000000.00' }));
    const kept = { name: 'Trial Alder Works', date: null, currency: 'EUR' };
    const changed = { entity, changes, record: kept };
    expect(changes.map((change) => currencyOfFact(changed, change))).toEqual(
      names.map(() => 'EUR'),
    );
    expect(changeLines(changed).filter((line) => !line.includes(': EUR 2,000,000'))).toEqual([]);
  });

  it('gives a value, and the cost and the share a list of holdings states, as their forms do', () => {
    expect(
      lines('mon.valuation', [
        ['fairValue', '8746412.16', '12345678.90'],
        ['state', 'Stated', 'Locked'],
      ]),
    ).toEqual(['Value: $12,345,678.90, was $8,746,412.16', 'State: Locked, was Stated']);
    expect(
      lines('mon.position_statement', [
        ['cost', '11000000.00', '12000000.00'],
        ['ownership', '0.11', '0.12'],
      ]),
    ).toEqual(['Cost: $12,000,000, was $11,000,000', 'Ownership: 12.0%, was 11.0%']);
  });

  it('writes a rate as a rate, and not as an amount of anything', () => {
    expect(
      changeLines({
        entity: 'core.exchange_rate',
        record: { name: 'EUR in US dollars', date: '2021-03-15' },
        changes: [{ field: 'dollars', before: '1.19000000', after: '1.19240000' }],
      }),
    ).toEqual(['US dollars for one unit: 1.1924, was 1.1900']);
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
  const said = (currency: string | undefined, ...more: AuditChange[]): string[] =>
    changeLines({
      entity: 'core.sponsor_fund',
      record: { name: 'Trial Fund', date: null, ...(currency === undefined ? {} : { currency }) },
      changes: [{ field: 'sizeFinal', before: '500000000.00', after: '600000000.00' }, ...more],
    });

  it('gives it in the currency the fund counts in', () => {
    expect(said('EUR')).toEqual(['Final size: EUR 600,000,000, was EUR 500,000,000']);
    expect(said(undefined)).toEqual(['Final size: $600,000,000, was $500,000,000']);
  });

  it('gives what stood there before in the currency of before, where the event changed that too', () => {
    expect(said('GBP', { field: 'currency', before: 'EUR', after: 'GBP' })).toEqual([
      'Final size: GBP 600,000,000, was EUR 500,000,000',
      'Currency: GBP, was EUR',
    ]);
    expect(said(undefined, { field: 'currency', before: 'EUR', after: 'USD' })).toEqual([
      'Final size: $600,000,000, was EUR 500,000,000',
      'Currency: USD, was EUR',
    ]);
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
