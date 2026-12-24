import { joinList } from '../lib/format.js';

/**
 * What investor relations knows about its clients, as the workbook has it that the team fills in
 * from its mail and files (docs/handoff/plan-86/people.md). A sheet, a heading and a word to choose
 * from stand here once: the workbook, the prompts and the page are made from them. The headings are
 * those of the workbook the team was given on 2026-12-24 and do not change; new ones go to the end.
 */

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
