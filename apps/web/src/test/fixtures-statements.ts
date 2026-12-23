import type { CheckedLine, CheckedStatement, StatementsAgainstRecord } from '@pb/contracts';

/*
 * The statements of a made-up book beside its record, as the API answers them (docs/08 section
 * 28): one with a payment that is not on record, a client's own account that got less than we have,
 * one the record cannot answer in full and one that agrees. Synthetic data only (docs/12 section 4).
 */

const idOf = (n: number): string => `00000000-0000-4000-8000-${String(700 + n).padStart(12, '0')}`;

export const STATEMENTS_AS_OF = '2026-09-30';
export const STATED = {
  growth: idOf(1),
  growthEarlier: idOf(2),
  client: idOf(3),
  fern: idOf(4),
  cedar: idOf(5),
  growthPosition: idOf(11),
  clientCommitment: idOf(12),
  fernPosition: idOf(13),
  cedarPosition: idOf(14),
  paper: idOf(21),
} as const;

const lineOf = (
  line: CheckedLine['line'],
  stated: string,
  ours: string | null,
  rest: Partial<CheckedLine> = {},
): CheckedLine => ({
  line,
  stated,
  ours,
  difference: ours === null ? null : '0',
  answer: 'agrees',
  because: null,
  says: null,
  ...rest,
});

const statement = (
  of: Pick<CheckedStatement, 'statementId' | 'name' | 'lines'> & Partial<CheckedStatement>,
): CheckedStatement => ({
  investmentId: null,
  commitmentId: null,
  number: null,
  vehicleName: 'Sample Beach Co-Invest I',
  clientName: null,
  asOf: STATEMENTS_AS_OF,
  periodStart: '2026-07-01',
  source: 'capital_account',
  currency: 'USD',
  differs: of.lines.filter(
    ({ answer, because }) => answer === 'differs' && because !== 'same_difference',
  ).length,
  paper: null,
  others: 0,
  ...of,
});

const GROWTH = {
  investmentId: STATED.growthPosition,
  number: 'SB-001',
  name: 'Example Growth Partners IV',
  vehicleName: 'Trial Primary Program 2021',
} as const;

/** The payment of August is not on record: it is missing from two lines, and told once. */
export const growthStatement = (): CheckedStatement =>
  statement({
    ...GROWTH,
    statementId: STATED.growth,
    paper: {
      documentId: STATED.paper,
      title: 'Example Growth Partners IV, account statement, Sep 2026',
      page: 2,
    },
    others: 1,
    lines: [
      lineOf('opening', '7350000.5', '7350000.5'),
      lineOf('contributions', '750000', '500000', {
        difference: '250000',
        answer: 'differs',
        says: 'Ours are the payments on record from Jul 1, 2026 to Sep 30, 2026. The notices due in that time come to 750,000.',
      }),
      lineOf('unfunded', '12750000', '13000000', {
        difference: '-250000',
        answer: 'differs',
        because: 'same_difference',
        says: 'This is the same difference as in the lines above.',
      }),
      lineOf('closing', '8200000', null, {
        answer: 'not_compared',
        because: 'no_value',
        says: 'No value is on record for Sep 30, 2026.',
      }),
    ],
  });

/** The one of the quarter before, on which everything agrees. */
export const earlierStatement = (): CheckedStatement =>
  statement({
    ...GROWTH,
    statementId: STATED.growthEarlier,
    asOf: '2026-06-30',
    periodStart: '2026-04-01',
    others: 1,
    lines: [lineOf('opening', '7000000', '7000000'), lineOf('closing', '7350000.5', '7350000.5')],
  });

const clientStatement = (): CheckedStatement =>
  statement({
    statementId: STATED.client,
    commitmentId: STATED.clientCommitment,
    name: 'Example Harbor Fund II',
    vehicleName: 'Client Gamma Separate Account',
    clientName: 'Client Gamma Insurance',
    lines: [
      lineOf('received', '900000', '1000000', {
        difference: '-100000',
        answer: 'differs',
        says: 'Ours are the payments on record to Sep 30, 2026.',
      }),
      lineOf('recallable', '50000', '0', {
        difference: '50000',
        answer: 'differs',
        says: 'Ours are the payments on record to Sep 30, 2026.',
      }),
    ],
  });

const fernSchedule = (): CheckedStatement =>
  statement({
    statementId: STATED.fern,
    investmentId: STATED.fernPosition,
    number: 'SB-003',
    name: 'Trial Fern Logistics',
    periodStart: null,
    source: 'schedule',
    lines: [
      lineOf('paid_in', '5000000', '2000000', {
        difference: '3000000',
        answer: 'not_compared',
        because: 'older_payments',
        says: 'The first payments may not be on record: those that are come to less.',
      }),
      lineOf('received', '0', '0'),
    ],
  });

const cedarSchedule = (): CheckedStatement =>
  statement({
    statementId: STATED.cedar,
    investmentId: STATED.cedarPosition,
    number: 'SB-002',
    name: 'Trial Cedar Holdings',
    periodStart: null,
    source: 'schedule',
    others: 3,
    lines: [lineOf('paid_in', '10000000', '10000000'), lineOf('received', '0', '0')],
  });

/** The latest of every account, those that differ first. */
export const statementsFixture = (): StatementsAgainstRecord => ({
  asOf: STATEMENTS_AS_OF,
  accounts: 7,
  items: [growthStatement(), clientStatement(), fernSchedule(), cedarSchedule()],
});

/** Every statement of the one account, the newest first. */
export const oneAccountFixture = (): StatementsAgainstRecord => ({
  asOf: STATEMENTS_AS_OF,
  accounts: 7,
  items: [growthStatement(), earlierStatement()],
});
