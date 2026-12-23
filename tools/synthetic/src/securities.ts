import { createHash } from 'node:crypto';
import {
  D,
  addDays,
  addMonths,
  compareIso,
  containingQuarterEnd,
  dateWords,
  daysBetween,
} from '@pb/calc';
import type { SyntheticDataset } from '@pb/db';
import { BOOK_KIND_SPECS, SECURITY_TERM_OF, SECURITY_TYPE } from '@pb/validation';
import { QUARTERLY_REPORTING_DEAL_TYPES } from './preview-book.js';
import { Rng } from './prng.js';

/*
 * The classes of shares and notes of four companies, what the position holds of each and the
 * rights that come with them (docs/14 section 15, decision 0041 D21), as one workbook and one form
 * of the book brought them in: the staged rows and the records they became. Built last, from the
 * dataset as it stands and from a stream of its own, so adding them moved no other value.
 *
 * The four positions are ones the dataset already has. What is held cost what the position paid
 * in, and the other holders' shares are counted so that a sale at the company's reported equity
 * value brings about what the position is marked at: the Securities tab agrees with the pages
 * beside it. Every name, term and figure is fictional.
 */

export type IntakeFileRow = NonNullable<SyntheticDataset['intakeFiles']>[number];
export type SecurityClassRow = NonNullable<SyntheticDataset['securityClasses']>[number];
export type ClassListRow = NonNullable<SyntheticDataset['classListStatements']>[number];

export interface GeneratedSecurities {
  intakeFiles: IntakeFileRow[];
  securityClasses: SecurityClassRow[];
  classListStatements: ClassListRow[];
}

/** Scenario tags of the classes, each naming one position (docs/14 section 3). */
export const SECURITIES_SCENARIOS = [
  'securities_note_and_warrant',
  'securities_convertible_preferred',
  'securities_three_classes',
  'securities_common_only',
] as const;
export type SecuritiesScenario = (typeof SECURITIES_SCENARIOS)[number];

/** The workbook the classes came in with. */
export const SECURITIES_FILE_NAME = 'company-securities.xlsx';
/** The part of the company a position with classes holds, by value: enough to matter, never most of it. */
export const SECURITIES_PART = { min: 0.05, max: 0.65 } as const;

/** "SECU": the classes' own stream, the seed turned by a constant as the other late streams are. */
const SECURITIES_STREAM = 0x53454355;
/** The first row of records of a sheet of the entry workbook: its headings are in row 2. */
const FIRST_ROW = 3;

type Investment = SyntheticDataset['investments'][number];
/** What a class entitles to, by the names its table gives the terms. */
type Terms = SecurityClassRow['versions'][number]['terms'];
/** The staged row a record came from, as its page names it. */
type From = Pick<SecurityClassRow['versions'][number], 'intakeRowId' | 'sourceNote'>;

export interface SecuritiesBase {
  asOf: string;
  users: SyntheticDataset['users'];
  portfolioCompanies: SyntheticDataset['portfolioCompanies'];
  vehicles: SyntheticDataset['vehicles'];
  investments: SyntheticDataset['investments'];
  quarterlyPerformance: SyntheticDataset['quarterlyPerformance'];
  valuations: SyntheticDataset['valuations'];
  cashFlows: SyntheticDataset['cashFlows'];
  walls: SyntheticDataset['walls'];
}

export interface SecuritiesDeps {
  seed: number;
  /** Records a scenario tag against an id in the dataset's scenario log. */
  tag: (scenario: string, id: string) => void;
}

/** A position whose company can be given its classes, with the figures they have to agree with. */
interface Host {
  investment: Investment;
  /** What was paid in, once, on the day the position began. */
  cost: string;
  /** The latest Locked mark. */
  mark: number;
  /** The company's equity value on the day of the mark: EV less net debt. */
  equity: number;
  years: number;
}

