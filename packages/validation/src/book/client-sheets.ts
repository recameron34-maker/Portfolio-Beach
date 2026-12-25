/**
 * What investor relations knows about its clients, as the workbook has it that the team fills in
 * from its mail and files (docs/handoff/plan-86/people.md, decision 0041 D40). A sheet, a heading
 * and a word to choose from stand here once: the workbook, the prompts, the forms and the kinds of
 * record are made from them. The headings are those of the workbook the team was given on
 * 2026-12-24 and do not change; new ones go to the end.
 */

type ColumnType =
  | 'name'
  | 'text'
  | 'date'
  | 'amount'
  | 'currency'
  | 'email'
  | 'count'
  | 'percent'
  | 'flag'
  | 'term';

export interface ClientColumn {
  /** The field it is kept in (kinds.ts). */
  key: string;
  label: string;
  type: ColumnType;
  /** The words it takes, by the list they stand in. */
  list?: ClientList;
  needed?: true;
  /** Kept whole or not at all (BookField.whole). */
  whole?: true;
  says: string;
  example?: string;
}

export interface ClientSheet {
  name: string;
  /** What one row is. */
  says: string;
  columns: readonly ClientColumn[];
}

/** The words to choose from, by the list of the database they stand in (core.taxonomy_term) and with its title. */
export const CLIENT_LISTS = {
  client_status: { title: 'Client status', values: ['Client', 'Prospect', 'Former client'] },
  investor_type: {
    title: 'Investor type',
    values: [
      'Public pension plan',
      'Corporate pension plan',
      'Insurance company',
      'Endowment',
      'Foundation',
      'Sovereign wealth fund',
      'Fund of funds',
      'Family office',
      'Wealth manager',
      'Bank',
      'Other',
    ],
  },
  invests_in: {
    title: 'Invests in',
    values: [
      'Fund of funds',
      'Co-investments',
      'Continuation vehicles',
      'Primary funds',
      'Secondaries',
      'Private credit',
    ],
  },
  client_person_role: {
    title: 'Role',
    values: [
      'Decision maker',
      'Main contact',
      'Investment team',
      'Reporting and operations',
      'Legal',
      'Consultant',
      'Other',
    ],
  },
  client_prefers: { title: 'Prefers', values: ['Email', 'Phone', 'Video call', 'In person'] },
  client_contact_kind: {
    title: 'Kind of contact',
    values: ['Meeting', 'Call', 'Video call', 'Event', 'Mail'],
  },
  client_request_kind: {
    title: 'Kind of request',
    values: [
      'Questionnaire',
      'Figures',
      'Document',
      'Audit or tax',
      'Meeting',
      'Change of details',
      'Other',
    ],
  },
  client_request_status: { title: 'Request status', values: ['Open', 'Answered', 'Withdrawn'] },
  client_report_kind: {
    title: 'What they get',
    values: [
      'Quarterly report',
      'Capital account statement',
      'Audited annual accounts',
      'Fee and expense template',
      'Valuation estimate',
      'ESG report',
      'Tax documents',
      'Their own template',
      'Other',
    ],
  },
  client_how_often: {
    title: 'How often',
    values: ['Monthly', 'Quarterly', 'Twice a year', 'Yearly', 'On request'],
  },
  client_report_form: { title: 'Form', values: ['PDF', 'Excel', 'Word', 'Online portal'] },
  client_fees_basis: {
    title: 'Before or after fees',
    values: ['Before fees', 'After fees', 'Both'],
  },
  client_term_topic: {
    title: 'Topic of a term',
    values: [
      'Fees',
      'Most favored nation',
      'Reporting',
      'Co-investment',
      'Advisory committee seat',
      'Excluded investments',
      'Transfer',
      'Withdrawal',
      'Confidentiality',
      'Law and regulation',
      'Other',
    ],
  },
  client_interest_stage: {
    title: 'Stage',
    values: ['First talk', 'Interested', 'Reviewing', 'Approved', 'Signed', 'Declined'],
  },
  client_how_sure: {
    title: 'How sure',
    values: ['Our estimate', 'Said by them', 'Confirmed in writing'],
  },
  client_date_repeats: { title: 'Repeats', values: ['Never', 'Monthly', 'Quarterly', 'Yearly'] },
  client_answer_topic: {
    title: 'Topic of a question',
    values: [
      'Firm and team',
      'Strategy',
      'Investment process',
      'Performance',
      'Risk and compliance',
      'Fees and terms',
      'Operations',
      'ESG',
      'IT and security',
      'Other',
    ],
  },
  flag: { title: 'Yes or no', values: ['Yes', 'No'] },
} as const satisfies Readonly<Record<string, { title: string; values: readonly string[] }>>;

