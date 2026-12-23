import { describe, expect, it } from 'vitest';
import {
  block,
  columnLines,
  drawnSheet,
  readSheets,
  rowLines,
  saidLines,
  sheetOf,
  skippedLines,
} from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * A person on record belongs to a sponsor. A working group list made sponsors of the lawyers and
 * the lender, a list of our providers of the bank and the auditor, and the people of our clients
 * waited for a sponsor.
 */

const read = (tab: string, lines: string, file = 'Sample file.xlsx'): BookFileReading =>
  readSheets(drawnSheet(tab, `\n${lines.trim()}\n`), [], file);
/** The rows left out because of whose people they are. */
const leftOut = (reading: BookFileReading): string[] =>
  skippedLines(sheetOf(reading)).filter((line) => line.includes('only people at sponsors'));
/** Who is read, with the firm: "Sample Anders, Example Growth Partners". */
const people = ({ rows }: BookFileReading): string[] =>
  rows.map(({ kind, values }) =>
    kind === 'contact'
      ? `${values.fullName ?? 'none'}, ${values.sponsor ?? 'none'}`
      : `${kind} ${JSON.stringify(values)}`,
  );

describe('people who are not at a sponsor', () => {
  it('leaves out the other sides of a working group list, each with its role', () => {
    const reading = read(
      'WGL',
      `
Trial Birch - working group list
Draft of 2026-11-18, changes to TM please

Name | Firm | Role | Email | Phone
Sample Anders | Example Growth Partners | Sponsor | anders@example.com | +1 555 0100
Demo Okafor | Example Growth Partners | Sponsor | okafor@example.com | +1 555 0101
Mock Herrera | Demo Counsel LLP | Sponsor counsel | herrera@example.org | +1 555 0140
Placeholder Moreau | Trial Legal LLP | Our counsel | moreau@example.net | +1 555 0162
Sample Tanaka | Mock Direct Lending | Lender | tanaka@example.org | +1 555 0170
Demo Whitfield | Sample Audit LLP | Financial DD | whitfield@example.net | +1 555 0188
Trial Birch Management | Trial Birch Holdings | CFO | cfo@example.com | +1 555 0190`,
    );
    expect(people(reading)).toEqual([
      'Sample Anders, Example Growth Partners',
      'Demo Okafor, Example Growth Partners',
    ]);
    expect(leftOut(reading)).toEqual(
      block(`
        7: Column C, "Role", says "Sponsor counsel", and only people at sponsors are kept.
        8: Column C, "Role", says "Our counsel", and only people at sponsors are kept.
        9: Column C, "Role", says "Lender", and only people at sponsors are kept.
        10: Column C, "Role", says "Financial DD", and only people at sponsors are kept.
        11: Column C, "Role", says "CFO", and only people at sponsors are kept.
      `),
    );
    // "Sponsor" is a side and no job.
    expect(columnLines(sheetOf(reading))).toContain('C Role: none');
    expect(saidLines(sheetOf(reading)).join('\n')).toContain(
      'Column C, "Role", is not read: it says whose side each person is on.',
    );
  });

  it('ends the people of the sponsor at the line of the next side', () => {
    const reading = read(
      'WGL',
      `
Party | Name | Title | Email | Phone
SPONSOR: Example Growth Partners | | | |
 | Sample Anders | Partner | anders@example.com | +1 555 0100
 | Demo Okafor | Vice President | okafor@example.com | +1 555 0101
SPONSOR COUNSEL: Demo Counsel LLP | | | |
 | Mock Herrera | Partner | herrera@example.org | +1 555 0140
LENDER: Mock Direct Lending | | | |
 | Sample Tanaka | Director | tanaka@example.org | +1 555 0170`,
    );
    expect(people(reading)).toEqual([
      'Sample Anders, Example Growth Partners',
      'Demo Okafor, Example Growth Partners',
    ]);
    expect(leftOut(reading)).toEqual([
      '6: Row 5 over it says "SPONSOR COUNSEL: Demo Counsel LLP", and only people at sponsors are kept.',
      '8: Row 7 over it says "LENDER: Mock Direct Lending", and only people at sponsors are kept.',
    ]);
  });

  it('takes a side that is written once for all of its people', () => {
    const reading = read(
      'Contacts',
      `
Side | Firm | Name | Title | Email
GP | Example Growth Partners | Sample Anders | Partner | anders@example.com
 | Example Growth Partners | Demo Okafor | Vice President | okafor@example.com
Lender | Mock Direct Lending | Sample Tanaka | Director | tanaka@example.org
 | Mock Direct Lending | Trial Novak | Associate | novak@example.org
Auditors | Sample Audit LLP | Demo Whitfield | Partner | whitfield@example.net`,
    );
    expect(people(reading)).toEqual([
      'Sample Anders, Example Growth Partners',
      'Demo Okafor, Example Growth Partners',
    ]);
  });

  it('reads nobody from a list of those who work for us', () => {
    const reading = read(
      'Who to call',
      `
Who to call, and for what

Firm | Role | Contact | Title | Email | Direct line | Vehicles covered
Mock Fund Services | Administrator | Demo Alvarez | Client service manager | alvarez@example.net | +1 555 0101 | All
Placeholder Audit LLP | Auditor | Sample Okafor | Partner | okafor@example.net | +1 555 0140 | All
Demo Legal LLP | Fund counsel | Mock Jensen | Of counsel | jensen@example.net | +1 555 0177 | Co-Invest II, CV I
Sample National Bank | Bank | Demo Castellano | Relationship manager | castellano@example.net | +1 555 0190 | Co-Invest I and II
Sample Tax Advisors | Tax (K-1s) | Example Novak | Senior manager | novak@example.net | +1 555 0133 | All`,
    );
    expect(rowLines(reading)).toEqual([]);
    expect(sheetOf(reading)).toMatchObject({ use: false, kind: null, confidence: 'sure' });
    expect(saidLines(sheetOf(reading))).toEqual([
      'note B4: Column B, "Role", says "Administrator", "Auditor" and "Fund counsel" and more, and only people at sponsors are kept, so nothing on it is read. If its people are at sponsors all the same, say that they are contacts.',
    ]);
  });

  it('knows a firm of another trade by its name', () => {
    const reading = read(
      'Contacts',
      `
Name | Firm | Title | Email
Sample Anders | Example Growth Partners | Partner | anders@example.com
Mock Herrera | Demo Legal LLP | Partner | herrera@example.org
Demo Whitfield | Sample Audit LLP | Senior Manager | whitfield@example.net
Trial Castellano | Sample National Bank, N.A. | Relationship Manager | castellano@example.org`,
    );
    expect(people(reading)).toEqual(['Sample Anders, Example Growth Partners']);
    expect(leftOut(reading)).toEqual(
      block(`
        3: Column B, "Firm", says "Demo Legal LLP", and only people at sponsors are kept.
        4: Column B, "Firm", says "Sample Audit LLP", and only people at sponsors are kept.
        5: Column B, "Firm", says "Sample National Bank, N.A.", and only people at sponsors are kept.
      `),
    );
  });

  it('teaches the rest of the file no sponsor by the firm of a lawyer', () => {
    const reading = readSheets([
      drawnSheet(
        'Contacts',
        `
Name | Firm | Role | Email
Sample Anders | Example Growth Partners | Sponsor | anders@example.com
Mock Herrera | Trial Herrera Partners | Sponsor counsel | herrera@example.org
`,
      ),
      drawnSheet(
        'Pipeline',
        `
Trial Herrera Partners | |
Deal | Stage | Received
Project Sample Birch | IC | 2026-10-01
Project Trial Heron | Screening | 2026-11-12
`,
      ),
    ]);
    expect(rowLines(reading, 'Pipeline')).toHaveLength(2);
    expect(JSON.stringify(reading.rows)).not.toContain('Trial Herrera Partners');
  });

  it('says that the people of clients have no place', () => {
    for (const lines of [
      `Client | Contact | Title | Email | Phone | Reports to receive | Notes
Sample Teachers Pension Plan | Sample Ortega | Director, Private Markets | ortega@example.org | +1 555 0110 | Quarterly report | Prefers calls
Demo Municipal Employees Retirement | Demo Reyes | CIO | reyes@example.org | +1 555 0120 | Capital account |`,
      `Notice of call 7: who gets it | | | |

Client | Contact | Email | Notice sent | Money in
Sample Teachers Pension Plan | Demo Alvarez | alvarez@example.org | 2026-10-02 | 2026-10-16
Mock County Pension Fund | Sample Okafor | okafor@example.org | 2026-10-02 |`,
      `Investor | Name | E-mail address
Sample Teachers Pension Plan | Demo Alvarez | alvarez@example.org
Mock County Pension Fund | Sample Okafor | okafor@example.org`,
    ]) {
      const reading = read('Mailing list', lines);
      expect(rowLines(reading)).toEqual([]);
      expect(saidLines(sheetOf(reading))).toEqual([
        expect.stringMatching(
          /^note [A-Z]+\d+: By .+ this is a list of people at clients\. The people in the book are those at sponsors, so nothing on it is read\. If /,
        ),
      ]);
    }
  });

  it('knows a company and a client of the file as no sponsor', () => {
    const reading = readSheets([
      drawnSheet(
        'Schedule',
        `
Company | Vehicle | Cost | Fair value | As of
Trial Cedar Holdings | Sample Beach Co-Invest I | 25,000,000 | 31,000,000 | 2026-09-30
Trial Larkspur Software | Sample Beach Co-Invest I | 12,000,000 | 18,000,000 | 2026-09-30
`,
      ),
      drawnSheet(
        'People',
        `
Company | Contact | Title | Email
Trial Cedar Holdings | Sample Novak | CEO | novak@example.net
Example Growth Partners | Sample Anders | Partner | anders@example.com
Sample Teachers Pension Plan | Demo Alvarez | CIO | alvarez@example.org
`,
      ),
    ]);
    expect(rowLines(reading, 'People')).toHaveLength(1);
    expect(skippedLines(sheetOf(reading, 'People'))).toEqual([
      '2: Column A, "Company", says "Trial Cedar Holdings", and only people at sponsors are kept.',
      '4: Column A, "Company", says "Sample Teachers Pension Plan", and only people at sponsors are kept.',
    ]);
  });

  it('believes a sheet that says it lists our advisers or our providers', () => {
    for (const [tab, lines] of [
      [
        'Advisers',
        `Advisers we get deals from | | | | |
Name | Firm | Covers | Email | Deals sent 2026 | Last call
Sample Anders | Placeholder Advisory | Secondaries | anders@example.com | 4 | 2026-11-02
Demo Okafor | Mock Placement Group | Co-invest | okafor@example.com | 2 | 2026-10-12`,
      ],
      [
        'Our providers',
        `Firm | What they do | Contact | Email
Mock Fund Services | Fund administration | Demo Alvarez | alvarez@example.net
Trial Data Systems | Look-through data | Example Novak | novak@example.net`,
      ],
    ] as const) {
      const reading = read(tab, lines);
      expect(rowLines(reading)).toEqual([]);
      expect(saidLines(sheetOf(reading))).toEqual([
        expect.stringContaining('this is a list of people at firms that are no sponsors.'),
      ]);
    }
  });

  it('reads them where a person says that they are contacts', () => {
    const lines = `
Firm | Role | Name | Email
Demo Legal LLP | Fund counsel | Mock Jensen | jensen@example.net
Sample National Bank | Bank | Demo Castellano | castellano@example.net
`;
    const reading = readSheets(drawnSheet('People', lines), [
      { sheet: 'People', use: true, kind: 'contact' },
    ]);
    expect(people(reading)).toEqual([
      'Mock Jensen, Demo Legal LLP',
      'Demo Castellano, Sample National Bank',
    ]);
  });
});