/** The rights the classes carry, by what the sheet calls them. None changes who is paid what. */
const RIGHTS = {
  Redemption: 'right_type.redemption',
  'Protective provision': 'right_type.protective_provision',
  'Board seat': 'right_type.board_seat',
  'Pre-emptive right': 'right_type.pre_emptive',
  'Tag-along': 'right_type.tag_along',
  'Drag-along': 'right_type.drag_along',
  'Registration rights': 'right_type.registration',
  'Information rights': 'right_type.information',
  'Other right': 'right_type.other',
} as const;

/** A class as its row of the sheet gives it, from the day we bought. */
interface ClassSpec {
  name: string;
  type: string;
  terms: Terms;
  /** Of every holder. */
  outstanding: number;
  ours?: { shares: number; cost: string };
  /** Its rights, each with the words of the document. */
  rights?: readonly (readonly [right: keyof typeof RIGHTS, summary: string])[];
  /** Terms agreed since, with why. */
  amended?: { from: string; terms: Terms; reason: string };
}

const thousands = (count: number): number => Math.round(count / 1000) * 1000;
const multipleOf = (host: Host): number => host.mark / Number(host.cost);

/** What a yearly rate makes of one, added to it so many times a year. */
const grown = (rate: number, times: number, years: number): number =>
  Math.pow(1 + rate / times, times * years);

/** Paid no dividend: the rate is stated as none, since nothing is ever read in place of a missing one. */
const NO_DIVIDEND: Terms = { dividendRate: '0' };

/** One class. Our part of its shares is our part of the company. */
function commonOnly({ cost, mark, equity }: Host): ClassSpec[] {
  const shares = Math.round(Number(cost) / 25);
  return [
    {
      name: 'Common Stock',
      type: SECURITY_TYPE.common,
      terms: { votesPerShare: '1' },
      outstanding: thousands((shares * equity) / mark),
      ours: { shares, cost },
      rights: [
        [
          'Information rights',
          'The company sends audited yearly accounts within 120 days and quarterly accounts within 45 days.',
        ],
        [
          'Tag-along',
          'When the sponsor sells its shares, we may sell the same part of ours at the same price.',
        ],
        [
          'Drag-along',
          'When holders of more than half of the shares sell the company, every holder sells on the same terms.',
        ],
      ],
    },
  ];
}

/** A preferred bought at $10.00 a share, paid once first or two common shares, over common of others. */
function convertiblePreferred({ cost, mark, equity }: Host): ClassSpec[] {
  const shares = Math.round(Number(cost) / 10);
  const preferred = thousands(shares / 0.8);
  return [
    {
      name: 'Series B Preferred',
      type: SECURITY_TYPE.preferred,
      terms: {
        originalIssuePrice: '10',
        seniorityRank: 1,
        preferenceMultiple: '1',
        preferenceBase: 'preference_base.issue_price',
        participation: 'participation.none',
        ...NO_DIVIDEND,
        convertible: true,
        conversionRatioStated: '2',
        antiDilution: 'anti_dilution.weighted_average',
        votesPerShare: '2',
      },
      outstanding: preferred,
      ours: { shares, cost },
      rights: [
        [
          'Board seat',
          'The holders appoint one of the seven directors while they hold a tenth of the shares.',
        ],
        [
          'Protective provision',
          'New debt above $10 million, a class that ranks ahead and a sale of the company need the consent of most of the holders.',
        ],
        [
          'Pre-emptive right',
          'The holders may buy their part of any new issue of shares at its price.',
        ],
      ],
    },
    {
      name: 'Common Stock',
      type: SECURITY_TYPE.common,
      terms: { votesPerShare: '1' },
      // Converted, our shares are our part of the company.
      outstanding: thousands((2 * shares * equity) / mark - 2 * preferred),
    },
  ];
}

/**
 * A preferred whose dividend is added to what it is paid first, an older preferred of others that
 * converts, and common that we bought some of beside the preferred.
 */