export type ClientList = keyof typeof CLIENT_LISTS;

export const CLIENT_SHEETS = [
  {
    name: 'Clients',
    says: 'One row for each investor: a client in one of our vehicles, one who was, and one we are talking to.',
    columns: [
      {
        key: 'client',
        label: 'Client',
        type: 'name',
        needed: true,
        says: 'The full name of the institution, spelled the same on every sheet and in the portal.',
        example: 'Cedar Valley Pension Plan (Sample)',
      },
      {
        key: 'alsoKnownAs',
        label: 'Also known as',
        type: 'text',
        says: 'Short names, initials and earlier names, with a semicolon between them.',
        example: 'Cedar Valley; CVPP',
      },
      {
        key: 'status',
        label: 'Status',
        type: 'term',
        list: 'client_status',
        needed: true,
        says: 'Client when they have a commitment to one of our vehicles, Prospect when they never had one.',
        example: 'Client',
      },
      {
        key: 'investorType',
        label: 'Investor type',
        type: 'term',
        list: 'investor_type',
        says: 'What kind of institution it is.',
        example: 'Public pension plan',
      },
      {
        key: 'city',
        label: 'City',
        type: 'text',
        says: 'Where the people we deal with sit.',
        example: 'Columbus',
      },
      {
        key: 'country',
        label: 'Country',
        type: 'text',
        says: 'The country of that city.',
        example: 'United States',
      },
      {
        key: 'lookedAfterBy',
        label: 'Looked after by',
        type: 'text',
        says: 'The person on our team who looks after them.',
        example: 'Robin Sample',
      },
      {
        key: 'standIn',
        label: 'Stand-in',
        type: 'text',
        says: 'Who does it when that person is away.',
        example: 'Kim Sample',
      },
      {
        key: 'consultant',
        label: 'Consultant',
        type: 'text',
        says: 'The firm that advises them on private equity.',
        example: 'Harbor Advisers (Sample)',
      },
      {
        key: 'fiscalYearEnd',
        label: 'Fiscal year end',
        type: 'text',
        says: 'The last day of their fiscal year.',
        example: 'June 30',
      },
      {
        key: 'reportingCurrency',
        label: 'Reporting currency',
        type: 'currency',
        says: 'The currency they want their figures in.',
        example: 'USD',
      },
      {
        key: 'smallestCommitment',
        label: 'Smallest commitment',
        type: 'amount',
        says: 'The least they commit to one vehicle, in the reporting currency.',
        example: '10000000',
      },
      {
        key: 'largestCommitment',
        label: 'Largest commitment',
        type: 'amount',
        says: 'The most they commit to one vehicle, in the reporting currency.',
        example: '50000000',
      },
      {
        key: 'investsIn',
        label: 'Invests in',
        type: 'text',
        list: 'invests_in',
        says: 'What they look for, with a semicolon between several.',
        example: 'Co-investments; Primary funds',
      },
      {
        key: 'howTheyDecide',
        label: 'How they decide',
        type: 'text',
        says: 'Who approves a commitment and how long it takes.',
        example: 'Staff recommends, the board approves. About three months.',
      },
      {
        key: 'noMarketing',
        label: 'No marketing',
        type: 'flag',
        list: 'flag',
        says: 'Yes when they asked us not to send them marketing.',
        example: 'No',
      },
      {
        key: 'note',
        label: 'Note',
        type: 'text',
        says: 'Anything the next person should know. Facts, never an opinion about a person.',
      },
      {
        key: 'source',
        label: 'Source',
        type: 'text',
        says: 'Where it stands: the date and the subject of the mail or meeting, or the name of the file with its page.',
        example: 'Mail of 2026-09-14, "Q2 report"',
      },
    ],
  },
  {
    name: 'Client people',
    says: 'One row for each person we deal with at a client, a prospect or their consultant.',
    columns: [
      {
        key: 'fullName',
        label: 'Name',
        type: 'text',
        needed: true,
        says: 'First and last name.',
        example: 'Jordan Example',
      },
      {
        key: 'client',
        label: 'Client',
        type: 'name',
        needed: true,
        says: 'The client or prospect, spelled as on Clients.',
        example: 'Cedar Valley Pension Plan (Sample)',
      },
      {
        key: 'firm',
        label: 'Firm',
        type: 'text',
        says: 'Only when they work somewhere else than the client: its consultant, administrator or law firm.',
      },
      {
        key: 'title',
        label: 'Title',
        type: 'text',
        says: 'Their job title.',
        example: 'Portfolio Manager, Private Equity',
      },
      {
        key: 'role',
        label: 'Role',
        type: 'term',
        list: 'client_person_role',
        says: 'What they are for us.',
        example: 'Decision maker',
      },
      {
        key: 'email',
        label: 'Email',
        type: 'email',
        says: 'The business address.',
        example: 'jordan@example.com',
      },
      {
        key: 'phone',
        label: 'Phone',
        type: 'text',
        says: 'The business number.',
        example: '+1 555 0100',
      },
      {
        key: 'city',
        label: 'City',
        type: 'text',
        says: 'Where they sit, when it is not the city of the client.',
      },
      {
        key: 'advisoryCommittees',
        label: 'Advisory committee of',
        type: 'text',
        says: 'The vehicles on whose advisory committee they sit, with a semicolon between several.',
        example: 'Co-Invest Fund II (Sample)',
      },
      {
        key: 'prefers',
        label: 'Prefers',
        type: 'term',
        list: 'client_prefers',
        says: 'How they like to be reached.',
        example: 'Email',
      },
      {
        key: 'stillThere',
        label: 'Still there',
        type: 'flag',
        list: 'flag',
        says: 'No when they have left.',
        example: 'Yes',
      },
      {
        key: 'leftOn',
        label: 'Left on',
        type: 'date',
        says: 'The day they left, when it is known.',
      },
      {
        key: 'note',
        label: 'Note',
        type: 'text',
        says: 'Anything the next person should know. Facts, never an opinion about a person.',
      },
      {
        key: 'source',
        label: 'Source',
        type: 'text',
        says: 'Where it stands: the date and the subject of the mail or meeting, or the name of the file with its page.',
        example: 'Mail of 2026-09-14, "Q2 report"',
      },
    ],
  },
  {
    name: 'Client commitments',
    says: 'One row for each client and each of our vehicles it has committed to.',
    columns: [
      {
        key: 'client',
        label: 'Client',
        type: 'name',
        needed: true,
        says: 'The client or prospect, spelled as on Clients.',
        example: 'Cedar Valley Pension Plan (Sample)',
      },
      {
        key: 'vehicle',
        label: 'Vehicle',
        type: 'name',
        needed: true,
        says: 'Our vehicle, spelled as in the portal.',
        example: 'Co-Invest Fund II (Sample)',
      },
      {
        key: 'committed',
        label: 'Commitment',
        type: 'amount',
        needed: true,
        says: 'The whole amount the client committed.',
        example: '25000000',
      },
      {
        key: 'currency',
        label: 'Currency',
        type: 'currency',
        says: 'The currency of the commitment.',
        example: 'USD',
      },
      {
        key: 'commitmentDate',
        label: 'Commitment date',
        type: 'date',
        says: 'The day the client was admitted.',
        example: '2024-03-28',
      },
      {
        key: 'closingNumber',
        label: 'Closing',
        type: 'count',
        says: 'Which closing they came in at: 1, 2, 3.',
        example: '1',
      },
      {
        key: 'ownership',
        label: 'Share of the vehicle',
        type: 'percent',
        says: 'Their share of all commitments to the vehicle.',
        example: '12.5%',
      },
    ],
  },
  {
    name: 'Meetings and calls',
    says: 'One row for each meeting, call or visit, and for each exchange of mail that settled something.',
    columns: [
      {
        key: 'client',
        label: 'Client',
        type: 'name',
        needed: true,
        says: 'The client or prospect, spelled as on Clients.',
        example: 'Cedar Valley Pension Plan (Sample)',
      },
      {
        key: 'date',
        label: 'Date',
        type: 'date',
        needed: true,
        says: 'The day it took place.',
        example: '2026-09-16',
      },
      {
        key: 'contactKind',
        label: 'Kind',
        type: 'term',
        list: 'client_contact_kind',
        needed: true,
        says: 'What it was. Mail only when the exchange settled something.',
        example: 'Meeting',
      },
      {
        key: 'theirPeople',
        label: 'Their people',
        type: 'text',
        says: 'Who was there from their side, with a semicolon between names.',
        example: 'Jordan Example',
      },
      {
        key: 'ourPeople',
        label: 'Our people',
        type: 'text',
        says: 'Who was there from ours.',
        example: 'Robin Sample; Kim Sample',
      },
      {
        key: 'about',
        label: 'Vehicle',
        type: 'name',
        says: 'The vehicle it was about, if it was one.',
        example: 'Co-Invest Fund II (Sample)',
      },
      {
        key: 'subject',
        label: 'What it was about',
        type: 'text',
        needed: true,
        says: 'One or two sentences in your own words. Never the text of a mail.',
        example:
          'Went through the second quarter. They asked how the two oldest positions will be sold.',
      },
      {
        key: 'nextStep',
        label: 'Next step',
        type: 'text',
        says: 'What was agreed to do next.',
        example: 'Send the exit plan for both positions',
      },
      {
        key: 'nextStepBy',
        label: 'Next step by',
        type: 'text',
        says: 'Who does it.',
        example: 'Robin Sample',
      },
      {
        key: 'nextStepDue',
        label: 'Next step due',
        type: 'date',
        says: 'By when.',
        example: '2026-09-30',
      },
      {
        key: 'source',
        label: 'Source',
        type: 'text',
        says: 'Where it stands: the date and the subject of the mail or meeting, or the name of the file with its page.',
        example: 'Mail of 2026-09-14, "Q2 report"',
      },
    ],
  },
  {
    name: 'Requests',
    says: 'One row for each thing a client or a prospect asked us for.',
    columns: [
      {
        key: 'client',
        label: 'Client',
        type: 'name',
        needed: true,
        says: 'The client or prospect, spelled as on Clients.',
        example: 'Cedar Valley Pension Plan (Sample)',
      },
      {
        key: 'askedOn',
        label: 'Asked on',
        type: 'date',
        needed: true,
        says: 'The day they asked.',
        example: '2026-10-05',
      },
      {
        key: 'subject',
        label: 'What they asked for',
        type: 'text',
        needed: true,
        says: 'One sentence in your own words.',
        example: 'Our answers to their yearly due diligence questionnaire',
      },
      {
        key: 'requestKind',
        label: 'Kind',
        type: 'term',
        list: 'client_request_kind',
        says: 'What kind of request it is.',
        example: 'Questionnaire',
      },
      {
        key: 'askedBy',
        label: 'Asked by',
        type: 'text',
        says: 'The person who asked.',
        example: 'Jordan Example',
      },
      {
        key: 'about',
        label: 'Vehicle',
        type: 'name',
        says: 'The vehicle it is about, if it is one.',
        example: 'Co-Invest Fund II (Sample)',
      },
      {
        key: 'due',
        label: 'Due',
        type: 'date',
        says: 'The day they need it.',
        example: '2026-10-30',
      },
      {
        key: 'status',
        label: 'Status',
        type: 'term',
        list: 'client_request_status',
        needed: true,
        says: 'Answered only when the answer has gone out.',
        example: 'Open',
      },
      {
        key: 'answeredOn',
        label: 'Answered on',
        type: 'date',
        says: 'The day the answer went out.',
      },
      {
        key: 'handledBy',
        label: 'Who handles it',
        type: 'text',
        says: 'The person on our team.',
        example: 'Kim Sample',
      },
      {
        key: 'note',
        label: 'Note',
        type: 'text',
        says: 'Anything the next person should know. Facts, never an opinion about a person.',
      },
      {
        key: 'source',
        label: 'Source',
        type: 'text',
        says: 'Where it stands: the date and the subject of the mail or meeting, or the name of the file with its page.',
        example: 'Mail of 2026-09-14, "Q2 report"',
      },
    ],
  },
  {
    name: 'Reporting needs',
    says: 'One row for each thing a client gets from us again and again.',
    columns: [
      {
        key: 'client',
        label: 'Client',
        type: 'name',
        needed: true,
        says: 'The client or prospect, spelled as on Clients.',
        example: 'Cedar Valley Pension Plan (Sample)',
      },
      {
        key: 'reportKind',
        label: 'What they get',
        type: 'term',
        list: 'client_report_kind',
        needed: true,
        says: 'The report, statement or template.',
        example: 'Quarterly report',
      },
      {
        key: 'about',
        label: 'Vehicle',
        type: 'name',
        says: 'Empty when it is for every vehicle they are in.',
        example: 'Co-Invest Fund II (Sample)',
      },
      {
        key: 'howOften',
        label: 'How often',
        type: 'term',
        list: 'client_how_often',
        needed: true,
        says: 'How often it goes out.',
        example: 'Quarterly',
      },
      {
        key: 'daysAfter',
        label: 'Days after the period',
        type: 'count',
        says: 'How many days after the end of the period they need it.',
        example: '45',
      },
      {
        key: 'form',
        label: 'Form',
        type: 'term',
        list: 'client_report_form',
        says: 'How they want it.',
        example: 'PDF',
      },
      {
        key: 'inCurrency',
        label: 'Currency',
        type: 'currency',
        says: 'When it is not their reporting currency.',
      },
      {
        key: 'feesBasis',
        label: 'Before or after fees',
        type: 'term',
        list: 'client_fees_basis',
        says: 'Which returns they want to see.',
        example: 'Both',
      },
      {
        key: 'goesTo',
        label: 'Goes to',
        type: 'text',
        says: 'Who receives it, with a semicolon between names.',
        example: 'Jordan Example; Sam Example',
      },
      {
        key: 'wishes',
        label: 'Special wishes',
        type: 'text',
        says: 'Anything that is different for them.',
        example: 'Wants the ten largest positions on one page',
      },
      {
        key: 'source',
        label: 'Source',
        type: 'text',
        says: 'Where it stands: the date and the subject of the mail or meeting, or the name of the file with its page.',
        example: 'Mail of 2026-09-14, "Q2 report"',
      },
    ],
  },
  {
    name: 'Special terms',
    says: 'One row for each thing agreed with one client apart from the others: side letters and the like.',
    columns: [
      {
        key: 'client',
        label: 'Client',
        type: 'name',
        needed: true,
        says: 'The client or prospect, spelled as on Clients.',
        example: 'Cedar Valley Pension Plan (Sample)',
      },
      {
        key: 'about',
        label: 'Vehicle',
        type: 'name',
        says: 'Empty when it holds for every vehicle.',
        example: 'Co-Invest Fund II (Sample)',
      },
      {
        key: 'topic',
        label: 'Topic',
        type: 'term',
        list: 'client_term_topic',
        needed: true,
        says: 'What it is about.',
        example: 'Fees',
      },
      {
        key: 'subject',
        label: 'What was agreed',
        type: 'text',
        needed: true,
        says: 'One or two sentences in your own words, as the document says it.',
        example:
          'Management fee of 0.75% in place of 1.00% while their commitment is 50 million or more',
      },
      {
        key: 'toDo',
        label: 'What we have to do',
        type: 'text',
        says: 'What it asks of us, if anything.',
        example: 'Check the fee each quarter',
      },
      {
        key: 'due',
        label: 'Due',
        type: 'date',
        says: 'The next day by which we have to do it.',
        example: '2026-12-31',
      },
      {
        key: 'agreedOn',
        label: 'Agreed on',
        type: 'date',
        says: 'The date of the document.',
        example: '2024-03-28',
      },
      { key: 'endsOn', label: 'Ends on', type: 'date', says: 'When it stops, if it does.' },
      {
        key: 'note',
        label: 'Note',
        type: 'text',
        says: 'Anything the next person should know. Facts, never an opinion about a person.',
      },
      {
        key: 'source',
        label: 'Source',
        type: 'text',
        says: 'The name of the document with the page or section.',
        example: 'Side letter of 2024-03-28, section 4',
      },
    ],
  },
  {
    name: 'Interest',
    says: 'One row for each client or prospect and each new vehicle we have talked about with them.',
    columns: [
      {
        key: 'client',
        label: 'Client',
        type: 'name',
        needed: true,
        says: 'The client or prospect, spelled as on Clients.',
        example: 'Cedar Valley Pension Plan (Sample)',
      },
      {
        key: 'about',
        label: 'Vehicle',
        type: 'name',
        needed: true,
        says: 'The new vehicle or strategy.',
        example: 'Co-Invest Fund III (Sample)',
      },
      {
        key: 'stage',
        label: 'Stage',
        type: 'term',
        list: 'client_interest_stage',
        needed: true,
        says: 'How far it is. Signed only when the documents are signed.',
        example: 'First talk',
      },
      {
        key: 'likelyAmount',
        label: 'Likely amount',
        type: 'amount',
        says: 'The whole amount they may commit. Empty when nobody named one.',
        example: '30000000',
      },
      {
        key: 'inCurrency',
        label: 'Currency',
        type: 'currency',
        says: 'The currency of that amount.',
        example: 'USD',
      },
      {
        key: 'howSure',
        label: 'How sure',
        type: 'term',
        list: 'client_how_sure',
        says: 'Where the amount comes from.',
        example: 'Our estimate',
      },
      {
        key: 'decisionExpected',
        label: 'Decision expected',
        type: 'date',
        says: 'When they want to decide.',
        example: '2027-03-31',
      },
      {
        key: 'nextStep',
        label: 'Next step',
        type: 'text',
        says: 'What comes next.',
        example: 'Send the draft agreement',
      },
      {
        key: 'nextStepDue',
        label: 'Next step due',
        type: 'date',
        says: 'By when.',
        example: '2027-01-15',
      },
      {
        key: 'whyDeclined',
        label: 'Why they declined',
        type: 'text',
        says: 'Only for Declined, in their words as you understood them.',
      },
      {
        key: 'note',
        label: 'Note',
        type: 'text',
        says: 'Anything the next person should know. Facts, never an opinion about a person.',
      },
      {
        key: 'source',
        label: 'Source',
        type: 'text',
        says: 'Where it stands: the date and the subject of the mail or meeting, or the name of the file with its page.',
        example: 'Mail of 2026-09-14, "Q2 report"',
      },
    ],
  },
  {
    name: 'Key dates',
    says: 'One row for each date to keep in mind.',
    columns: [
      {
        key: 'client',
        label: 'Client',
        type: 'name',
        needed: true,
        says: 'The client or prospect, spelled as on Clients.',
        example: 'Cedar Valley Pension Plan (Sample)',
      },
      {
        key: 'subject',
        label: 'What',
        type: 'text',
        needed: true,
        says: 'What happens on that day.',
        example: 'Meeting of their investment board',
      },
      {
        key: 'date',
        label: 'Date',
        type: 'date',
        needed: true,
        says: 'The next time it happens.',
        example: '2027-02-10',
      },
      {
        key: 'repeats',
        label: 'Repeats',
        type: 'term',
        list: 'client_date_repeats',
        says: 'How often it comes again.',
        example: 'Quarterly',
      },
      {
        key: 'about',
        label: 'Vehicle',
        type: 'name',
        says: 'The vehicle it is about, if it is one.',
        example: 'Co-Invest Fund II (Sample)',
      },
      {
        key: 'note',
        label: 'Note',
        type: 'text',
        says: 'Anything the next person should know. Facts, never an opinion about a person.',
      },
      {
        key: 'source',
        label: 'Source',
        type: 'text',
        says: 'Where it stands: the date and the subject of the mail or meeting, or the name of the file with its page.',
        example: 'Mail of 2026-09-14, "Q2 report"',
      },
    ],
  },
  {
    name: 'Questions and answers',
    says: 'One row for each question investors ask again and again, with the answer our firm has approved.',
    columns: [
      {
        key: 'question',
        label: 'Question',
        type: 'text',
        needed: true,
        says: 'The question, in general words, without the name of a client.',
        example: 'How does the firm decide on the value of a position?',
      },
      {
        key: 'answer',
        label: 'Answer',
        type: 'text',
        needed: true,
        whole: true,
        says: 'The approved wording, from a questionnaire or document that went out. Not from a mail.',
        example: 'Positions are valued each quarter by the valuation committee.',
      },
      {
        key: 'topic',
        label: 'Topic',
        type: 'term',
        list: 'client_answer_topic',
        says: 'What it is about.',
        example: 'Investment process',
      },
      {
        key: 'approvedBy',
        label: 'Approved by',
        type: 'text',
        says: 'Who approved the wording.',
        example: 'Robin Sample',
      },
      {
        key: 'approvedOn',
        label: 'Approved on',
        type: 'date',
        says: 'When.',
        example: '2026-04-30',
      },
      {
        key: 'lookAgainOn',
        label: 'Look again on',
        type: 'date',
        says: 'When it has to be checked again. Answers with figures in them age fastest.',
        example: '2027-04-30',
      },
      {
        key: 'source',
        label: 'Source',
        type: 'text',
        says: 'The document it comes from, with the number of the question.',
        example: 'Due diligence questionnaire 2026, question 14',
      },
    ],
  },
] as const satisfies readonly ClientSheet[];

