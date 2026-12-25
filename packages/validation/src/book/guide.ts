import type { BookKind } from '@pb/contracts';
import type { BookField, BookFieldType } from './kinds.js';

/*
 * What every column of the entry workbook is, in one line, with an example of how it is written
 * (decision 0041, D23). kinds.ts puts these words on the fields of the registry, and from there
 * they stand in the field guide of the workbook and at the foot of a form. Every name in an
 * example is made up.
 *
 * The workbook a team was given on 2026-12-22 also has columns and sheets that no field and no kind
 * stands for yet. They are listed here until one does: a field with the heading of a later column
 * takes its place by itself, and so does a kind with the name of a later sheet.
 */

/** By field: what it is, and an example. The first value of its list is the example of a field that has one. */
type FieldTexts = Readonly<Record<string, readonly [means: string, example?: string]>>;

export const FIELD_TEXTS: Readonly<Partial<Record<BookKind, FieldTexts>>> = {
  vehicle: {
    vehicle: ['The name of one of our own funds or accounts.', 'Example Co-Invest Fund I'],
    vehicleType: ['What sort of vehicle it is.'],
    vintage: ['The year it started investing.', '2021'],
    currency: ['The currency it keeps its books in.', 'USD'],
    finalCloseDate: ['The date of its final close. Empty while it is still open.', '2022-03-31'],
  },
  client: {
    client: ['An investor in one of our vehicles.', 'Example Pension Plan'],
  },
  sponsor: {
    sponsor: [
      'A private equity manager (GP) we invest with or are looking at.',
      'Example Pine Partners',
    ],
    tier: ['How close the relationship is, in your own judgment.'],
    geography: ['Where its head office is.'],
    description: ['One or two sentences.', 'Mid-market buyouts in software and healthcare.'],
  },
  fund: {
    fund: ["One of a sponsor's funds, by its full name.", 'Example Pine Partners V'],
    sponsor: ['The manager of the fund.', 'Example Pine Partners'],
    vintage: ["The fund's vintage year.", '2020'],
    strategy: ['What the fund does.'],
    sizeTarget: ['The size it set out to raise.', '2500000000'],
    sizeHardCap: ['The most it may raise.', '3000000000'],
    sizeFinal: ['The size at its final close.', '2850000000'],
    currency: ['The currency of the three sizes.', 'USD'],
    nextRaise: ['When its manager should be in the market again.', '2027-06-30'],
    investedShare: ['How much of the fund is invested.', '72%'],
    investedAsOf: ['The day that share is of.', '2026-09-30'],
    decidedBy: ['Who decided on this fund here.', 'Sam Example and Alex Example'],
    wantedToSee: ['What they wanted to see before the next one.', 'Two exits above cost'],
  },
  company: {
    company: ['A company we hold, directly or through a fund.', 'Example Cedar Holdings'],
    sector: ["The company's sector."],
    geography: ['Where the company is run from.'],
    description: ['What it does, in one or two sentences.', 'Scheduling software for clinics.'],
    alsoKnownAs: [
      'Another name the files use for it, such as its legal or project name.',
      'Cedar Topco LLC',
    ],
  },
  client_commitment: {
    client: ['The investor.', 'Example Pension Plan'],
    vehicle: ['The vehicle it committed to.', 'Example Co-Invest Fund I'],
    committed: ['What the client committed.', '50000000'],
    currency: ['The currency of the commitment.', 'USD'],
    commitmentDate: ['The date it was signed.', '2021-02-15'],
    closingNumber: ['Which closing of the vehicle it came in at: 1 for the first.', '1'],
    ownership: [
      "The client's share of the vehicle. Leave it empty until the final close.",
      '12.5%',
    ],
  },
  commitment: {
    vehicle: ['The vehicle of ours that made the commitment.', 'Example Primary Program'],
    fund: ["The sponsor's fund it committed to.", 'Example Pine Partners V'],
    sponsor: ['The manager of the fund.', 'Example Pine Partners'],
    client: ['Only when the commitment belongs to one client and not to the whole vehicle.'],
    committed: ['Our commitment to the fund.', '40000000'],
    currency: ['The currency of every amount in the row.', 'USD'],
    commitmentDate: ['The date we signed.', '2020-06-30'],
    vintage: ["The fund's vintage year.", '2020'],
    strategy: ['What the fund does.'],
    asOf: [
      'The date of the figures to the right. Needed as soon as one of them is given.',
      '2026-09-30',
    ],
    paidIn: ['Everything we paid into the fund up to that date.', '31500000'],
    distributions: ['Everything the fund paid us up to that date.', '9250000'],
    recallable: ['The part of those distributions the manager may call again.', '1200000'],
    unfunded: ['What the manager can still call.', '9700000'],
    value: ['Our capital account (NAV) at that date.', '36800000'],
    statedMultiple: ['The multiple the source states. The portal works out its own.', '1.46'],
    statedIrr: ['The IRR the source states. The portal works out its own.', '14.2%'],
    note: ['Where the row comes from: file, sheet, row.', 'Fund tracker.xlsx, Commitments, row 14'],
  },
  holding: {
    investmentNumber: [
      'Your own number or code for the investment, the same on every sheet. Leave it empty when you have none: the portal gives one.',
      'CI-014',
    ],
    company: ['The company we invested in.', 'Example Cedar Holdings'],
    vehicle: [
      'The vehicle of ours that holds it. A company held by two vehicles is two rows.',
      'Example Co-Invest Fund I',
    ],
    sponsor: ['The manager (GP) that leads the investment.', 'Example Pine Partners'],
    fund: ["The manager's fund we invested beside, when there is one.", 'Example Pine Partners V'],
    dealType: ['What sort of investment it is.'],
    entryDate: ['The date we first invested.', '2021-05-14'],
    exitDate: ['The date we were fully out. Empty while we still hold it.'],
    sector: ["The company's sector."],
    geography: ['Where the company is run from.'],
    currency: ['The currency of every amount in the row.', 'USD'],
    asOf: ['The date of the figures in the row, normally the latest quarter end.', '2026-09-30'],
    committed: ['What we committed to the investment.', '15000000'],
    cost: ['What is still invested at that date, at cost.', '12500000'],
    paidIn: ['Everything paid in since the start.', '14000000'],
    distributions: ['Everything received since the start.', '3200000'],
    unfunded: ['What can still be called.', '1000000'],
    value: [
      'What our stake is worth at that date (fair value, NAV). 0 once it is sold.',
      '21750000',
    ],
    ownership: ['Our share of the company.', '4.2%'],
    statedMultiple: ['The multiple the source states. The portal works out its own.', '1.78'],
    statedIrr: ['The IRR the source states. The portal works out its own.', '17.5%'],
    note: ['Where the row comes from: file, sheet, row.', 'Holdings Q3.xlsx, Summary, row 9'],
  },
  fund_holding: {
    fund: ["The sponsor's fund.", 'Example Pine Partners V'],
    company: ['A company the fund holds.', 'Example Birch Systems'],
    sponsor: ['The manager of the fund.', 'Example Pine Partners'],
    sector: ["The company's sector."],
    geography: ['Where the company is run from.'],
  },
  cash_flow: {
    date: ['The day the money moved.', '2024-03-15'],
    investmentNumber: ['Your own number for the investment, when it has one.', 'CI-014'],
    company: ['The company, for a direct investment.', 'Example Cedar Holdings'],
    fund: [
      "The sponsor's fund, for a fund commitment. Then leave Company empty.",
      'Example Pine Partners V',
    ],
    vehicle: ['The vehicle of ours that paid or received it.', 'Example Co-Invest Fund I'],
    client: ["Only when the money belongs to one client's own commitment."],
    flowType: [
      'Contribution: we paid in. Distribution: we received. Recallable distribution: we received it and it may be called again. Fee or Expense: paid on top of a contribution.',
      'Contribution',
    ],
    amount: ['The amount. The type says which way it went, so it needs no sign.', '2500000'],
    contribution: ['What we paid in, in a file with a column for each type.', '2500000'],
    distribution: ['What we received, in a file with a column for each type.', '800000'],
    recallable: [
      'What we received and may be called again, in a file with a column for each type.',
      '250000',
    ],
    fee: ['A fee paid on top of a contribution, in a file with a column for each type.', '45000'],
    expense: [
      'An expense paid on top of a contribution, in a file with a column for each type.',
      '12000',
    ],
    currency: ['The currency of the amount.', 'USD'],
    note: [
      'Where the row comes from, or what the payment was for.',
      'Call 3. Cash flows.xlsx, row 212',
    ],
  },
  mark: {
    investmentNumber: ['Your own number for the investment, when it has one.', 'CI-014'],
    company: ['The company, for a direct investment.', 'Example Cedar Holdings'],
    fund: [
      "The sponsor's fund, for a fund commitment. Then leave Company empty.",
      'Example Pine Partners V',
    ],
    vehicle: ['The vehicle of ours that holds it.', 'Example Co-Invest Fund I'],
    asOf: ['The date of the value, normally a quarter end.', '2026-06-30'],
    value: ['What our stake was worth on that date.', '20900000'],
    currency: ['The currency of the value.', 'USD'],
    method: ['How it was valued.'],
    note: ['Where the row comes from.', 'Valuation log.xlsx, Q2, row 9'],
  },
  statement: {
    investmentNumber: ['Your own number for the investment, when it has one.'],
    fund: ["The sponsor's fund the statement is from.", 'Example Pine Partners V'],
    company: ['The company, when the statement is for a single-company vehicle.'],
    vehicle: ['The vehicle of ours the account belongs to.', 'Example Primary Program'],
    client: ['Only when the account belongs to one client.'],
    asOf: ['The last day of the period.', '2026-06-30'],
    periodStart: ['The first day of the period.', '2026-04-01'],
    currency: ['The currency of the statement.', 'USD'],
    opening: ['Our account at the start of the period.', '35100000'],
    contributionsInPeriod: ['Paid in during the period.', '1500000'],
    distributionsInPeriod: ['Received during the period.', '800000'],
    feesInPeriod: ['Fees and expenses charged in the period.', '120000'],
    gainInPeriod: ['Net gain in the period, negative for a loss.', '1120000'],
    value: ['Our account at the end of the period.', '36800000'],
    committed: ['Our commitment, as the statement gives it.', '40000000'],
    paidIn: ['Paid in since the start.', '31500000'],
    distributions: ['Received since the start.', '9250000'],
    recallable: ['The part of those distributions that may be called again.', '1200000'],
    unfunded: ['What can still be called.', '9700000'],
    statedMultiple: ['The multiple the statement gives.', '1.46'],
    statedIrr: ['The IRR the statement gives.', '14.2%'],
    note: ['Where the row comes from: file and page.', 'Q2 statement.pdf, page 2'],
  },
  quarter: {
    investmentNumber: ['Your own number for the investment, when it has one.', 'CI-014'],
    company: ['The company.', 'Example Cedar Holdings'],
    vehicle: ['Leave it empty to record the quarter for every vehicle that holds the company.'],
    periodEnd: ['The last day of the calendar quarter.', '2026-09-30'],
    revenueLtm: [
      'Revenue of the twelve months ending that day, not of the quarter alone.',
      '84200000',
    ],
    ebitdaLtm: ['EBITDA of the twelve months ending that day.', '19600000'],
    ev: ['Enterprise value that day.', '245000000'],
    netDebt: ['Debt less cash that day. Negative when cash is larger.', '71000000'],
    cash: ['Cash that day.', '9000000'],
    totalEquity: ['The value of all the equity, not only ours.', '174000000'],
    currency: ["The currency of the company's figures.", 'USD'],
    commentary: [
      "What happened in the quarter, in the source's words.",
      'Two add-ons closed; margin up on pricing.',
    ],
    atEntry: [
      "Yes on one row for each holding: the company's figures when we invested. The value creation page starts from it.",
      'Yes',
    ],
  },
  notice: {
    noticeType: ['What the notice is.'],
    investmentNumber: ['Your own number for the investment, when it has one.'],
    fund: ["The sponsor's fund that sent it.", 'Example Pine Partners V'],
    company: ['The company, when it is about a direct investment.'],
    vehicle: ['The vehicle of ours it was sent to.', 'Example Primary Program'],
    issueDate: ['The date on the notice.', '2026-12-01'],
    dueDate: ['The day the money is due.', '2026-12-15'],
    amount: ['The amount called or paid.', '1750000'],
    currency: ['The currency of the amount.', 'USD'],
    note: ['Where the row comes from.', 'Notice of Dec 1, page 1'],
  },
  contact: {
    fullName: ['A person at a sponsor.', 'Sam Example'],
    sponsor: ['The manager they work for.', 'Example Pine Partners'],
    email: ['Their work email.', 'sam@example.com'],
    title: ['Their job title.', 'Partner'],
  },
  deal: {
    name: ['What you call the deal.', 'Project Example'],
    company: ['The company, once it is known.', 'Example Maple Labs'],
    sponsor: ['The manager that brought it.', 'Example Pine Partners'],
    fund: ["The manager's fund that invests, when known.", 'Example Pine Partners V'],
    dealType: ['What sort of investment it would be.'],
    sector: ["The company's sector."],
    geography: ['Where the company is run from.'],
    receivedDate: ['The day it reached us.', '2026-11-03'],
    targetCommitment: ['What we would invest.', '20000000'],
    currency: ['The currency of the amount.', 'USD'],
    source: ['How it reached us.', 'Sponsor call'],
    note: ['Anything a reader should know.', 'Second call on 2026-11-20.'],
    answerBy: ['The day the sponsor wants to hear from us.', '2026-12-18'],
    expectedClose: ['When it should close, as near as anybody knows.', '2027-03-31'],
    nextStep: ['What happens next, in a few words.', 'Call the sponsor about the terms'],
    owner: ['Who leads it: a member of this portal, by the name it shows.', 'Sam Example'],
    parkedUntil: ['The day to look at it again. Until then nothing is asked of it.', '2027-01-15'],
    strategy: ['What sort of deal it is.'],
    roundSize: ['The whole round, or the whole fund.', '250000000'],
    offeredAmount: ['How much of it we may take.', '25000000'],
    offeredFee: ['The management fee each year. 0 when there is none.', '1%'],
    offeredCarry: ["The manager's share of our profit. 0 when there is none.", '10%'],
    offeredCostShare: ["Our part of the deal's costs.", '8%'],
    termsFrom: ['Where the terms stand, with its date.', 'Letter of 2026-11-12'],
    previousFund: [
      "For a new fund: the same manager's fund before this one.",
      'Example Pine Partners IV',
    ],
    outcome: ['Only for a deal that is over: whether we took it or passed.'],
    decidedOn: ['The day it was decided.', '2026-10-09'],
    passReason: ['Why it was passed: the nearest reason of the list.'],
    askedAmount: ['How much of it we asked for.', '25000000'],
    receivedAmount: ['How much of it we were given.', '15000000'],
  },
  restricted_name: {
    name: ['A company, a manager or a fund, as a deal would name it.', 'Example Birch Mills'],
    reason: ['Why it is restricted.', 'We hold its bonds'],
    startsOn: ['The first day it holds. Empty when it always did.', '2026-02-01'],
    endsOn: ['The last day it holds. Empty while there is none.', '2026-12-31'],
  },
  security: {
    statedAmount: [
      'The amount for each share that the preference is on, when the documents state one.',
      '10.00',
    ],
    accruedInPreference: ['Whether dividends that built up are paid with the preference.', 'Yes'],
    capCounts: ['What is counted towards the cap.'],
    formUnlessChosen: ['How the dividend is paid when nobody chooses.'],
    dayCount: ['How the days of a period are counted.'],
    firstCompounding: ['The first day on which what built up is added.', '2026-12-31'],
    convertsInto: ['The class it becomes, or that a warrant or an option buys.', 'Common A'],
  },
};