function threeClasses({ investment, cost, mark, equity, years }: Host): ClassSpec[] {
  const { entryDate } = investment;
  const growth = grown(0.08, 4, years);
  // Seven tenths of the mark is what the preferred is owed; the common makes the rest.
  const part = Math.min(0.95, (0.7 * mark) / (Number(cost) * growth));
  const senior = Math.round((part * Number(cost)) / 100);
  const owed = senior * 100 * growth;
  const seniorOfAll = Math.ceil(senior / 0.75 / 100) * 100;
  const beside = D(cost).minus(D(String(senior)).times(100));
  const shares = Math.round(Number(beside) / 5);
  /** What a share of common is worth at the reported equity value. */
  const price = (mark - owed) / shares;
  const converted = (equity - (owed / senior) * seniorOfAll) / price;
  const older = Math.max(0.5, Math.floor(price * 2) / 4).toFixed(2);
  return [
    {
      name: 'Senior Preferred',
      type: SECURITY_TYPE.preferred,
      terms: {
        originalIssuePrice: '100',
        seniorityRank: 1,
        preferenceMultiple: '1',
        preferenceBase: 'preference_base.issue_price_and_accrued',
        accruedInPreference: true,
        participation: 'participation.none',
        dividendRate: '0.08',
        dividendCumulative: true,
        dividendForm: 'dividend_form.pik_accrete',
        compounding: 'compounding.quarterly',
        dayCount: 'day_count.thirty_360',
        accrualStartDate: entryDate,
        firstCompoundingDate: containingQuarterEnd(addDays(entryDate, 1)),
        convertible: false,
        votesPerShare: '0',
      },
      outstanding: seniorOfAll,
      ours: { shares: senior, cost: D(String(senior)).times(100).toFixed(2) },
      rights: [
        [
          'Redemption',
          'From the eighth year the holders may ask the company to buy the shares back at what they are owed.',
        ],
        [
          'Protective provision',
          'A dividend on any other class and new debt above four times EBITDA need the consent of most of the holders.',
        ],
      ],
    },
    {
      name: 'Series A Preferred',
      type: SECURITY_TYPE.preferred,
      terms: {
        originalIssuePrice: older,
        seniorityRank: 2,
        preferenceMultiple: '1',
        preferenceBase: 'preference_base.issue_price',
        participation: 'participation.none',
        ...NO_DIVIDEND,
        convertible: true,
        conversionPrice: older,
        antiDilution: 'anti_dilution.none',
        votesPerShare: '1',
      },
      outstanding: thousands(0.3 * converted),
      rights: [
        [
          'Registration rights',
          'When the company lists its shares, the holders may ask for theirs to be listed too.',
        ],
      ],
    },
    {
      name: 'Common Stock',
      type: SECURITY_TYPE.common,
      terms: { votesPerShare: '1' },
      outstanding: thousands(0.7 * converted),
      ours: { shares, cost: beside.toFixed(2) },
      rights: [
        [
          'Tag-along',
          'When the sponsor sells its shares, we may sell the same part of ours at the same price.',
        ],
      ],
    },
  ];
}