/** Lists of people at sponsors, with how many of them are read. */
const AT_SPONSORS: readonly (readonly [is: string, count: number, lines: string, tab?: string])[] =
  [
    [
      'lawyers and accountants who work at the sponsor',
      5,
      `Name | Firm | Title | Email
Sample Anders | Example Growth Partners | General Counsel | anders@example.com
Demo Okafor | Trial Northgate | Senior Counsel | okafor@example.com
Mock Herrera | Trial Northgate | Legal Counsel & CCO | herrera@example.com
Trial Novak | Mock Lantern Capital | Fund Accountant | novak@example.com
Sample Tanaka | Mock Lantern Capital | Counsel | tanaka@example.com`,
    ],
    [
      'the functions of a sponsor',
      4,
      `Name | Sponsor | Function | Email
Sample Anders | Example Growth Partners | Investor relations | anders@example.com
Demo Okafor | Example Growth Partners | Legal | okafor@example.com
Mock Herrera | Trial Northgate | Tax | herrera@example.com
Trial Novak | Trial Northgate | Management | novak@example.com`,
    ],
    [
      'advisers of a sponsor beside its partners',
      3,
      `Name | Company | Job Title | E-mail Address | Categories
Sample Anders | Example Growth Partners | Partner | anders@example.com | GP
Demo Okafor | Mock Ridge Capital | Operating Adviser | okafor@example.com | GP
Mock Herrera | Trial Harbor Investments | Adviser | herrera@example.com | GP`,
    ],
    [
      'people under the name of each sponsor',
      3,
      `Name | Title | Email
Example Growth Partners | |
Sample Anders | Partner | anders@example.com
Demo Okafor | Fund Accountant | okafor@example.com
Trial Northgate Capital | |
Mock Herrera | CFO | herrera@example.com`,
      'People',
    ],
    [
      'who is asked first',
      3,
      `Sponsor | Contact | Role | Email | Phone | Covers | Last spoke
Example Ridge Partners | Sample Taylor | Portfolio reporting | taylor@example.com | +1 555 0150 | Dental | 2026-11-20
Example Harbor Capital | Sample Morgan | Investor relations | morgan@example.com | +1 555 0151 | All | 2026-10-02
Mock Lantern Capital | Sample Casey | Finance | casey@example.com | | | 2026-09-14`,
    ],
    [
      'sponsors whose names have a word of another trade',
      5,
      `Name | Sponsor | Title | Email
Sample Anders | Riverbank Capital Partners | Partner | anders@example.com
Demo Okafor | Trial Law Street Equity | Partner | okafor@example.com
Mock Herrera | Mock Insurance Capital | Partner | herrera@example.com
Trial Novak | Sample Merchant Bank Private Equity | Partner | novak@example.com
Sample Tanaka | Example Growth Advisors | Partner | tanaka@example.com`,
    ],
    [
      'managers by their job',
      3,
      `Name | Manager | Role | Email | Phone
Sample Harlan | Example Ridgeline Partners | Manager | harlan@example.com | +1 555 0130
Trial Lindqvist | Trial Northgate Capital | Senior Manager | lindqvist@example.com | +1 555 0131
Mock Ferrante | Mock Alder Equity | Managing Partner | ferrante@example.com | +1 555 0132`,
    ],
    [
      'which of the people comes first',
      3,
      `Name | Firm | Type | Title | Email
Sample Anders | Example Growth Partners | Primary | Partner | anders@example.com
Demo Okafor | Example Growth Partners | Secondary | Associate | okafor@example.com
Mock Herrera | Trial Northgate | Primary | CFO | herrera@example.com`,
    ],
    [
      'a list where everybody is at a sponsor',
      2,
      `Name | Firm | Type | Title | Email
Sample Anders | Example Growth Partners | Sponsor | Partner | anders@example.com
Mock Herrera | Trial Northgate | Sponsor | CFO | herrera@example.com`,
    ],
    [
      'the first person at each sponsor in a list of them',
      2,
      `Sponsor | Main contact | Contact email | Contact title
Example Growth Partners | Sample Anders | anders@example.com | Partner
Trial Northgate Capital | Mock Herrera | herrera@example.com | CFO`,
    ],
  ];

describe('people at sponsors', () => {
  it.each(AT_SPONSORS.map(([is, ...rest]) => [is, rest] as const))('stay: %s', (_is, one) => {
    const [count, lines, tab = 'GP contacts'] = one;
    const reading = read(tab, lines, `${tab}.xlsx`);
    expect(people(reading)).toHaveLength(count);
    expect(people(reading).every((line) => !line.startsWith('contact'))).toBe(true);
    expect(leftOut(reading)).toEqual([]);
  });

  it('stay where the list of sponsors has a firm whose name sounds like a bank', () => {
    const reading = readSheets([
      drawnSheet(
        'Sponsors',
        `
Sponsor | Tier | Region
Example Growth Partners | 1 | North America
Trial Merchant Bank | 2 | Europe
`,
      ),
      drawnSheet(
        'People',
        `
Name | Sponsor | Title | Email
Sample Anders | Example Growth Partners | Partner | anders@example.com
Mock Herrera | Trial Merchant Bank | Partner | herrera@example.com
`,
      ),
    ]);
    expect(rowLines(reading, 'People')).toHaveLength(2);
  });
});
