import { describe, expect, it } from 'vitest';
import { bankLines } from './bank.js';
import { partsOf, titlesOf } from './kind.js';
import { namesOf } from './names.js';
import { paperOfPdf } from './paper.js';
import { sheetOf } from './sheet.js';
import type { PaperKind } from './figures.js';
import { stripsOf } from './strips.js';
import { center, left, page, pdfOf, right } from './test/papers.js';
import type { Page } from './test/papers.js';
import { PAY_TO } from './test/pay-to.js';
import { ACCOUNT_WORDS } from './vocabulary.js';

/** The names of one page, those that are not sure with a question mark, as "role: name (quote)". */
async function names(
  draw: (page: Page) => void,
  kind: PaperKind = 'capital_account',
): Promise<string[]> {
  const paper = paperOfPdf(await pdfOf(page(draw)));
  const sheet = sheetOf(paper, ACCOUNT_WORDS);
  const read = namesOf({
    sheet,
    strips: stripsOf(sheet),
    title: partsOf(paper, titlesOf(paper))[0]?.title ?? null,
    kind,
    bank: bankLines(sheet.lines),
  });
  return Object.entries(read).flatMap(([role, { value, quote, sure }]) =>
    value === null ? [] : [`${role}${sure ? '' : '?'}: ${String(value)} (${String(quote)})`],
  );
}