/** A column of the workbook that no field takes yet. */
export interface LaterColumn extends Pick<BookField, 'label' | 'required' | 'domain' | 'example'> {
  type: BookFieldType | 'number';
  means: string;
}

export const LATER_COLUMNS: Readonly<Partial<Record<BookKind, readonly LaterColumn[]>>> = {
  vehicle: [
    {
      label: 'Investment period end',
      type: 'date',
      means: 'The last day it can make new investments.',
      example: '2026-03-31',
    },
    {
      label: 'Term end',
      type: 'date',
      means: 'The day the vehicle ends, without extensions.',
      example: '2031-03-31',
    },
  ],
  fund: [
    {
      label: 'Management fee',
      type: 'percent',
      means: "The yearly fee, as the fund's documents state it.",
      example: '1.75%',
    },
    {
      label: 'Carried interest',
      type: 'percent',
      means: "The manager's share of the profit.",
      example: '20%',
    },
    {
      label: 'Preferred return',
      type: 'percent',
      means: 'The yearly return investors get before carried interest.',
      example: '8%',
    },
    {
      label: 'Investment period end',
      type: 'date',
      means: 'The last day the fund can make new investments.',
      example: '2026-06-30',
    },
    {
      label: 'Term end',
      type: 'date',
      means: 'The day the fund ends, without extensions.',
      example: '2030-06-30',
    },
  ],
  company: [
    {
      label: 'Head office city',
      type: 'text',
      means: 'For the map of the portfolio.',
      example: 'Austin',
    },
    {
      label: 'Head office country',
      type: 'text',
      means: 'For the map of the portfolio.',
      example: 'United States',
    },
  ],
  fund_holding: [
    {
      label: 'As of',
      type: 'date',
      means: 'The date of the figures to the right.',
      example: '2026-06-30',
    },
    {
      label: "Fund's cost",
      type: 'amount',
      means: 'What the whole fund invested in the company.',
      example: '120000000',
    },
    {
      label: "Fund's value",
      type: 'signed',
      means: "What the whole fund's stake is worth.",
      example: '185000000',
    },
    {
      label: "Fund's ownership",
      type: 'percent',
      means: "The fund's share of the company.",
      example: '62%',
    },
    {
      label: 'Currency',
      type: 'currency',
      means: 'The currency of the two amounts.',
      example: 'USD',
    },
  ],
  deal: [
    { label: 'Stage', type: 'term', domain: 'deal_stage', means: 'Where the deal stands today.' },
  ],
};

