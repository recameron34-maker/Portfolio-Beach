import { BOOK_NEEDS, HELD_BACK, USEFUL_NEEDS } from '@pb/contracts';
import type {
  BookKind,
  BookNeed,
  BookValues,
  HeldBack,
  MissingData,
  MissingItem,
} from '@pb/contracts';
import { bookFieldsOf } from '@pb/validation';

/*
 * What is missing from a made-up book, as the API answers it (docs/04 M1): a gap of every sort, one
 * that no form closes among them, and two that one record closes. Synthetic data only (docs/12
 * section 4).
 */

const idOf = (n: number): string => `00000000-0000-4000-8000-${String(900 + n).padStart(12, '0')}`;

export const MISSING_AS_OF = '2026-09-30';
export const LACKING = {
  alder: idOf(1),
  maple: idOf(2),
  birch: idOf(4),
  cedar: idOf(5),
  quartz: idOf(6),
  willow: idOf(7),
  willowAgain: idOf(8),
  ridge: idOf(9),
  /** What a fund of funds committed, which has a position, and a client's own, which has none. */
  program: idOf(10),
  programPosition: idOf(11),
  clientsOwn: idOf(12),
} as const;
const COMPANY = idOf(20);
const QUARTER = idOf(21);
const SHARE = idOf(22);
const FUND = idOf(23);

const SHORE = 'Sample Beach Co-Invest I';
const INCOME = 'Example Shore Income Fund';
const PROGRAM = 'Trial Primary Program 2021';
const CLIENT = 'Example Pension Plan';

/** Every field of a kind: what is known, and null for the rest. */
const everyField = (kind: BookKind, known: BookValues): BookValues =>
  Object.fromEntries(bookFieldsOf(kind).map(({ key }) => [key, known[key] ?? null]));

type About = Pick<
  MissingItem,
  'investmentId' | 'commitmentId' | 'number' | 'name' | 'vehicleName' | 'clientName' | 'since'
>;
const position = (
  investmentId: string,
  number: string,
  name: string,
  rest: Partial<About> = {},
): About => ({
  investmentId,
  commitmentId: null,
  number,
  name,
  vehicleName: SHORE,
  clientName: null,
  since: null,
  ...rest,
});

const ALDER = position(LACKING.alder, 'MI-001', 'Trial Alder Systems', { since: '2023-04-28' });
const MAPLE = position(LACKING.maple, 'MI-002', 'Trial Maple Foods');
const BIRCH = position(LACKING.birch, 'MI-004', 'Trial Birch Clinics');
const CEDAR = position(LACKING.cedar, 'MI-005', 'Trial Cedar Holdings', { since: '2024-02-15' });
const QUARTZ = position(LACKING.quartz, 'MI-006', 'Trial Quartz Software', { since: '2021-11-30' });
const WILLOW = position(LACKING.willow, 'MI-007', 'Trial Willow Health', { since: '2022-03-15' });
const WILLOW_AGAIN = position(LACKING.willowAgain, 'MI-008', 'Trial Willow Health', {
  vehicleName: INCOME,
  since: '2022-03-15',
});
const RIDGE = position(LACKING.ridge, 'MI-009', 'Trial Ridge Components', { since: '2023-10-02' });
const FUND_THREE = position(LACKING.programPosition, 'PF-001', 'Example Growth Partners III', {
  commitmentId: LACKING.program,
  vehicleName: PROGRAM,
});
const OWN: About = {
  investmentId: null,
  commitmentId: LACKING.clientsOwn,
  number: null,
  name: 'Example Growth Partners IV',
  vehicleName: 'Sample Harvest Account',
  clientName: CLIENT,
  since: '2025-01-31',
};

/** What names a position of a company in the rows of every other kind. */
const namesOf = ({ number, name, vehicleName }: About): BookValues => ({
  investmentNumber: number,
  company: name,
  vehicle: vehicleName,
  currency: 'USD',
});

const item = (
  about: About,
  holdsBack: HeldBack[],
  { why = null, record = null }: Partial<Pick<MissingItem, 'why' | 'record'>> = {},
): MissingItem => ({ ...about, why, holdsBack, record });
const record = (
  kind: BookKind,
  id: string | null,
  known: BookValues,
  missing: string[],
): MissingItem['record'] => ({ kind, id, values: everyField(kind, known), missing });

const MAPLE_ON_RECORD: BookValues = {
  ...namesOf(MAPLE),
  sponsor: 'Example Growth Partners',
  dealType: 'deal_type.co_invest_equity',
  sector: 'sector.software',
  geography: 'geography.north_america',
  asOf: '2026-06-30',
  cost: '12500000.55',
  paidIn: '14000000.00',
  value: '21750000.00',
  ownership: '0.042',
  note: 'Holdings Q2.xlsx, Schedule, row 12',
};
const QUARTER_FIGURES = ['revenueLtm', 'ebitdaLtm', 'ev', 'netDebt'];