describe('the names on a paper', () => {
  it('reads names behind their labels, in one text and in two', async () => {
    expect(
      await names((p) => {
        p.text('Fund: Example Growth Partners III, L.P.');
        p.rowAt([left(54), left(200)], ['Limited Partner', 'Sample Beach Co-Invest I, L.P.']);
        p.rowAt([left(54), left(200)], ['General Partner:', 'Example Growth GP III, LLC']);
        p.text('Capital Account Statement');
      }),
    ).toEqual([
      'fund: Example Growth Partners III, L.P. (Fund: Example Growth Partners III, L.P.)',
      'investor: Sample Beach Co-Invest I, L.P. (Limited Partner Sample Beach Co-Invest I, L.P.)',
      'manager: Example Growth GP III, LLC (General Partner: Example Growth GP III, LLC)',
    ]);
  });

  it('takes no words over a column for the end of the name above them', async () => {
    const stops = [left(60), right(290), right(390), right(480), right(570)];
    const small = { size: 8 };
    expect(
      await names((p) => {
        for (const line of [
          'Example Ridge Buyout Fund V, LP',
          'Statement of Capital Account',
          'Q4 2025',
          '(USD in millions)',
          'Partner: Sample Beach Fund of Funds II, L.P.',
        ])
          p.rowAt([center(306)], [line], small);
        p.rowAt([center(320), center(510)], ["Investor's share", 'All partners'], small);
        p.rowAt(stops, ['', 'This quarter', 'Year to date', 'This quarter', 'Year to date'], small);
        p.rowAt(stops, ['Beginning NAV', '$9.4', '$8.9', '$188.0', '$178.0'], small);
        p.rowAt(stops, ['Paid-in capital', '0.7', '1.3', '14.0', '26.0'], small);
        p.rowAt(stops, ['Net investment gain', '0.4', '0.3', '8.0', '6.0'], small);
        p.rowAt(stops, ['Ending NAV', '$10.5', '$10.5', '$210.0', '$210.0'], small);
      }),
    ).toEqual([
      'fund: Example Ridge Buyout Fund V, LP (Example Ridge Buyout Fund V, LP)',
      'investor: Sample Beach Fund of Funds II, L.P. (Partner: Sample Beach Fund of Funds II, L.P.)',
    ]);
  });

  it('takes the words of a title for nobody\u2019s name', async () => {
    for (const title of ['Investor Capital Account Statement', 'Limited Partner Statement'])
      expect(
        await names((p) => {
          p.text('Example Ridge Buyout Fund V, LP');
          p.text(title);
          p.text('Prepared for: Sample Beach Co-Invest I, L.P.');
        }),
      ).toEqual([
        'fund: Example Ridge Buyout Fund V, LP (Example Ridge Buyout Fund V, LP)',
        'investor: Sample Beach Co-Invest I, L.P. (Prepared for: Sample Beach Co-Invest I, L.P.)',
      ]);
  });

  it.each(['Portfolio Company Profile', 'Company Fact Sheet', 'Investment Tear Sheet'])(
    'takes the title "%s" for the name of no company',
    async (title) => {
      const said = await names((p) => {
        p.text('Trial Juniper Logistics, Inc.');
        p.text(title);
        p.text('As of September 30, 2026');
        p.stops([left(72), right(440)]);
        p.row('LTM revenue', '184.2');
        p.row('Net debt', '122.5');
      }, 'company_report');
      expect(said.filter((name) => name.includes(title))).toEqual([]);
    },
  );

  it('keeps the end of a fund\u2019s name out of the title under it', async () => {
    for (const lines of [
      ['Example Ridge Buyout Fund V, LP', 'Statement of Capital Account'],
      ['Example Ridge Buyout Fund V, LP Statement of Capital Account'],
      ['Example Ridge Buyout Fund V LP - Statement of Account'],
    ])
      expect(
        (
          await names((p) => {
            for (const line of lines) p.text(line);
            p.text('Investor: Sample Beach Co-Invest I, L.P.');
          })
        ).map((name) => name.replace(/ \(.*/, '')),
      ).toEqual([
        `fund: ${(lines[0] ?? '').replace(/(LP).*/, '$1')}`,
        'investor: Sample Beach Co-Invest I, L.P.',
      ]);
  });

  it('cuts off what stands behind a name', async () => {
    expect(
      await names((p) => {
        p.text('Capital Account Statement');
        p.text('Prepared for Sample Beach Co-Invest I, reference INV-0003');
        p.text('Fund Name: Example Growth Partners III, L.P. (the "Fund")');
      }),
    ).toEqual([
      'fund: Example Growth Partners III, L.P. (Fund Name: Example Growth Partners III, L.P.)',
      'investor: Sample Beach Co-Invest I (Prepared for Sample Beach Co-Invest I)',
    ]);
  });

  it('reads names under the labels of a row of fields', async () => {
    expect(
      await names((p) => {
        p.text('Capital Account Statement');
        p.rowAt([left(54), left(260), left(460)], ['Fund Name', 'Investor Name', 'Statement date']);
        p.rowAt(
          [left(54), left(260), left(460)],
          ['Example Growth Partners III', 'Sample Beach Co-Invest I', 'June 30, 2026'],
        );
      }),
    ).toEqual([
      'fund: Example Growth Partners III (Example Growth Partners III)',
      'investor: Sample Beach Co-Invest I (Sample Beach Co-Invest I)',
    ]);
  });

  it('reads the names a letter gives words of their own', async () => {
    expect(
      await names((p) => {
        p.text('RE: Capital Call Notice No. 7');
        p.text(
          'Pursuant to the agreement of Example Growth Partners III, L.P. (the "Fund"), Example Growth GP III,',
        );
        p.text(
          'LLC (the "General Partner") hereby calls capital from Sample Beach Co-Invest I, L.P. (the "Investor").',
        );
      }),
    ).toEqual([
      'fund: Example Growth Partners III, L.P. (Example Growth Partners III, L.P.)',
      'investor: Sample Beach Co-Invest I, L.P. (Sample Beach Co-Invest I, L.P.)',
      'manager: Example Growth GP III, LLC (Example Growth GP III, LLC)',
    ]);
  });

  it('takes a name out of the agreement or the office it stands behind', async () => {
    expect(
      await names((p) => {
        p.text('RE: Capital Call Notice No. 9');
        p.text(
          'Pursuant to Section 3.2 of the Amended and Restated Agreement of Limited Partnership',
        );
        p.text(
          'of Example Birch Growth Fund II, L.P. (the "Partnership"), Example Birch Management LLC,',
        );
        p.text('as General Partner of Example Birch Growth Fund II, L.P., calls capital from the');
        p.text('Limited Partners, among them the Pension Fund of Sample City (the "Investor").');
      }),
    ).toEqual([
      'fund: Example Birch Growth Fund II, L.P. (Example Birch Growth Fund II, L.P.)',
      'investor: Pension Fund of Sample City (Pension Fund of Sample City)',
    ]);
  });

  it('reads the manager from the signature and the fund from the subject', async () => {
    expect(
      await names((p) => {
        p.text('Re: Example Growth Partners III, L.P. - Capital Call Notice No. 7');
        p.text('Sincerely,');
        p.text('By: Example Growth GP III, LLC, its general partner');
      }),
    ).toEqual([
      'fund: Example Growth Partners III, L.P. (Re: Example Growth Partners III, L.P. - Capital Call Notice No. 7)',
      'manager: Example Growth GP III, LLC (By: Example Growth GP III, LLC, its general partner)',
    ]);
  });

  it('says that a name at the head of the paper is not sure', async () => {
    expect(
      await names((p) => {
        p.text('Example Growth Partners III, L.P.');
        p.text('Capital Account Statement');
        p.text('For the quarter ended June 30, 2026');
        p.text('Sample Beach Co-Invest I, L.P.');
        p.text('100 Example Street, Suite 400');
        p.text('Sample City, NY 10001');
      }),
    ).toEqual([
      'fund?: Example Growth Partners III, L.P. (Example Growth Partners III, L.P.)',
      'investor?: Sample Beach Co-Invest I, L.P. (Sample Beach Co-Invest I, L.P.)',
    ]);
  });

  it('does not take the end of a name on the next line for a label of its own', async () => {
    expect(
      await names((p) => {
        p.stops([left(60), left(240), left(420)]);
        p.row('FUND', 'INVESTOR', 'CURRENCY');
        p.row('Example Growth Partners III,', 'Sample Beach Co-Invest I, L.P.', 'USD');
        p.row('L.P.');
        p.text('Capital account activity', { x: 60 });
      }),
    ).toEqual([
      'fund: Example Growth Partners III, L.P. (Example Growth Partners III)',
      'investor: Sample Beach Co-Invest I, L.P. (Sample Beach Co-Invest I, L.P.)',
    ]);
  });

  it('reads on where a name goes on in the next line', async () => {
    expect(
      await names((p) => {
        p.text('Capital Account Statement');
        const stops = [left(54), left(150), left(340), left(440)];
        p.rowAt(stops, [
          'Partnership',
          'Example Growth Partners',
          'Statement date',
          'July 1, 2026',
        ]);
        p.rowAt(stops, ['', 'III, L.P.']);
        p.rowAt(stops, ['Limited Partner', 'Sample Beach Private Equity Fund of', 'Due date']);
        p.rowAt(stops, ['', 'Funds II, L.P.']);
        p.rowAt(stops, ['General Partner', 'Example Growth GP III', 'Currency', 'USD']);
        p.rowAt(stops, ['', '100 Example Street']);
      }),
    ).toEqual([
      'fund: Example Growth Partners III, L.P. (Partnership Example Growth Partners)',
      'investor: Sample Beach Private Equity Fund of Funds II, L.P. (Limited Partner Sample Beach Private Equity Fund of)',
      'manager: Example Growth GP III (General Partner Example Growth GP III)',
    ]);
    // Two names, one under the other, stay two.
    expect(
      await names((p) => {
        p.text('Capital Account Statement');
        p.text('Investor: Sample Beach Co-Invest I, L.P.');
        p.text('Example Growth Partners III, L.P.');
      }),
    ).toEqual([
      'fund: Example Growth Partners III, L.P. (Example Growth Partners III, L.P.)',
      'investor: Sample Beach Co-Invest I, L.P. (Investor: Sample Beach Co-Invest I, L.P.)',
    ]);
    expect(
      await names((p) => {
        p.middle('Example Growth and Income Opportunities Partners III,');
        p.middle('L.P.');
        p.middle('Capital Account Statement');
        p.text('Investor: Sample Beach Co-Invest I, L.P.');
      }),
    ).toEqual([
      'fund: Example Growth and Income Opportunities Partners III, L.P. (Example Growth and Income Opportunities Partners III,)',
      'investor: Sample Beach Co-Invest I, L.P. (Investor: Sample Beach Co-Invest I, L.P.)',
    ]);
  });

  it('leaves what is said about a company out of its name', async () => {
    expect(
      await names((p) => {
        p.text('Capital Call Notice');
        p.row(
          'Investment in Trial Cedar Holdings, Inc., including transaction costs',
          '312,500.00',
        );
      }, 'capital_call'),
    ).toEqual([
      'company: Trial Cedar Holdings, Inc. (Investment in Trial Cedar Holdings, Inc., including transaction costs)',
    ]);
    expect(
      await names((p) => {
        p.text('Capital Call Notice');
        p.text('Follow-on investment in Trial Cedar Holdings,');
        p.row('Inc. (net of bridge financing)', '312,500.00');
      }, 'capital_call'),
    ).toEqual([
      'company: Trial Cedar Holdings, Inc. (Follow-on investment in Trial Cedar Holdings,)',
    ]);
  });

  it('takes no words that say what money is for, for a company', async () => {
    expect(
      await names((p) => {
        p.text('Capital Call Notice');
        p.text('Investments: For Capital Calls to Finance Purchases');
        p.row('Investments - To Repay Subscription Facility Balances', '312,500.00');
      }, 'capital_call'),
    ).toEqual([]);
  });

  it('is sure of a numbered fund that stands alone over its own report', async () => {
    const report = (p: Page): void => {
      p.text('Example Growth Partners III, L.P.');
      p.text('Quarterly Report');
      p.text('June 30, 2026 (in millions of US dollars)');
    };
    expect(await names(report, 'fund_report')).toEqual([
      'fund: Example Growth Partners III, L.P. (Example Growth Partners III, L.P.)',
    ]);
    expect(await names(report, 'capital_account')).toEqual([
      'fund?: Example Growth Partners III, L.P. (Example Growth Partners III, L.P.)',
    ]);
  });

  it('takes the name in a title without the time in it', async () => {
    expect(
      await names((p) => {
        p.text('Example Growth Partners III, L.P.');
        p.text('Capital Account Statement (Q2 2026) for Sample Beach Co-Invest I, L.P.');
      }),
    ).toEqual([
      'fund: Example Growth Partners III, L.P. (Example Growth Partners III, L.P.)',
      'investor: Sample Beach Co-Invest I, L.P. (Capital Account Statement (Q2 2026) for Sample Beach Co-Invest I, L.P.)',
    ]);
  });

  it.each([
    'Capital Account Summary for',
    'Capital Account Activity Summary for',
    'Capital Account Balance Report for',
    'Capital Account Activity for',
    'Statement of Capital Account Activity for',
  ])('takes no word of the title "%s" into the name behind it', async (title) => {
    const said = await names((p) => {
      p.text('Example Growth Partners III, L.P.');
      p.text(`${title} Sample Beach Co-Invest I, L.P.`);
    });
    expect(said.map((name) => name.split(' (')[0])).toEqual([
      'fund: Example Growth Partners III, L.P.',
      'investor: Sample Beach Co-Invest I, L.P.',
    ]);
  });

  it.each([
    'for Sample Beach Co-Invest I, L.P. as of September 30, 2026',
    'of Sample Beach Co-Invest I, L.P. as at 30 September 2026',
    'of Sample Beach Co-Invest I, L.P. at 30 September 2026',
    'for Sample Beach Co-Invest I, L.P., September 30, 2026',
    'for Sample Beach Co-Invest I, L.P. - 09/30/2026',
    'for Sample Beach Co-Invest I, L.P. (September 30, 2026)',
    'for Sample Beach Co-Invest I, L.P. (as of September 30, 2026)',
    'for Sample Beach Co-Invest I, L.P. (Q3 2026)',
    'for Sample Beach Co-Invest I, L.P. for the quarter ended September 30, 2026',
    'for Sample Beach Co-Invest I, L.P. for the 9 months ended September 30, 2026',
    'for Sample Beach Co-Invest I, L.P. from July 1, 2026 to September 30, 2026',
    'as of September 30, 2026 for Sample Beach Co-Invest I, L.P.',
    'for the quarter ended September 30, 2026 for Sample Beach Co-Invest I, L.P.',
  ])('takes the name out of a title that gives the time as well: "%s"', async (rest) => {
    const said = await names((p) => {
      p.text('Example Growth Partners III, L.P.');
      p.text(`Capital Account Statement ${rest}`);
    });
    expect(said.map((name) => name.split(' (')[0])).toEqual([
      'fund: Example Growth Partners III, L.P.',
      'investor: Sample Beach Co-Invest I, L.P.',
    ]);
  });

  it.each([
    [
      'FUND',
      'Capital Account Statement',
      'Sample Beach Co-Invest I, L.P. as of September 30, 2026',
    ],
    ['FUND', 'Capital Account Statement', 'Sample Beach Co-Invest I, L.P. - September 30, 2026'],
    ['FUND', 'Capital Account Statement', 'Sample Beach Co-Invest I, L.P. (Q3 2026)'],
    ['FUND, September 30, 2026', 'Capital Account Statement for Sample Beach Co-Invest I, L.P.'],
    ['FUND', 'Limited Partner: Sample Beach Co-Invest I, L.P. as of September 30, 2026'],
    [
      'FUND',
      'Statement of Changes in Partner\u2019s Capital for the quarter ended September 30, 2026',
      'Sample Beach Co-Invest I, L.P.',
    ],
    [
      'FUND',
      'Capital Account Statement',
      'for the quarter ended September 30, 2026 and the period from January 1, 2026 to September 30, 2026',
      'Sample Beach Co-Invest I, L.P.',
    ],
    ['FUND', 'Capital Account Statement', 'for Sample Beach Co-Invest I, L.P.'],
    [
      'FUND',
      'Capital Account Statement as of September 30, 2026',
      'for Sample Beach Co-Invest I, L.P.',
    ],
    [
      'FUND',
      'Capital Account Statement',
      'for Sample Beach Co-Invest I, L.P. for the quarter ended September 30, 2026',
    ],
    ['FUND - Capital Account Statement - Sample Beach Co-Invest I, L.P. - September 30, 2026'],
  ])('takes the name out of a line that gives the time as well: %s', async (...heads) => {
    const said = await names((p) => {
      for (const head of heads) p.text(head.replace('FUND', 'Example Growth Partners III, L.P.'));
      p.row('Closing balance', '8,000,000');
    });
    expect(said.map((name) => name.replace('?', '').split(' (')[0])).toEqual([
      'fund: Example Growth Partners III, L.P.',
      'investor: Sample Beach Co-Invest I, L.P.',
    ]);
  });

  it.each([
    'Group results for the quarter ended September 30, 2026',
    'Exchange rates at September 30, 2026',
  ])('takes a heading with a time in it for no name: "%s"', async (heading) => {
    const said = await names((p) => {
      p.text('Trial Cedar Holdings');
      p.text('Quarterly Report');
      p.text(heading);
    }, 'company_report');
    expect(said.map((name) => name.replace('?', '').split(' (')[0])).toEqual([
      'company: Trial Cedar Holdings',
    ]);
  });

  it.each([
    'Quarterly Report on Trial Cedar Holdings for the quarter ended September 30, 2026',
    'Trial Cedar Holdings - Quarterly Report - September 30, 2026',
  ])('takes the company out of the title "%s"', async (title) => {
    const said = await names((p) => p.text(title), 'company_report');
    expect(said.map((name) => name.split(' (')[0])).toEqual(['company: Trial Cedar Holdings']);
  });

  it.each([
    ['Sample Beach Fund Three', 'as of September 30, 2026'],
    ['Sample Beach Fund 9', 'as of September 30, 2026'],
    ['Sample Beach Fund 2021, L.P.', 'as of September 30, 2026'],
    ['Sample Beach Fund 2021, L.P.', ''],
  ])('keeps every word of the name "%s" beside a time', async (name, time) => {
    const said = await names((p) => {
      p.text('Example Growth Partners III, L.P.');
      p.text(`Capital Account Statement for ${name} ${time}`.trim());
    });
    expect(said[1]?.split(' (')[0]).toBe(`investor: ${name}`);
  });

  describe('in the title of a notice', () => {
    const FUND = 'Example Growth Partners III, L.P.';
    const OURS = 'Sample Beach Co-Invest I, L.P.';
    /** The fund and the investor of a notice whose letterhead is the fund's own. */
    const titled = async (...lines: string[]): Promise<string[]> =>
      (
        await names((p) => {
          for (const line of lines) p.text(line);
          p.stops([left(72), right(500)]);
          p.row('Amount due', '$1,000,000');
        }, 'capital_call')
      ).map((name) => name.split(' (')[0] ?? '');

    it('takes whom a notice is to for the investor, and not for the fund', async () => {
      for (const lead of ['', 'Re: '])
        expect(await titled(FUND, `${lead}Capital Call Notice No. 7 to ${OURS}`)).toEqual([
          `fund: ${FUND}`,
          `investor: ${OURS}`,
        ]);
    });

    it('leaves the number of a notice out of the name behind it', async () => {
      for (const title of [
        `Capital Call Notice No. 7 - ${FUND}`,
        `Capital Call Notice No. 7 of ${FUND}`,
        `Drawdown Notice 7 in ${FUND}`,
        `Capital Call Notice to the Limited Partners of ${FUND}`,
      ])
        expect(await titled(title, `To: ${OURS}`)).toEqual([`fund: ${FUND}`, `investor: ${OURS}`]);
    });

    it('is not sure whether a notice "for" somebody names the fund or the investor', async () => {
      expect(await titled(`Capital Call Notice No. 7 for ${FUND}`, `To: ${OURS}`)).toEqual([
        `fund: ${FUND}`,
        `investor: ${OURS}`,
      ]);
      expect(await titled(FUND, `Capital Call Notice No. 7 for ${OURS}`)).toEqual([
        `fund?: ${FUND}`,
        `investor?: ${OURS}`,
      ]);
    });
  });

  it('takes the name over our own column for the investor', async () => {
    expect(
      await names((p) => {
        p.text('Example Growth Partners III Capital Account Statement');
        p.rowAt([right(420), right(558)], ['Sample Beach Co-Invest I', 'Total Fund']);
        p.rowAt([left(54), right(420), right(558)], ['Opening balance', '1,000,000', '40,000,000']);
        p.rowAt([left(54), right(420), right(558)], ['Net gain', '100,000', '4,000,000']);
        p.rowAt([left(54), right(420), right(558)], ['Closing balance', '1,100,000', '44,000,000']);
      }),
    ).toEqual([
      'fund: Example Growth Partners III (Example Growth Partners III Capital Account Statement)',
      'investor: Sample Beach Co-Invest I (Sample Beach Co-Invest I)',
    ]);
  });

  it('names nobody from what a card says under its figure', async () => {
    const stops = [center(110), center(260), center(410), center(530)];
    expect(
      await names((p) => {
        p.text('Capital Account Statement as of September 30, 2026');
        p.rowAt(stops, ['Commitment', 'Contributed', 'NAV', 'Unfunded'], { leading: 30 });
        p.rowAt(stops, ['$25.0m', '$17.5m', '$21.9m', '$7.5m'], { size: 14 });
        p.rowAt(stops, ['+15% vs PY', '+22% vs PY', '1.25x', '30%']);
      }),
    ).toEqual([]);
  });

  it('names nobody from the headings of two columns', async () => {
    expect(
      await names((p) => {
        p.stops([left(72), right(440), right(540)]);
        p.row('', 'Partnership', "LP's share");
        p.row('Beginning NAV', '955.0', '19.1');
        p.row('', 'Fund', "Investor's share");
        p.row('Ending NAV', '980.0', '19.6');
      }),
    ).toEqual([]);
  });

  it('names no company from the headings of a list of them', async () => {
    expect(
      await names((p) => {
        p.text('Quarterly Report');
        p.stops([left(72), left(240), right(440), right(540)]);
        p.row('Company', 'Country', 'Cost', 'Fair value');
        p.row('Trial Cedar Holdings', 'Spain', '61.2', '94.8');
        p.row('Example Fern Clinics', 'Austria', '55.4', '71.9');
        p.row('Total', null, '116.6', '166.7');
      }),
    ).toEqual([]);
  });

  it('names no company for a report on a fund, which is on none of those it holds', async () => {
    expect(
      await names((p) => {
        p.text('Quarterly Report');
        p.stops([left(72), right(330), right(440), right(540)]);
        p.row('Company', 'Original Cost', 'Remaining Cost', 'Fair Value');
        p.row('Trial Cedar Holdings', '61.2', '50.0', '94.8');
        p.row('Example Fern Clinics', '55.4', '55.4', '71.9');
      }, 'fund_report'),
    ).toEqual([]);
  });

  it('names the company at the head of the paper before what stands over its figures', async () => {
    const under = (...columns: string[]): Promise<string[]> =>
      names((p) => {
        const at = [left(72), ...columns.map((_, index) => right(320 + index * 110))];
        p.text('Trial Juniper Logistics, Inc.');
        p.text('Company Report');
        p.text('September 30, 2026');
        p.rowAt(at, ['', ...columns]);
        p.rowAt(at, ['LTM revenue', ...columns.map(() => '100.0')]);
        p.rowAt(at, ['LTM EBITDA', ...columns.map(() => '20.0')]);
      }, 'company_report');
    const company = ['company?: Trial Juniper Logistics, Inc. (Trial Juniper Logistics, Inc.)'];
    expect(await under('Northern Region')).toEqual(company);
    expect(await under('Retail', 'Wholesale')).toEqual(company);
  });

  it('names no investor from the funds over the columns of a report', async () => {
    const at = [left(72), right(340), right(540)];
    expect(
      await names((p) => {
        p.text('Sample Oak Buyout Fund IV, L.P.');
        p.text('Quarterly Report');
        p.text('September 30, 2026');
        p.rowAt(at, ['', 'Sample Oak Buyout Fund III, L.P.', 'Sample Oak Buyout Fund IV, L.P.']);
        p.rowAt(at, ['Commitments', '450.0', '600.0']);
        p.rowAt(at, ['Net asset value', '510.0', '439.6']);
      }, 'fund_report'),
    ).toEqual(['fund: Sample Oak Buyout Fund IV, L.P. (Sample Oak Buyout Fund IV, L.P.)']);
  });

  it('names nobody from a greeting to everybody', async () => {
    expect(
      await names((p) => {
        p.text('Quarterly Report');
        p.text('To: The Limited Partners');
        p.text('Dear Investor,');
        p.text('To Our Limited Partners');
      }),
    ).toEqual([]);
  });

  it('reads the company of a report, named or under the title', async () => {
    expect(
      await names((p) => {
        p.text('Example Growth Partners III');
        p.text('Quarterly Report');
        p.text('for the quarter ended 30 June 2026');
        p.text('Trial Cedar Analytics');
      }, 'company_report'),
    ).toEqual([
      'fund?: Example Growth Partners III (Example Growth Partners III)',
      'company?: Trial Cedar Analytics (Trial Cedar Analytics)',
    ]);
    expect(
      await names((p) => {
        p.text('Example Growth Partners III, L.P.');
        p.text('Trial Cedar Analytics, Inc.');
        p.text('Quarterly Report');
        p.text('All amounts in US$ thousands');
      }, 'company_report'),
    ).toEqual([
      'fund?: Example Growth Partners III, L.P. (Example Growth Partners III, L.P.)',
      'company?: Trial Cedar Analytics, Inc. (Trial Cedar Analytics, Inc.)',
    ]);
    expect(
      await names(
        (p) => p.rowAt([left(54), left(200)], ['Investment', 'Trial Cedar Holdings']),
        'capital_call',
      ),
    ).toEqual(['company: Trial Cedar Holdings (Investment Trial Cedar Holdings)']);
  });

  it.each([
    'Summary financials',
    'Operating results',
    'Financial highlights',
    'Key performance metrics',
    'Capitalisation and leverage',
    'Management discussion and analysis',
    'Trading update',
  ])('takes the heading "%s" for nobody\u2019s name', async (heading) => {
    expect(
      await names((p) => {
        p.text('Trial Cedar Holdings, Inc.');
        p.text('Quarterly Report');
        p.text('March 31, 2026');
        p.text(heading);
        p.row('LTM revenue', '275,919,800');
      }, 'company_report'),
    ).toEqual(['company?: Trial Cedar Holdings, Inc. (Trial Cedar Holdings, Inc.)']);
  });

  it('never takes a name from the lines that say where to pay', async () => {
    expect(
      await names((p) => {
        p.text('Capital Call Notice');
        p.rowAt([left(54), left(200)], ['Investor', 'Sample Beach Co-Invest I']);
        p.text('Wire instructions');
        p.rowAt([left(54), left(200)], ['Bank name', PAY_TO.bank]);
        p.rowAt([left(54), left(200)], ['ABA', PAY_TO.branch]);
        p.rowAt([left(54), left(200)], ['Account name', 'Example Growth Partners III Operating']);
        p.rowAt([left(54), left(200)], ['Account number', PAY_TO.account]);
        p.rowAt([left(54), left(200)], ['Fund', 'Example Growth Escrow']);
      }),
    ).toEqual(['investor: Sample Beach Co-Invest I (Investor Sample Beach Co-Invest I)']);
  });
});