/** Notes of a dollar each whose interest is added to them, with warrants to buy common of others. */
function noteAndWarrant(
  { investment, cost, mark, equity, years }: Host,
  asOf: string,
): ClassSpec[] {
  const { entryDate } = investment;
  const growth = grown(0.08, 2, years);
  // About five sixths of the mark is what the notes are owed; the warrants make the rest.
  const face = thousands(Math.min(0.95 * Number(cost), (0.85 * mark) / growth));
  const rest = mark - face * growth;
  // A share the warrants give is worth $8.00 at the reported equity value, and costs $5.00.
  const warrants = Math.round(rest / 3);
  const warrantsOfAll = thousands(warrants / 0.9);
  const notesOfAll = thousands(face / 0.9);
  return [
    {
      name: 'Loan Notes',
      type: SECURITY_TYPE.loanNote,
      terms: {
        originalIssuePrice: '1',
        seniorityRank: 1,
        preferenceMultiple: '1',
        preferenceBase: 'preference_base.issue_price_and_accrued',
        dividendRate: '0.08',
        dividendCumulative: true,
        dividendForm: 'dividend_form.pik_accrete',
        compounding: 'compounding.semiannual',
        dayCount: 'day_count.actual_365',
        accrualStartDate: entryDate,
        firstCompoundingDate: addMonths(entryDate, 6),
        maturityDate: addMonths(entryDate, 60),
      },
      outstanding: notesOfAll,
      ours: { shares: face, cost: D(String(face)).toFixed(2) },
      rights: [
        [
          'Other right',
          'The company may repay the notes early at their face amount with the interest to that day.',
        ],
        [
          'Information rights',
          'The company sends a covenant certificate with its quarterly accounts within 45 days.',
        ],
      ],
      amended: {
        from: addDays(containingQuarterEnd(addMonths(asOf, -3)), 1),
        terms: { maturityDate: addMonths(entryDate, 72) },
        reason: 'The holders agreed to repay a year later, in the second amendment to the notes.',
      },
    },
    {
      name: 'Warrants',
      type: SECURITY_TYPE.warrant,
      terms: { exercisePrice: '5', expiryDate: addMonths(entryDate, 120) },
      outstanding: warrantsOfAll,
      ours: {
        shares: warrants,
        cost: D(cost)
          .minus(D(String(face)))
          .toFixed(2),
      },
    },
    {
      name: 'Common Stock',
      type: SECURITY_TYPE.common,
      terms: { votesPerShare: '1' },
      outstanding: thousands((equity - notesOfAll * growth - warrantsOfAll * 3) / 8),
    },
  ];
}

/** Which position each company's classes are given to: the lowest by `order` among those that fit. */
const COMPANIES: readonly {
  scenario: SecuritiesScenario;
  fits: (host: Host) => boolean;
  order: (host: Host) => number;
  classes: (host: Host, asOf: string) => ClassSpec[];
}[] = [
  {
    // Interest runs up over the years, so the notes go to the position held the shortest.
    scenario: 'securities_note_and_warrant',
    fits: (host) => multipleOf(host) >= 1.05,
    order: (host) => host.years,
    classes: noteAndWarrant,
  },
  {
    // Worth more converted than paid first, so what converts is worth well over its cost.
    scenario: 'securities_convertible_preferred',
    fits: (host) => multipleOf(host) >= 1.1,
    order: (host) => -multipleOf(host),
    classes: convertiblePreferred,
  },
  {
    scenario: 'securities_three_classes',
    fits: () => true,
    order: (host) => -host.years,
    classes: threeClasses,
  },
  {
    scenario: 'securities_common_only',
    fits: () => true,
    order: () => 0,
    classes: commonOnly,
  },
];

/** The positions still held that no wall is around, bought at once, with a mark beside a reported quarter. */
function hostsOf(base: SecuritiesBase): Host[] {
  const { asOf } = base;
  const walled = new Set(base.walls.flatMap((wall) => wall.records.map((r) => r.entityId)));
  const latest = <T extends { periodEnd: string }>(rows: readonly T[]): T | undefined =>
    rows
      .filter((row) => row.periodEnd <= asOf)
      .sort((a, b) => compareIso(b.periodEnd, a.periodEnd))[0];
  return base.investments
    .flatMap((investment): Host[] => {
      const { id, entryDate } = investment;
      if (!QUARTERLY_REPORTING_DEAL_TYPES.includes(investment.dealType)) return [];
      if (investment.exitDate !== null || walled.has(id)) return [];
      const quarter = latest(
        base.quarterlyPerformance.filter(
          (q) =>
            q.investmentId === id && !q.isEntrySnapshot && q.status === 'record_status.approved',
        ),
      );
      const mark = latest(
        base.valuations.filter((v) => v.investmentId === id && v.state === 'Locked'),
      );
      const [paid, ...more] = base.cashFlows.filter(
        (f) => f.investmentId === id && f.flowType === 'flow_type.contribution',
      );
      if (paid?.flowDate !== entryDate || more.length > 0) return [];
      if (mark === undefined || mark.periodEnd !== quarter?.periodEnd) return [];
      if (quarter.ev === null || quarter.netDebt === null) return [];
      const host: Host = {
        investment,
        cost: D(paid.amount).negated().toFixed(2),
        mark: Number(mark.fairValue),
        equity: Number(quarter.ev) - Number(quarter.netDebt),
        years: daysBetween(entryDate, asOf) / 365.25,
      };
      const part = host.mark / host.equity;
      return host.years >= 0.5 && part >= SECURITIES_PART.min && part <= SECURITIES_PART.max
        ? [host]
        : [];
    })
    .sort((a, b) => (a.investment.investmentNumber < b.investment.investmentNumber ? -1 : 1));
}