/** An exchange rate that figures wait for, as the API asks for it: whatever its day, it is one line. */
const rate = (
  day: string | null,
  name: string,
  vehicleName: string,
  why: string,
  holdsBack: HeldBack[],
): MissingItem =>
  item(
    {
      investmentId: null,
      commitmentId: null,
      number: null,
      name,
      vehicleName,
      clientName: null,
      since: null,
    },
    holdsBack,
    {
      why,
      record: record('exchange_rate', null, { currency: 'EUR', date: day }, [
        ...(day === null ? ['date'] : []),
        'dollars',
      ]),
    },
  );

const ITEMS: Record<BookNeed, readonly MissingItem[]> = {
  value: [
    item(OWN, ['value', 'multiple', 'irr'], {
      record: record(
        'statement',
        null,
        {
          fund: OWN.name,
          vehicle: OWN.vehicleName,
          client: CLIENT,
          currency: 'USD',
        },
        ['asOf', 'value', 'paidIn', 'distributions'],
      ),
    }),
    item(BIRCH, ['value', 'multiple', 'irr'], {
      record: record('mark', null, namesOf(BIRCH), ['asOf', 'value']),
    }),
    item(RIDGE, ['value', 'multiple', 'irr'], {
      why: 'The valuation for Jun 30, 2026 is not Locked yet.',
    }),
  ],
  payments: [
    item(ALDER, ['paid_in', 'received', 'multiple', 'irr', 'holding_period'], {
      why: 'No payment is on record.',
      record: record('cash_flow', null, { ...namesOf(ALDER), flowType: 'flow_type.contribution' }, [
        'date',
        'amount',
      ]),
    }),
    item(BIRCH, ['paid_in', 'received', 'multiple', 'irr', 'holding_period'], {
      why: 'The statement of Jun 30, 2026 says that more was paid in than is on record.',
      record: record('cash_flow', null, namesOf(BIRCH), ['date', 'flowType', 'amount']),
    }),
    item(MAPLE, ['irr', 'holding_period'], {
      why: 'What was paid in is known as a total only, from the schedule of Jun 30, 2026.',
      record: record('cash_flow', null, { ...namesOf(MAPLE), flowType: 'flow_type.contribution' }, [
        'date',
        'amount',
      ]),
    }),
  ],
  received: [
    item(MAPLE, ['received', 'multiple'], {
      why: 'The schedule of Jun 30, 2026 does not say what was received.',
      record: record('holding', null, MAPLE_ON_RECORD, ['distributions']),
    }),
  ],
  // Of a book that also holds positions in euros: only an answer that names the need has them.
  exchange_rate: [
    rate(
      '2026-06-30',
      'EUR on Jun 30, 2026',
      SHORE,
      'For the value of MI-001 and the NAV by quarter of MI-001.',
      ['value', 'multiple', 'irr', 'nav_by_quarter'],
    ),
    rate('2023-04-28', 'EUR on Apr 28, 2023', SHORE, 'For a payment of MI-001.', [
      'paid_in',
      'multiple',
      'irr',
    ]),
    rate(
      null,
      'EUR, the latest rate',
      `${PROGRAM} and ${SHORE}`,
      `For what was committed to or by Example Growth Partners III and ${CLIENT}: the last rate on record counts, at most 100 days old.`,
      ['committed', 'unfunded'],
    ),
  ],
  entry_date: [
    item(MAPLE, ['holding_period', 'vintage', 'earlier_dates'], {
      why: 'The first date on record for it is Jun 30, 2026.',
      record: record('holding', LACKING.maple, MAPLE_ON_RECORD, ['entryDate']),
    }),
    item(BIRCH, ['holding_period', 'vintage', 'earlier_dates'], {
      why: 'The first date on record for it is May 31, 2022.',
      record: record(
        'holding',
        LACKING.birch,
        { ...namesOf(BIRCH), sector: 'sector.industrials', geography: 'geography.europe' },
        ['entryDate'],
      ),
    }),
  ],
  quarter: [
    item(CEDAR, ['company_figures', 'value_creation'], {
      record: record('quarter', null, namesOf(CEDAR), ['periodEnd', ...QUARTER_FIGURES]),
    }),
    item(QUARTZ, ['company_figures', 'value_creation'], {
      why: 'Its quarter to Jun 30, 2026 lacks the net debt.',
      record: record(
        'quarter',
        QUARTER,
        {
          ...namesOf(QUARTZ),
          periodEnd: '2026-06-30',
          revenueLtm: '84200000.00',
          ebitdaLtm: '19600000.00',
          ev: '245000000.00',
        },
        ['netDebt'],
      ),
    }),
  ],
  entry_quarter: [
    item(CEDAR, ['value_creation', 'entry_metrics'], {
      record: record('quarter', null, { ...namesOf(CEDAR), atEntry: 'true' }, [
        'periodEnd',
        ...QUARTER_FIGURES,
      ]),
    }),
  ],
  company: [WILLOW, WILLOW_AGAIN].map((about) =>
    item(about, ['sector', 'geography'], {
      why: 'Neither the sector nor the geography is on record.',
      record: record('company', COMPANY, { company: about.name }, ['sector', 'geography']),
    }),
  ),
  commitment_amount: [],
  commitment_date: [
    item(FUND_THREE, ['earlier_dates'], {
      why: 'The first date on record for it is Dec 15, 2021.',
      record: record(
        'commitment',
        LACKING.program,
        {
          fund: FUND_THREE.name,
          vehicle: PROGRAM,
          sponsor: 'Example Growth Partners',
          committed: '40000000.00',
          currency: 'USD',
        },
        ['commitmentDate'],
      ),
    }),
  ],
  client_share: [
    item(
      {
        investmentId: null,
        commitmentId: null,
        number: null,
        name: CLIENT,
        vehicleName: SHORE,
        clientName: null,
        since: '2021-02-15',
      },
      ['client_figures'],
      {
        why: 'The final close was on Mar 31, 2022.',
        record: record(
          'client_commitment',
          SHARE,
          {
            client: CLIENT,
            vehicle: SHORE,
            committed: '50000000.00',
            currency: 'USD',
            commitmentDate: '2021-02-15',
            closingNumber: '1',
          },
          ['ownership'],
        ),
      },
    ),
  ],
  base_case: [
    item(ALDER, ['plan'], { why: 'A draft of it waits for a second person to confirm it.' }),
    item(CEDAR, ['plan'], {
      record: record('base_case', null, namesOf(CEDAR), [
        'caseDate',
        'plannedExit',
        'exitMultiple',
        'moic',
        'irr',
      ]),
    }),
  ],
  fund_terms: [
    item(
      {
        investmentId: null,
        commitmentId: null,
        number: null,
        name: FUND_THREE.name,
        vehicleName: PROGRAM,
        clientName: null,
        since: null,
      },
      ['fund_terms'],
      {
        record: record(
          'fund',
          FUND,
          { fund: FUND_THREE.name, sponsor: 'Example Growth Partners', currency: 'USD' },
          ['managementFee', 'carriedInterest', 'preferredReturn', 'investmentPeriodEnd', 'termEnd'],
        ),
      },
    ),
  ],
  securities: [ALDER, MAPLE].map((about) =>
    item(about, ['sale_proceeds'], {
      record: record('security', null, namesOf(about), [
        'securityClass',
        'securityType',
        'sharesHeld',
        'cost',
      ]),
    }),
  ),
};

