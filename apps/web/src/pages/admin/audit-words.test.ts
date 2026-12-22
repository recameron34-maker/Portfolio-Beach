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
    ['document.file.read', 'Document file opened'],
    ['analytics.value_creation.read', 'Value creation opened'],
    ['report_package.file_download', 'Client package downloaded'],
    ['position_statement.create', 'Statement added'],
    ['quarterly_performance.promote', 'Company quarter added'],
    ['fund.create', 'Sponsor fund added'],
    ['company.keep_name', 'Company: another name for it kept'],
    ['investment.securities.read', 'Securities of an investment opened'],
    ['security_terms.update', 'Terms of a class changed'],
    ['holding_movement.withdraw', 'Shares held withdrawn'],
    ['capital_table.update', 'Shares outstanding changed'],
    ['security_class_list.record', 'Said whether all the classes of a company are on record'],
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
});

describe('what an event says of the shares of a company', () => {
  const lines = (entity: string, changes: [string, string | null, string | null][]): string[] =>
    changeLines({
      entity,
      changes: changes.map(([field, before, after]) => ({ field, before, after })),
    });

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
