import { describe, expect, it } from 'vitest';
import { kindInName, partsOf, repeatsOf, titlesOf } from './kind.js';
import { paperOfGrid, paperOfPdf } from './paper.js';
import { gridOf, left, page, pdfOf, right } from './test/papers.js';

/** The kind each line would title a paper as, or null. */
async function kindsOf(...lines: string[]): Promise<(string | null)[]> {
  return Promise.all(
    lines.map(async (line) => {
      const paper = paperOfPdf(await pdfOf(page((p) => p.text(line))));
      return titlesOf(paper)[0]?.kind ?? null;
    }),
  );
}

/** The papers of a file whose pages each start with some lines. */
async function partsIn(...pages: string[][]): Promise<string[]> {
  const paper = paperOfPdf(
    await pdfOf(
      ...pages.map((lines) =>
        page((p) => {
          for (const line of lines) p.text(line);
        }),
      ),
    ),
  );
  return partsOf(paper, titlesOf(paper)).map(
    ({ title, from, to }) => `${title.kind} ${String(from)}-${String(to)} "${title.text}"`,
  );
}

describe('the kind of a paper from its title', () => {
  it('knows the titles of a statement', async () => {
    const titles = [
      'Capital Account Statement',
      'CAPITAL ACCOUNT STATEMENT',
      "Partner's Capital Statement",
      "Statement of Partners' Capital",
      "Statement of Partner's Capital Account",
      'Statement of Capital Account',
      'Statement of Investor Accounts',
      'Investor Statement',
      'Statement of Account',
      'PCAP - June 30, 2026',
      'Net Asset Value Statement',
      "Statement of Changes in Partners' Capital",
      'Capital Account Summary',
      'Q2 2026 Capital Account Statement',
      'Example Growth Partners III, L.P. - Capital Account Statement',
      'RE: Capital Account Statement as of June 30, 2026',
      "Schedule of Partners' Capital",
      "Partners' Capital Accounts",
      "Statement of Changes in Individual Partners' Capital",
      "Statement of Changes in Members' Equity",
      'Statement of Changes in Net Assets',
      'Partner Statement',
    ];
    expect(await kindsOf(...titles)).toEqual(titles.map(() => 'capital_account'));
  });

  it('knows the titles of a call', async () => {
    const titles = [
      'Capital Call Notice',
      'CAPITAL CALL NOTICE NO. 7',
      'Notice of Capital Call',
      'Drawdown Notice',
      'Notice of Drawdown No. 12',
      'Capital Call #7',
      'Call for Capital',
      'Funding Notice',
      'Notice of Capital Contribution',
      'RE: Example Growth Partners III, L.P. - Capital Call Notice No. 7',
      'Capital Call and Distribution Notice',
      'Capital Call and Return of Capital Notice',
      'Draw-Down Notice',
      'Drawdown No. 12',
      'Advice of Drawdown',
      'Notice of Funding',
    ];
    expect(await kindsOf(...titles)).toEqual(titles.map(() => 'capital_call'));
  });

  it('knows the titles of a distribution', async () => {
    const titles = [
      'Distribution Notice',
      'Notice of Distribution',
      'Distribution Notice No. 4',
      'Notice of Cash Distribution',
      'Distribution Advice',
      'Distribution No. 4',
      'Subject: Distribution of Proceeds from Trial Cedar Holdings',
      'Advice of Distribution',
      'Distribution Notification',
      'Distribution of Sale Proceeds',
      'Notice of Income Distribution',
      '12th Distribution',
      'Notice of Proceeds',
      'Dividend Notice',
      'Repayment Notice',
    ];
    expect(await kindsOf(...titles)).toEqual(titles.map(() => 'distribution'));
  });

  it('takes capital that comes back for a distribution, though its title says "Capital Notice"', async () => {
    const titles = [
      'Return of Capital Notice',
      'Notice of Return of Capital',
      'Return of Excess Capital Call',
      'RE: Example Growth Partners III, L.P. - Refund of Capital Contributions',
    ];
    expect(await kindsOf(...titles)).toEqual(titles.map(() => 'distribution'));
  });

  it('knows the titles of a report', async () => {
    const titles = [
      'Quarterly Report',
      'Q2 2026 Investor Report',
      'Q2 2026 Report',
      'Second Quarter 2026 Update',
      'Report to Limited Partners',
      'Portfolio Company Update',
      'Quarterly Letter',
      'Fund Performance Summary',
      'Annual Report 2025',
      'Trial Cedar Holdings - Quarterly Financial Update',
      'Quarterly Valuation Report',
    ];
    expect(await kindsOf(...titles)).toEqual(titles.map(() => 'report'));
  });

  it('takes no sentence, no list of contents and no other paper for a title', async () => {
    const others = [
      'Please find enclosed the capital call notice for the quarter.',
      'the capital account statement is attached',
      'Capital calls and distributions',
      'Annual General Meeting',
      'Subscription Agreement',
      'Schedule K-1',
      'Limited Partnership Agreement',
      'Private Placement Memorandum',
    ];
    expect(await kindsOf(...others)).toEqual(others.map(() => null));
    const contents = paperOfPdf(
      await pdfOf(
        page((p) => {
          p.text('Contents');
          p.rowAt([left(54), right(558)], ['Capital Account Statement', '12']);
        }),
      ),
    );
    expect(titlesOf(contents)).toEqual([]);
  });

  it('counts no time and no dash among the words of a title, and takes no sentence for one', async () => {
    const quarter = 'for the quarter ended September 30, 2026';
    expect(
      await kindsOf(
        `Capital Account Statement for Sample Beach Co-Invest I, L.P. ${quarter}`,
        'Example Growth Partners III, L.P. - Capital Account Statement - Sample Beach Co-Invest I, L.P. - September 30, 2026',
        `Please find enclosed the capital account statement of the Fund ${quarter} with the notes`,
        `The capital account statement of the Fund ${quarter} together with the`,
        `You received the capital account statement of the Fund ${quarter}, and a letter`,
      ),
    ).toEqual(['capital_account', 'capital_account', null, null, null]);
  });

  it('reads a title broken over two lines and one set letter by letter', async () => {
    expect(await partsIn(["Statement of Partners'", 'Capital Account'])).toEqual([
      'capital_account 1-1 "Statement of Partners\' Capital Account"',
    ]);
    expect(await kindsOf('C A P I T A L  C A L L  N O T I C E')).toEqual(['capital_call']);
  });

  it('says when a title sets a call off against a distribution', async () => {
    const paper = paperOfPdf(
      await pdfOf(page((p) => p.text('Capital Call and Distribution Notice'))),
    );
    expect(titlesOf(paper)[0]?.netted).toBe(true);
  });

  it('parts a file that holds several papers', async () => {
    expect(
      await partsIn(
        ['Example Growth Partners III', 'Quarterly Report'],
        ["Statement of changes in partners' capital"],
        ['Schedule of investments'],
        ['Capital Account Statement', 'Sample Beach Co-Invest I'],
        ['Notes'],
      ),
    ).toEqual(['report 1-3 "Quarterly Report"', 'capital_account 4-5 "Capital Account Statement"']);
  });

  it('takes a statement behind a letter, and one under the head of a report', async () => {
    expect(await partsIn(['Dear Investor', 'Kind regards'], ['Capital Account Statement'])).toEqual(
      ['capital_account 1-2 "Capital Account Statement"'],
    );
    expect(
      await partsIn(['Quarterly Report', 'June 30, 2026', 'Capital Account Statement']),
    ).toEqual(['capital_account 1-1 "Capital Account Statement"']);
  });
});

describe('the title of a sheet', () => {
  it('is found again further down, in its own column and beside no amount', () => {
    const paper = paperOfGrid(
      gridOf('Q2', [
        ['Capital account statement as of June 30, 2026'],
        ['Capital account statement', '#2140000'],
        ['', 'Capital account statement'],
        ['Closing balance', '#2140000'],
        ['CAPITAL ACCOUNT STATEMENT AS OF MARCH 31, 2026'],
        ['Capital call notice'],
        ['Capital account statement'],
      ]),
    );
    const [title] = titlesOf(paper);
    expect(title).toMatchObject({ kind: 'capital_account', at: 0 });
    expect(repeatsOf(paper, title!)).toEqual([4, 6]);
  });

  it.each([
    ['PCAP_Q2_2026', 'capital_account'],
    ['Capital account statement', 'capital_account'],
    ['Capital-call-notice-7', 'capital_call'],
    ['Distribution notice', 'distribution'],
    ['Quarterly report', 'report'],
    ['Sheet1', null],
    ['Holdings', null],
    ['Commitments 2026', null],
  ])('is in the name of its tab or its file where it has none: %s', (name, kind) => {
    expect(kindInName(name)).toBe(kind);
  });
});