/**
 * Gives four companies their classes and tags the positions. One that carries a scenario of its
 * own is taken only when no other fits, so a deliberate defect is not read beside a class. A
 * scenario that no position can carry is left out, and the dataset check reports it missing.
 */
export function generateSecurities(
  base: SecuritiesBase,
  deps: SecuritiesDeps,
): GeneratedSecurities {
  const { asOf } = base;
  const rng = new Rng(deps.seed ^ SECURITIES_STREAM);
  const personOf = (externalId: string): string | undefined =>
    base.users.find((u) => u.externalId === externalId)?.id;
  const loadedBy = personOf('deal.one');
  const approvedBy = personOf('ops.one');
  const none: GeneratedSecurities = {
    intakeFiles: [],
    securityClasses: [],
    classListStatements: [],
  };
  if (loadedBy === undefined || approvedBy === undefined) return none;

  const hosts = hostsOf(base);
  const taken = new Set<Host>();
  const chosen = COMPANIES.flatMap(({ scenario, fits, order, classes }) => {
    const [host] = hosts
      .filter((h) => !taken.has(h) && fits(h))
      .sort(
        (a, b) =>
          Number(a.investment.scenarioTags.length > 0) -
            Number(b.investment.scenarioTags.length > 0) || order(a) - order(b),
      );
    if (host === undefined) return [];
    taken.add(host);
    deps.tag(scenario, host.investment.id);
    return [{ host, classes: classes(host, asOf) }];
  });
  if (chosen.length === 0) return none;

  const companyNames = new Map(base.portfolioCompanies.map((c) => [c.id, c.name]));
  const vehicleNames = new Map(base.vehicles.map((v) => [v.id, v.name]));

  /** A file or a form of the book, received and approved on one day. */
  const receive = (
    source: IntakeFileRow['source'],
    fileName: string,
    day: string,
    by: string,
  ): IntakeFileRow => ({
    id: rng.uuid(),
    source,
    fileName,
    contentHash: '',
    receivedBy: by,
    receivedAt: `${day}T14:10:00Z`,
    approvedBy,
    approvedAt: `${day}T14:35:00Z`,
    rows: [],
  });
  const workbook = receive('book', SECURITIES_FILE_NAME, addDays(asOf, -25), loadedBy);
  const form = receive(
    'entry',
    `${BOOK_KIND_SPECS.security.label} form`,
    addDays(asOf, -10),
    approvedBy,
  );

  /** Adds a row to a file and answers with where the record it became says it came from. */
  const take = (
    file: IntakeFileRow,
    kind: 'security' | 'security_right',
    host: Host,
    what: string,
    targetId: string,
    given: Readonly<Record<string, string>>,
    reason: string | null = null,
  ): From => {
    const { id, investmentNumber, portfolioCompanyId, vehicleId } = host.investment;
    const company = companyNames.get(portfolioCompanyId) ?? '';
    const vehicle = vehicleNames.get(vehicleId) ?? '';
    const isForm = file.source === 'entry';
    const sheet = isForm ? file.fileName : BOOK_KIND_SPECS[kind].plural;
    const row = isForm ? 1 : FIRST_ROW + file.rows.filter((r) => r.payload.sheet === sheet).length;
    const values = { investmentNumber, company, vehicle, ...given };
    const title = `${company} in ${vehicle}, ${what}`;
    const staged = {
      id: rng.uuid(),
      rowNo: file.rows.length + 1,
      naturalKey: `${kind}: ${title}`,
      targetEntity: kind === 'security' ? 'mon.security_class_version' : 'mon.security_right',
      targetId,
      // What the book keeps of a row it read, linked and compared (apps/api/src/book/staged.ts).
      payload: {
        kind,
        sheet,
        row,
        recordId: null,
        given: Object.keys(values),
        title,
        values,
        cells: {},
        links: [],
        effect: 'new',
        needsApprover: false,
        names: [],
        read: [],
        about: [{ entity: 'investment', id }],
      },
      decision: reason,
    };
    file.rows.push(staged);
    return {
      intakeRowId: staged.id,
      sourceNote: isForm
        ? `Entered in the ${file.fileName}`
        : `${file.fileName}, row ${String(row)} of ${sheet}`,
    };
  };

  /** The terms as the sheet writes them, by its fields. */
  const asTyped = (terms: Terms): Record<string, string> =>
    Object.fromEntries(
      Object.entries(SECURITY_TERM_OF).flatMap(([field, term]) => {
        const value = term === 'note' ? undefined : terms[term];
        return value === undefined || value === null ? [] : [[field, String(value)]];
      }),
    );

  const securityClasses: SecurityClassRow[] = [];
  const classListStatements: ClassListRow[] = [];
  for (const { host, classes } of chosen) {
    const { id: investmentId, portfolioCompanyId, entryDate } = host.investment;
    const ofPosition = classes.map((spec): SecurityClassRow => {
      const { name, type, terms, ours, amended } = spec;
      const named = { securityClass: name, securityType: type };
      const versionId = rng.uuid();
      const first = {
        id: versionId,
        effectiveFrom: entryDate,
        terms,
        revisionReason: null,
        ...take(workbook, 'security', host, `${name}, ${dateWords(entryDate)}`, versionId, {
          ...named,
          termsFrom: entryDate,
          ...(ours === undefined
            ? {}
            : {
                sharesHeld: String(ours.shares),
                cost: ours.cost,
                costPerShare: D(ours.cost).div(ours.shares).toFixed(4),
              }),
          ...asTyped(terms),
          sharesOutstanding: String(spec.outstanding),
          currency: 'USD',
        }),
      };
      const amendedId = rng.uuid();
      return {
        id: rng.uuid(),
        investmentId,
        portfolioCompanyId,
        shortName: name,
        securityType: type,
        versions: [
          first,
          ...(amended === undefined
            ? []
            : [
                {
                  id: amendedId,
                  effectiveFrom: amended.from,
                  terms: amended.terms,
                  revisionReason: amended.reason,
                  ...take(
                    form,
                    'security',
                    host,
                    `${name}, ${dateWords(amended.from)}`,
                    amendedId,
                    { ...named, termsFrom: amended.from, ...asTyped(amended.terms) },
                    amended.reason,
                  ),
                },
              ]),
        ],
        holding:
          ours === undefined
            ? null
            : { id: rng.uuid(), shares: String(ours.shares), cost: ours.cost },
        count: { id: rng.uuid(), lineId: rng.uuid(), outstanding: String(spec.outstanding) },
        rights: (spec.rights ?? []).map(([right, summary]) => {
          const id = rng.uuid();
          const rightType = RIGHTS[right];
          return {
            id,
            rightType,
            summary,
            affectsWaterfall: false,
            ...take(workbook, 'security_right', host, `${name}, ${right}`, id, {
              securityClass: name,
              rightType,
              summary,
              affectsWaterfall: 'false',
            }),
          };
        }),
      };
    });
    securityClasses.push(...ofPosition);
    classListStatements.push({
      id: rng.uuid(),
      investmentId,
      portfolioCompanyId,
      classIds: ofPosition.map((cls) => cls.id),
      statedBy: approvedBy,
      statedAt: `${addDays(asOf, -25)}T15:05:00Z`,
    });
  }
  const intakeFiles = [workbook, form].filter((file) => file.rows.length > 0);
  for (const file of intakeFiles)
    file.contentHash = createHash('sha256').update(JSON.stringify(file.rows), 'utf8').digest('hex');
  return { intakeFiles, securityClasses, classListStatements };
}