/** A sheet of the workbook that no kind of record stands for yet. */
export interface LaterSheet {
  name: string;
  /** What one row says, in one sentence. */
  says: string;
  columns: readonly LaterColumn[];
}
const INVESTMENT: readonly LaterColumn[] = [
  {
    label: 'Investment number',
    type: 'text',
    means: 'Your own number for the investment, when it has one.',
    example: 'CI-014',
  },
  {
    label: 'Company',
    type: 'name',
    required: true,
    means: 'The company.',
    example: 'Example Cedar Holdings',
  },
  {
    label: 'Vehicle',
    type: 'name',
    means: 'The vehicle of ours that holds it.',
    example: 'Example Co-Invest Fund I',
  },
];

export const LATER_SHEETS: readonly LaterSheet[] = [
  {
    name: 'Base cases',
    says: 'What the sponsor planned for one investment when we made it, up to the planned exit.',
    columns: [
      ...INVESTMENT,
      {
        label: 'Case date',
        type: 'date',
        required: true,
        means: 'The date the case was made.',
        example: '2021-05-14',
      },
      {
        label: 'Planned exit',
        type: 'date',
        required: true,
        means: 'The exit date in the case.',
        example: '2026-05-31',
      },
      {
        label: 'Exit multiple',
        type: 'multiple',
        required: true,
        means: 'Enterprise value over EBITDA at the planned exit.',
        example: '12.5',
      },
      {
        label: 'Gross multiple',
        type: 'multiple',
        required: true,
        means: 'The multiple of our money in the case, before fees.',
        example: '2.4',
      },
      {
        label: 'Gross IRR',
        type: 'percent',
        required: true,
        means: 'The IRR in the case, before fees.',
        example: '19%',
      },
      { label: 'Currency', type: 'currency', means: 'The currency of the case.', example: 'USD' },
      {
        label: 'Note',
        type: 'text',
        means: 'Where the case is kept.',
        example: 'IC memo, page 18',
      },
    ],
  },
  {
    name: 'Base case years',
    says: 'One date of a base case: what the company was planned to earn and owe by then.',
    columns: [
      ...INVESTMENT,
      {
        label: 'Case date',
        type: 'date',
        required: true,
        means: 'The date of the case it belongs to.',
        example: '2021-05-14',
      },
      {
        label: 'Period end',
        type: 'date',
        required: true,
        means: 'The date the plan is for, normally a year end.',
        example: '2024-12-31',
      },
      {
        label: 'Revenue, last twelve months',
        type: 'amount',
        means: 'Planned revenue of the twelve months ending that day.',
        example: '78000000',
      },
      {
        label: 'EBITDA, last twelve months',
        type: 'signed',
        means: 'Planned EBITDA of the twelve months ending that day.',
        example: '17500000',
      },
      {
        label: 'Net debt',
        type: 'signed',
        means: 'Planned debt less cash that day.',
        example: '64000000',
      },
      { label: 'Currency', type: 'currency', means: 'The currency of the plan.', example: 'USD' },
    ],
  },
  {
    name: 'Commitment plan',
    says: 'How much a vehicle plans to commit to funds of one vintage year.',
    columns: [
      {
        label: 'Vehicle',
        type: 'name',
        required: true,
        means: 'The vehicle of ours.',
        example: 'Example Primary Program',
      },
      { label: 'Year', type: 'year', required: true, means: 'The vintage year.', example: '2027' },
      {
        label: 'Planned commitments',
        type: 'amount',
        required: true,
        means: 'The plan for that year. 0 when nothing is planned.',
        example: '50000000',
      },
      { label: 'Currency', type: 'currency', means: 'The currency of the plan.', example: 'USD' },
    ],
  },
  {
    name: 'Exchange rates',
    says: 'What one unit of a currency was worth in US dollars on a day. Only for holdings in other currencies.',
    columns: [
      {
        label: 'Date',
        type: 'date',
        required: true,
        means: 'The day of the rate, normally a quarter end.',
        example: '2026-09-30',
      },
      {
        label: 'Currency',
        type: 'currency',
        required: true,
        means: 'The other currency.',
        example: 'EUR',
      },
      {
        label: 'US dollars for one unit',
        type: 'multiple',
        required: true,
        means: 'The rate.',
        example: '1.0832',
      },
      { label: 'Note', type: 'text', means: 'Whose rate it is.', example: 'Custodian, Sep 30' },
    ],
  },
  {
    name: 'Securities',
    says: 'One class of shares or notes of a company we hold directly, with its terms and what we have of it.',
    columns: [
      ...INVESTMENT,
      {
        label: 'Class',
        type: 'text',
        required: true,
        means: 'The name of the class.',
        example: 'Series B Preferred',
      },
      {
        label: 'Type',
        type: 'term',
        domain: 'security_type',
        required: true,
        means: 'What sort of security it is.',
      },
      {
        label: 'Terms from',
        type: 'date',
        means: 'The date these terms took effect.',
        example: '2021-05-14',
      },
      { label: 'Shares held', type: 'number', means: 'How many we hold.', example: '1250000' },
      {
        label: 'Cost',
        type: 'amount',
        means: 'What we paid for them in total.',
        example: '12500000',
      },
      {
        label: 'Cost per share',
        type: 'number',
        means: 'What we paid for each.',
        example: '10.00',
      },
      {
        label: 'Issue price',
        type: 'number',
        means: 'What the company sold each share for.',
        example: '10.00',
      },
      {
        label: 'Rank in a sale',
        type: 'count',
        means: '1 is paid first. Classes paid side by side share a number.',
        example: '1',
      },
      {
        label: 'Liquidation preference',
        type: 'multiple',
        means: 'How many times its base the class gets back first: 1 for 1x.',
        example: '1',
      },
      {
        label: 'Preference on',
        type: 'term',
        domain: 'preference_base',
        means: 'What the preference multiplies.',
      },
      {
        label: 'Participation',
        type: 'term',
        domain: 'participation',
        means: 'Whether it also shares what is left after its preference.',
      },
      {
        label: 'Participation cap',
        type: 'multiple',
        means: 'The cap, as a multiple of the issue price.',
      },
      {
        label: 'Dividend or interest rate',
        type: 'percent',
        means: 'The yearly rate.',
        example: '8%',
      },
      {
        label: 'Cumulative',
        type: 'flag',
        means: 'Whether unpaid dividends carry forward.',
        example: 'Yes',
      },
      {
        label: 'Dividend form',
        type: 'term',
        domain: 'dividend_form',
        means:
          'How dividends or interest are paid. PIK is Accrues to the preference or Paid in shares.',
      },
      {
        label: 'Compounding',
        type: 'term',
        domain: 'compounding',
        means: 'How often unpaid amounts start to earn the rate.',
      },
      {
        label: 'Accrues from',
        type: 'date',
        means:
          'The date dividends start to build up. For one that is paid in cash, the last day it was paid up to.',
        example: '2021-05-14',
      },
      {
        label: 'Convertible',
        type: 'flag',
        means: 'Whether the holder may convert.',
        example: 'Yes',
      },
      {
        label: 'Conversion price',
        type: 'number',
        means: 'The price for each common share on conversion. Give this or the ratio, not both.',
      },
      {
        label: 'Conversion ratio',
        type: 'number',
        means: 'Common shares for one share: 2 for 2:1.',
        example: '2',
      },
      {
        label: 'Accrued on conversion',
        type: 'term',
        domain: 'accrued_on_conversion',
        means: 'What happens to unpaid dividends when the class converts.',
      },
      {
        label: 'Anti-dilution',
        type: 'term',
        domain: 'anti_dilution',
        means: 'What a later, cheaper issue does to the conversion price.',
      },
      { label: 'Exercise price', type: 'number', means: 'For an option or a warrant.' },
      { label: 'Expiry', type: 'date', means: 'For an option or a warrant.' },
      { label: 'Maturity', type: 'date', means: 'For a note.' },
      { label: 'Votes per share', type: 'number', means: '0 when it does not vote.', example: '1' },
      {
        label: 'Shares outstanding',
        type: 'number',
        means: 'All shares of the class, not only ours.',
        example: '30000000',
      },
      { label: 'Currency', type: 'currency', means: 'The currency of the prices.', example: 'USD' },
      {
        label: 'Note',
        type: 'text',
        means: 'The document and page.',
        example: 'Articles, section 4.2, page 11',
      },
    ],
  },
  {
    name: 'Security rights',
    says: 'One right that comes with a class of shares, in plain words.',
    columns: [
      ...INVESTMENT,
      {
        label: 'Class',
        type: 'text',
        required: true,
        means: 'The class, named as on the Securities sheet.',
        example: 'Series B Preferred',
      },
      {
        label: 'Right',
        type: 'term',
        domain: 'right_type',
        required: true,
        means: 'What sort of right it is.',
      },
      {
        label: 'Summary',
        type: 'text',
        required: true,
        means: 'What the right says, in one or two sentences of your own.',
        example: 'Holders appoint one director while they hold 5%.',
      },
      {
        label: 'Changes who is paid what',
        type: 'flag',
        means: 'Yes when it changes who gets how much in a sale of the company.',
        example: 'No',
      },
      {
        label: 'Note',
        type: 'text',
        means: 'The document and page.',
        example: "Shareholders' agreement, page 23",
      },
    ],
  },
];

