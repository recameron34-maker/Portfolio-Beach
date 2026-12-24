import { joinList } from '../lib/format.js';

/**
 * What investor relations knows about its clients, as the workbook has it that the team fills in
 * from its mail and files (docs/handoff/plan-86/people.md). A sheet, a heading and a word to choose
 * from stand here once: the workbook, the prompts and the page are made from them. The headings are
 * those of the workbook the team was given on 2026-12-24 and do not change; new ones go to the end.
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
  label: string;
  type: ColumnType;
  /** The words it takes, by the list they stand in. */
  list?: ClientList;
  needed?: true;
  says: string;
  example?: string;
}

export interface ClientSheet {
  name: string;
  /** What one row is. */
  says: string;
  columns: readonly ClientColumn[];
}

/** The words to choose from, under the title of their list. */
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
  person_role: {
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
  prefers: { title: 'Prefers', values: ['Email', 'Phone', 'Video call', 'In person'] },
  contact_kind: {
    title: 'Kind of contact',
    values: ['Meeting', 'Call', 'Video call', 'Event', 'Mail'],
  },
  request_kind: {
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
  request_status: { title: 'Request status', values: ['Open', 'Answered', 'Withdrawn'] },
  report_kind: {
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
  how_often: {
    title: 'How often',
    values: ['Monthly', 'Quarterly', 'Twice a year', 'Yearly', 'On request'],
  },
  form: { title: 'Form', values: ['PDF', 'Excel', 'Word', 'Online portal'] },
  fees_basis: { title: 'Before or after fees', values: ['Before fees', 'After fees', 'Both'] },
  term_topic: {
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
  interest_stage: {
    title: 'Stage',
    values: ['First talk', 'Interested', 'Reviewing', 'Approved', 'Signed', 'Declined'],
  },
  how_sure: { title: 'How sure', values: ['Our estimate', 'Said by them', 'Confirmed in writing'] },
  repeats: { title: 'Repeats', values: ['Never', 'Monthly', 'Quarterly', 'Yearly'] },
  answer_topic: {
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
        label: 'Client',
        type: 'name',
        needed: true,
        says: 'The full name of the institution, spelled the same on every sheet and in the portal.',
        example: 'Cedar Valley Pension Plan (Sample)',
      },
      {
        label: 'Also known as',
        type: 'text',
        says: 'Short names, initials and earlier names, with a semicolon between them.',
        example: 'Cedar Valley; CVPP',
      },
      {
        label: 'Status',
        type: 'term',
        list: 'client_status',
        needed: true,
        says: 'Client when they have a commitment to one of our vehicles, Prospect when they never had one.',
        example: 'Client',
      },
      {
        label: 'Investor type',
        type: 'term',
        list: 'investor_type',
        says: 'What kind of institution it is.',
        example: 'Public pension plan',
      },
      {
        label: 'City',
        type: 'text',
        says: 'Where the people we deal with sit.',
        example: 'Columbus',
      },
      {
        label: 'Country',
        type: 'text',
        says: 'The country of that city.',
        example: 'United States',
      },
      {
        label: 'Looked after by',
        type: 'text',
        says: 'The person on our team who looks after them.',
        example: 'Robin Sample',
      },
      {
        label: 'Stand-in',
        type: 'text',
        says: 'Who does it when that person is away.',
        example: 'Kim Sample',
      },
      {
        label: 'Consultant',
        type: 'text',
        says: 'The firm that advises them on private equity.',
        example: 'Harbor Advisers (Sample)',
      },
      {
        label: 'Fiscal year end',
        type: 'text',
        says: 'The last day of their fiscal year.',
        example: 'June 30',
      },
      {
        label: 'Reporting currency',
        type: 'currency',
        says: 'The currency they want their figures in.',
        example: 'USD',
      },
      {
        label: 'Smallest commitment',
        type: 'amount',
        says: 'The least they commit to one vehicle, in the reporting currency.',
        example: '10000000',
      },
      {
        label: 'Largest commitment',
        type: 'amount',
        says: 'The most they commit to one vehicle, in the reporting currency.',
        example: '50000000',
      },
      {
        label: 'Invests in',
        type: 'text',
        list: 'invests_in',
        says: 'What they look for, with a semicolon between several.',
        example: 'Co-investments; Primary funds',
      },
      {
        label: 'How they decide',
        type: 'text',
        says: 'Who approves a commitment and how long it takes.',
        example: 'Staff recommends, the board approves. About three months.',
      },
      {
        label: 'No marketing',
        type: 'flag',
        list: 'flag',
        says: 'Yes when they asked us not to send them marketing.',
        example: 'No',
      },
      {
        label: 'Note',
        type: 'text',
        says: 'Anything the next person should know. Facts, never an opinion about a person.',
      },
      {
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
        label: 'Name',
        type: 'text',
        needed: true,
        says: 'First and last name.',
        example: 'Jordan Example',
      },
      {
        label: 'Client',
        type: 'name',
        needed: true,
        says: 'The client or prospect, spelled as on Clients.',
        example: 'Cedar Valley Pension Plan (Sample)',
      },
      {
        label: 'Firm',
        type: 'text',
        says: 'Only when they work somewhere else than the client: its consultant, administrator or law firm.',
      },
      {
        label: 'Title',
        type: 'text',
        says: 'Their job title.',
        example: 'Portfolio Manager, Private Equity',
      },
      {
        label: 'Role',
        type: 'term',
        list: 'person_role',
        says: 'What they are for us.',
        example: 'Decision maker',
      },
      {
        label: 'Email',
        type: 'email',
        says: 'The business address.',
        example: 'jordan@example.com',
      },
      { label: 'Phone', type: 'text', says: 'The business number.', example: '+1 555 0100' },
      {
        label: 'City',
        type: 'text',
        says: 'Where they sit, when it is not the city of the client.',
      },
      {
        label: 'Advisory committee of',
        type: 'text',
        says: 'The vehicles on whose advisory committee they sit, with a semicolon between several.',
        example: 'Co-Invest Fund II (Sample)',
      },
      {
        label: 'Prefers',
        type: 'term',
        list: 'prefers',
        says: 'How they like to be reached.',
        example: 'Email',
      },
      {
        label: 'Still there',
        type: 'flag',
        list: 'flag',
        says: 'No when they have left.',
        example: 'Yes',
      },
      { label: 'Left on', type: 'date', says: 'The day they left, when it is known.' },
      {
        label: 'Note',
        type: 'text',
        says: 'Anything the next person should know. Facts, never an opinion about a person.',
      },
      {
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
        label: 'Client',
        type: 'name',
        needed: true,
        says: 'The client or prospect, spelled as on Clients.',
        example: 'Cedar Valley Pension Plan (Sample)',
      },
      {
        label: 'Vehicle',
        type: 'name',
        needed: true,
        says: 'Our vehicle, spelled as in the portal.',
        example: 'Co-Invest Fund II (Sample)',
      },
      {
        label: 'Commitment',
        type: 'amount',
        needed: true,
        says: 'The whole amount the client committed.',
        example: '25000000',
      },
      {
        label: 'Currency',
        type: 'currency',
        says: 'The currency of the commitment.',
        example: 'USD',
      },
      {
        label: 'Commitment date',
        type: 'date',
        says: 'The day the client was admitted.',
        example: '2024-03-28',
      },
      {
        label: 'Closing',
        type: 'count',
        says: 'Which closing they came in at: 1, 2, 3.',
        example: '1',
      },
      {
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
        label: 'Client',
        type: 'name',
        needed: true,
        says: 'The client or prospect, spelled as on Clients.',
        example: 'Cedar Valley Pension Plan (Sample)',
      },
      {
        label: 'Date',
        type: 'date',
        needed: true,
        says: 'The day it took place.',
        example: '2026-09-16',
      },
      {
        label: 'Kind',
        type: 'term',
        list: 'contact_kind',
        needed: true,
        says: 'What it was. Mail only when the exchange settled something.',
        example: 'Meeting',
      },
      {
        label: 'Their people',
        type: 'text',
        says: 'Who was there from their side, with a semicolon between names.',
        example: 'Jordan Example',
      },
      {
        label: 'Our people',
        type: 'text',
        says: 'Who was there from ours.',
        example: 'Robin Sample; Kim Sample',
      },
      {
        label: 'Vehicle',
        type: 'name',
        says: 'The vehicle it was about, if it was one.',
        example: 'Co-Invest Fund II (Sample)',
      },
      {
        label: 'What it was about',
        type: 'text',
        needed: true,
        says: 'One or two sentences in your own words. Never the text of a mail.',
        example:
          'Went through the second quarter. They asked how the two oldest positions will be sold.',
      },
      {
        label: 'Next step',
        type: 'text',
        says: 'What was agreed to do next.',
        example: 'Send the exit plan for both positions',
      },
      { label: 'Next step by', type: 'text', says: 'Who does it.', example: 'Robin Sample' },
      { label: 'Next step due', type: 'date', says: 'By when.', example: '2026-09-30' },
      {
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
        label: 'Client',
        type: 'name',
        needed: true,
        says: 'The client or prospect, spelled as on Clients.',
        example: 'Cedar Valley Pension Plan (Sample)',
      },
      {
        label: 'Asked on',
        type: 'date',
        needed: true,
        says: 'The day they asked.',
        example: '2026-10-05',
      },
      {
        label: 'What they asked for',
        type: 'text',
        needed: true,
        says: 'One sentence in your own words.',
        example: 'Our answers to their yearly due diligence questionnaire',
      },
      {
        label: 'Kind',
        type: 'term',
        list: 'request_kind',
        says: 'What kind of request it is.',
        example: 'Questionnaire',
      },
      { label: 'Asked by', type: 'text', says: 'The person who asked.', example: 'Jordan Example' },
      {
        label: 'Vehicle',
        type: 'name',
        says: 'The vehicle it is about, if it is one.',
        example: 'Co-Invest Fund II (Sample)',
      },
      { label: 'Due', type: 'date', says: 'The day they need it.', example: '2026-10-30' },
      {
        label: 'Status',
        type: 'term',
        list: 'request_status',
        needed: true,
        says: 'Answered only when the answer has gone out.',
        example: 'Open',
      },
      { label: 'Answered on', type: 'date', says: 'The day the answer went out.' },
      {
        label: 'Who handles it',
        type: 'text',
        says: 'The person on our team.',
        example: 'Kim Sample',
      },
      {
        label: 'Note',
        type: 'text',
        says: 'Anything the next person should know. Facts, never an opinion about a person.',
      },
      {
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
        label: 'Client',
        type: 'name',
        needed: true,
        says: 'The client or prospect, spelled as on Clients.',
        example: 'Cedar Valley Pension Plan (Sample)',
      },
      {
        label: 'What they get',
        type: 'term',
        list: 'report_kind',
        needed: true,
        says: 'The report, statement or template.',
        example: 'Quarterly report',
      },
      {
        label: 'Vehicle',
        type: 'name',
        says: 'Empty when it is for every vehicle they are in.',
        example: 'Co-Invest Fund II (Sample)',
      },
      {
        label: 'How often',
        type: 'term',
        list: 'how_often',
        needed: true,
        says: 'How often it goes out.',
        example: 'Quarterly',
      },
      {
        label: 'Days after the period',
        type: 'count',
        says: 'How many days after the end of the period they need it.',
        example: '45',
      },
      { label: 'Form', type: 'term', list: 'form', says: 'How they want it.', example: 'PDF' },
      { label: 'Currency', type: 'currency', says: 'When it is not their reporting currency.' },
      {
        label: 'Before or after fees',
        type: 'term',
        list: 'fees_basis',
        says: 'Which returns they want to see.',
        example: 'Both',
      },
      {
        label: 'Goes to',
        type: 'text',
        says: 'Who receives it, with a semicolon between names.',
        example: 'Jordan Example; Sam Example',
      },
      {
        label: 'Special wishes',
        type: 'text',
        says: 'Anything that is different for them.',
        example: 'Wants the ten largest positions on one page',
      },
      {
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
        label: 'Client',
        type: 'name',
        needed: true,
        says: 'The client or prospect, spelled as on Clients.',
        example: 'Cedar Valley Pension Plan (Sample)',
      },
      {
        label: 'Vehicle',
        type: 'name',
        says: 'Empty when it holds for every vehicle.',
        example: 'Co-Invest Fund II (Sample)',
      },
      {
        label: 'Topic',
        type: 'term',
        list: 'term_topic',
        needed: true,
        says: 'What it is about.',
        example: 'Fees',
      },
      {
        label: 'What was agreed',
        type: 'text',
        needed: true,
        says: 'One or two sentences in your own words, as the document says it.',
        example:
          'Management fee of 0.75% in place of 1.00% while their commitment is 50 million or more',
      },
      {
        label: 'What we have to do',
        type: 'text',
        says: 'What it asks of us, if anything.',
        example: 'Check the fee each quarter',
      },
      {
        label: 'Due',
        type: 'date',
        says: 'The next day by which we have to do it.',
        example: '2026-12-31',
      },
      {
        label: 'Agreed on',
        type: 'date',
        says: 'The date of the document.',
        example: '2024-03-28',
      },
      { label: 'Ends on', type: 'date', says: 'When it stops, if it does.' },
      {
        label: 'Note',
        type: 'text',
        says: 'Anything the next person should know. Facts, never an opinion about a person.',
      },
      {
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
        label: 'Client',
        type: 'name',
        needed: true,
        says: 'The client or prospect, spelled as on Clients.',
        example: 'Cedar Valley Pension Plan (Sample)',
      },
      {
        label: 'Vehicle',
        type: 'name',
        needed: true,
        says: 'The new vehicle or strategy.',
        example: 'Co-Invest Fund III (Sample)',
      },
      {
        label: 'Stage',
        type: 'term',
        list: 'interest_stage',
        needed: true,
        says: 'How far it is. Signed only when the documents are signed.',
        example: 'First talk',
      },
      {
        label: 'Likely amount',
        type: 'amount',
        says: 'The whole amount they may commit. Empty when nobody named one.',
        example: '30000000',
      },
      { label: 'Currency', type: 'currency', says: 'The currency of that amount.', example: 'USD' },
      {
        label: 'How sure',
        type: 'term',
        list: 'how_sure',
        says: 'Where the amount comes from.',
        example: 'Our estimate',
      },
      {
        label: 'Decision expected',
        type: 'date',
        says: 'When they want to decide.',
        example: '2027-03-31',
      },
      {
        label: 'Next step',
        type: 'text',
        says: 'What comes next.',
        example: 'Send the draft agreement',
      },
      { label: 'Next step due', type: 'date', says: 'By when.', example: '2027-01-15' },
      {
        label: 'Why they declined',
        type: 'text',
        says: 'Only for Declined, in their words as you understood them.',
      },
      {
        label: 'Note',
        type: 'text',
        says: 'Anything the next person should know. Facts, never an opinion about a person.',
      },
      {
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
        label: 'Client',
        type: 'name',
        needed: true,
        says: 'The client or prospect, spelled as on Clients.',
        example: 'Cedar Valley Pension Plan (Sample)',
      },
      {
        label: 'What',
        type: 'text',
        needed: true,
        says: 'What happens on that day.',
        example: 'Meeting of their investment board',
      },
      {
        label: 'Date',
        type: 'date',
        needed: true,
        says: 'The next time it happens.',
        example: '2027-02-10',
      },
      {
        label: 'Repeats',
        type: 'term',
        list: 'repeats',
        says: 'How often it comes again.',
        example: 'Quarterly',
      },
      {
        label: 'Vehicle',
        type: 'name',
        says: 'The vehicle it is about, if it is one.',
        example: 'Co-Invest Fund II (Sample)',
      },
      {
        label: 'Note',
        type: 'text',
        says: 'Anything the next person should know. Facts, never an opinion about a person.',
      },
      {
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
        label: 'Question',
        type: 'text',
        needed: true,
        says: 'The question, in general words, without the name of a client.',
        example: 'How does the firm decide on the value of a position?',
      },
      {
        label: 'Answer',
        type: 'text',
        needed: true,
        says: 'The approved wording, from a questionnaire or document that went out. Not from a mail.',
        example: 'Positions are valued each quarter by the valuation committee.',
      },
      {
        label: 'Topic',
        type: 'term',
        list: 'answer_topic',
        says: 'What it is about.',
        example: 'Investment process',
      },
      {
        label: 'Approved by',
        type: 'text',
        says: 'Who approved the wording.',
        example: 'Robin Sample',
      },
      { label: 'Approved on', type: 'date', says: 'When.', example: '2026-04-30' },
      {
        label: 'Look again on',
        type: 'date',
        says: 'When it has to be checked again. Answers with figures in them age fastest.',
        example: '2027-04-30',
      },
      {
        label: 'Source',
        type: 'text',
        says: 'The document it comes from, with the number of the question.',
        example: 'Due diligence questionnaire 2026, question 14',
      },
    ],
  },
] as const satisfies readonly ClientSheet[];

export type ClientSheetName = (typeof CLIENT_SHEETS)[number]['name'];

const sheetsOf = (names: readonly ClientSheetName[]): ClientSheet[] =>
  names.map((name): ClientSheet => {
    const sheet = CLIENT_SHEETS.find((one) => one.name === name);
    if (sheet === undefined) throw new Error(`No sheet is called ${name}.`);
    return sheet;
  });

/* ---- The prompts ---- */

export interface ClientPrompt {
  title: string;
  when: string;
  text: string;
}

const COUNTS = ['no table', 'one table', 'two tables', 'three tables', 'four tables'];

/** The tables a prompt asks for, heading for heading as the sheets have them. */
const tables = (sheets: readonly ClientSheet[]): string[] => [
  `Answer with ${COUNTS[sheets.length] ?? 'tables'}. Use exactly these headings, in this order:`,
  '',
  ...sheets.flatMap(({ name, columns }) => [
    `${name}:`,
    columns.map(({ label }) => label).join(' | '),
    '',
  ]),
];

/** The words to choose from. Two sheets with the same heading and other words are told apart. */
function choices(sheets: readonly ClientSheet[]): string[] {
  const listed = sheets.flatMap(({ name, columns }) =>
    columns.flatMap(({ label, list }) =>
      list === undefined || list === 'flag' ? [] : [{ name, label, list }],
    ),
  );
  const lines = listed.map(({ name, label, list }) => {
    const isTwice = listed.some((one) => one.label === label && one.list !== list);
    return `- ${label}${isTwice ? ` in ${name}` : ''}: ${CLIENT_LISTS[list].values.join(', ')}.`;
  });
  const flags = sheets.flatMap(({ columns }) =>
    columns.flatMap(({ label, type }) => (type === 'flag' ? label : [])),
  );
  return [
    'Choose from these words:',
    ...new Set(lines),
    ...(flags.length > 0 ? [`- ${joinList(flags)}: Yes or No.`] : []),
    '',
  ];
}

const WHO = 'I work in investor relations at a private equity firm that invests for institutions.';
const LOOK =
  'Look through my mailbox (inbox, sent items and folders), my calendar, my Teams chats and the files I can open, from [first day] to [last day].';

const RULES = [
  'Rules:',
  '- Write only what a mail, a meeting or a file says. Leave a cell empty where you found nothing. Never guess.',
  '- In Source give the date and the subject of the mail or meeting, or the name of the file and its page.',
  '- Say it in your own words, in one or two sentences. Do not copy the text of a mail.',
  '- Write dates as 2026-09-30 and whole amounts: 25000000, not 25m.',
  "- Leave out bank and payment details, tax numbers, identity papers, passwords, legal advice, private addresses and numbers, and anything about a person's health, family, religion, politics or character.",
  '',
  'Under the tables, list what you were not sure about, where two sources disagree (with both), and what you could not open or search.',
];

const inOnePiece = (lines: readonly string[]): string => lines.join('\n');

function promptOf(
  names: readonly ClientSheetName[],
  {
    title,
    when,
    before,
    after,
  }: { title: string; when: string; before: readonly string[]; after: readonly string[] },
  rules: readonly string[] = RULES,
): ClientPrompt {
  const sheets = sheetsOf(names);
  const text = inOnePiece([
    ...before,
    '',
    ...tables(sheets),
    ...after,
    ...choices(sheets),
    ...rules,
  ]);
  return { title, when, text };
}

/** What the team pastes into the assistant its firm approved, in the order it is done. */
export const CLIENT_PROMPTS: readonly ClientPrompt[] = [
  promptOf(['Clients', 'Client people'], {
    title: 'Your clients and the people there',
    when: 'Once, at the start',
    before: [
      `${WHO} Make a list of the investors I look after and of the people I deal with there.`,
      '',
      '"Investor" means an institution that is in one of our vehicles, one that was, and one we are talking to about investing. The consultants who advise them belong to their people. Leave out the companies and fund managers we invest in, and our banks, lawyers, administrators and suppliers.',
      '',
      LOOK,
    ],
    after: [],
  }),
  promptOf(['Meetings and calls', 'Requests', 'Interest', 'Key dates'], {
    title: 'One client: what happened and what is open',
    when: 'Once for each client, each time in a new chat',
    before: [
      `${WHO} Fill in our record of one investor: [name of the client], also called [short names]. The people there are [names].`,
      '',
      LOOK,
    ],
    after: [
      'What goes where:',
      '- Meetings and calls: what took place. An exchange of mail only when it settled something, such as a decision, a promise or a complaint. Leave out meetings that were declined or called off.',
      '- Requests: each thing they asked us for. It is Answered only when you see the answer that went out. Otherwise it is Open.',
      '- Interest: each new vehicle they may invest in. It is Signed only when you see signed documents. Give an amount only when somebody named one.',
      '- Key dates: meetings of their board or investment committee, and dates they gave us.',
      '',
    ],
  }),
  promptOf(['Special terms', 'Reporting needs', 'Client commitments'], {
    title: 'One client: agreements and reports in your files',
    when: 'Once for each client that has a side letter or reports of its own',
    before: [
      `${WHO} Read these files about one investor, [name of the client]: [the side letters, the signed subscription documents, the reporting calendar, the letters sent with reports].`,
    ],
    after: [
      'What goes where:',
      '- Special terms: only what a signed document says, one row for each point, with its section in Source. A draft is no agreement: name drafts under the tables.',
      '- Reporting needs: each report, statement or template they get again and again.',
      '- Client commitments: from signed documents or the confirmation of a closing. This table has no Source, so name the document under it.',
      '',
    ],
  }),
  promptOf(
    ['Questions and answers'],
    {
      title: 'The questions investors ask again and again',
      when: 'Once, from the questionnaires you have sent',
      before: [
        `${WHO} Read these questionnaires and documents that we have sent to investors: [the files].`,
      ],
      after: [
        'What goes where:',
        '- One row for each question that more than one investor asks. Write the question without the name of any investor.',
        '- Answer: the wording of the newest document that went out, as it stands there. Never from a mail or a draft.',
        '- Leave out answers that hold for one investor only.',
        '',
      ],
    },
    [
      'Rules:',
      '- Write only what a document says. Leave a cell empty where it says nothing. Never guess.',
      '- In Source give the name of the document and the number of the question. Write dates as 2026-09-30.',
      '',
      'Under the table, list the questions that two documents answer differently (with both answers), and what you could not open.',
    ],
  ),
  promptOf(['Meetings and calls', 'Requests', 'Interest', 'Client people'], {
    title: 'What is new since last time',
    when: 'Every week, in a new chat',
    before: [
      `${WHO} List what is new with my investors since [the last day you did this]: [names of your clients].`,
      '',
      'Look through my mailbox (inbox, sent items and folders), my calendar, my Teams chats and the files I can open, from that day to today.',
    ],
    after: [
      'Give a row only for something new or changed since then: a meeting or call that took place, a new request, a request that was answered (repeat its row with the new status and the same day in Asked on), a new stage or amount, a person who came or left.',
      '',
    ],
  }),
];