/** How many need each. */
const OF: Record<BookNeed, number> = {
  value: 14,
  payments: 14,
  received: 12,
  exchange_rate: 5,
  entry_date: 12,
  quarter: 11,
  entry_quarter: 11,
  company: 12,
  commitment_amount: 2,
  commitment_date: 2,
  client_share: 3,
  base_case: 12,
  fund_terms: 2,
  securities: 11,
};

/** What a book of one currency needs: no exchange rate, and none of its lines says a word of one. */
const IN_DOLLARS: readonly BookNeed[] = BOOK_NEEDS.filter((need) => need !== 'exchange_rate');

/** The answer for that book, with the gaps of some needs alone where they are named. */
export function missingFixture(needs: readonly BookNeed[] = IN_DOLLARS): MissingData {
  const heldBackBy = (items: readonly MissingItem[]): number =>
    items.reduce((sum, { holdsBack }) => sum + holdsBack.length, 0);
  const isUseful = (need: BookNeed): number => Number(USEFUL_NEEDS.has(need));
  const lacking = BOOK_NEEDS.filter((need) => needs.includes(need) && ITEMS[need].length > 0);
  return {
    asOf: MISSING_AS_OF,
    lines: BOOK_NEEDS.filter((need) => IN_DOLLARS.includes(need) || needs.includes(need)).map(
      (need) => ({
        need,
        has: OF[need] - (lacking.includes(need) ? ITEMS[need].length : 0),
        of: OF[need],
      }),
    ),
    gaps: lacking
      .map((need) => ({ need, items: [...ITEMS[need]] }))
      .sort(
        (a, b) => isUseful(a.need) - isUseful(b.need) || heldBackBy(b.items) - heldBackBy(a.items),
      )
      .map(({ need, items }) => ({
        need,
        holdsBack: HELD_BACK.filter((one) =>
          items.some(({ holdsBack }) => holdsBack.includes(one)),
        ),
        items,
      })),
  };
}

/** A book with nothing in it: no position, commitment or share needs anything. */
export const nothingHeldFixture = (): MissingData => ({ asOf: MISSING_AS_OF, lines: [], gaps: [] });