/** The lists only those columns and sheets take their values from, until they are on record. */
export const LATER_LISTS: Readonly<Record<string, readonly string[]>> = {
  security_type: [
    'Common',
    'Preferred',
    'Shareholder loan note',
    'Convertible note',
    'SAFE',
    'Warrant',
    'Option',
    'Profits interest',
    'Other',
  ],
  preference_base: ['Issue price', 'Issue price and accrued dividends', 'Stated amount'],
  participation: ['Non-participating', 'Fully participating', 'Capped participation'],
  dividend_form: [
    'Paid in cash',
    'Accrues to the preference',
    'Paid in shares',
    'Chosen at each payment',
  ],
  compounding: ['Simple', 'Monthly', 'Quarterly', 'Semiannual', 'Annual'],
  accrued_on_conversion: [
    'Given up on conversion',
    'Converts with the shares',
    'Paid on conversion',
  ],
  anti_dilution: ['None', 'Full ratchet', 'Weighted average'],
  right_type: [
    'Redemption',
    'Mandatory conversion',
    'Pay to play',
    'Protective provision',
    'Board seat',
    'Pre-emptive right',
    'Right of first refusal',
    'Co-sale',
    'Tag-along',
    'Drag-along',
    'Registration rights',
    'Information rights',
    'Deemed liquidation',
    'Most favored nation',
    'Management ratchet',
    'Catch-up',
    'Other economic right',
    'Other right',
  ],
};