export type ClientSheetName = (typeof CLIENT_SHEETS)[number]['name'];

/** What a word of a list is kept as: "Former client" is client_status.former_client. */
const codeOf = (domain: ClientList, value: string): string =>
  `${domain}.${value.toLowerCase().replaceAll(/[^a-z]+/g, '_')}`;

/** A list of the workbook whose words are not kept as codes: yes or no, and one a cell holds several of. */
const NO_TERMS: ReadonlySet<string> = new Set(['flag', 'invests_in']);
export const isTermList = (list: ClientList | undefined): list is ClientList =>
  list !== undefined && !NO_TERMS.has(list);

/** Every word the lists give the database (migration 0102), in the order they are shown in. */
export const clientTerms = (): { domain: ClientList; code: string; label: string }[] =>
  (Object.keys(CLIENT_LISTS) as ClientList[])
    .filter(isTermList)
    .flatMap((domain) =>
      CLIENT_LISTS[domain].values.map((label) => ({ domain, code: codeOf(domain, label), label })),
    );

/** The same words by their list, as the reader and a form take them. */
export const clientTermLists = (): [string, { code: string; label: string }[]][] =>
  (Object.keys(CLIENT_LISTS) as ClientList[])
    .filter(isTermList)
    .map((domain) => [
      domain,
      clientTerms().flatMap((term) =>
        term.domain === domain ? [{ code: term.code, label: term.label }] : [],
      ),
    ]);
