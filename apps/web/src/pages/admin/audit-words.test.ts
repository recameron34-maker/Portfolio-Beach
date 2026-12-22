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
    ['fund_holding_value.create', 'Figures of a fund holding added'],
    ['fund_holding_value.supersede', 'Figures of a fund holding taken out'],
    ['position_statement.supersede', 'Statement taken out'],
    ['quarterly_performance.promote', 'Company quarter added'],
    ['fund.create', 'Sponsor fund added'],
    ['company.keep_name', 'Company: another name for it kept'],
    ['underwriting_case.edit', 'Base case changed'],
    ['pacing_plan.create', 'Commitment plan added'],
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

  it('says what a vehicle had planned for the year', () => {
    expect(
      changeLines({
        entity: 'mon.pacing_plan',
        changes: [{ field: 'targetCommitments', before: '50000000.00', after: '60000000.00' }],
      }),
    ).toEqual(['Planned commitments: $60,000,000, was $50,000,000']);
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
