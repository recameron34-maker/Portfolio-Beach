import { describe, expect, it } from 'vitest';
import { labelReader, mannerOf, readLines } from './lines.js';
import type { ReadLine } from './lines.js';
import { paperOfPdf } from './paper.js';
import { PAY_TO } from './test/pay-to.js';
import { left, page, pdfOf, right } from './test/papers.js';
import type { Page, PageOptions } from './test/papers.js';
import { ACCOUNT_WORDS, CALL_WORDS } from './vocabulary.js';

async function lines(
  draw: (page: Page) => void,
  options?: PageOptions,
  words = ACCOUNT_WORDS,
): Promise<ReadLine[]> {
  const paper = paperOfPdf(await pdfOf(page(draw, options)));
  const manner = mannerOf(paper);
  return readLines(paper, manner, labelReader(words, manner.order));
}

/** The pieces of each line: words as they stand, a figure as what it says. */
const brief = (read: ReadLine[]): string[][] =>
  read.map(({ pieces }) =>
    pieces.map(({ text, amount }) =>
      amount === null
        ? text
        : `= ${amount.value ?? 'nothing'}${amount.kind === 'plain' ? '' : ` ${amount.kind}`}`,
    ),
  );

describe('readLines', () => {
  it('tells the figures of a line from its words, wherever the paper parts them', async () => {
    const read = await lines((p) => {
      p.row('Capital contributions', '1,234,567');
      p.text('Net asset value: $20,940,000.00');
      p.text('Distributions (350,000)');
      p.text('Commitment 25');
    });
    expect(brief(read)).toEqual([
      ['Capital contributions', '= 1234567'],
      ['Net asset value:', '= 20940000.00'],
      ['Distributions', '= -350000'],
      ['Commitment', '= 25'],
    ]);
    expect(read.every((line) => line.figures)).toBe(true);
  });

  it('gives a currency sign that stands close behind a figure to the one it is set in front of', async () => {
    const read = await lines(
      (p) => {
        p.row('Beginning balance', '$', '4,126,000', '$', '3,901,000');
        p.text('');
        p.stops([left(72), right(400), right(500)]);
        p.row('Ending balance', '4,300,000 \u20ac', '4,300,000 \u20ac');
      },
      { stops: [left(72), left(340), right(400), left(405), right(500)] },
    );
    expect(read.map(({ pieces }) => pieces.slice(1).map(({ text }) => text))).toEqual([
      ['4,126,000', '3,901,000'],
      ['4,300,000 \u20ac', '4,300,000 \u20ac'],
    ]);
    expect(read[0]!.pieces[1]!.right).toBeLessThan(403);
    expect(read[0]!.pieces.slice(1).map(({ amount }) => amount?.currency)).toEqual(['$', '$']);
    expect(read[1]!.pieces[1]!.amount).toMatchObject({ value: '4300000', currency: 'EUR' });
  });

  it('takes the dash behind a day for the start of a time, and not for nothing', async () => {
    const read = await lines(
      (p) => {
        p.row('', '01.04.2026 -', 'April 1, 2026 -');
        p.row('Balance at June 30, 2026', '-', '-');
      },
      { stops: [left(72), right(400), right(500)] },
    );
    expect(brief(read)).toEqual([
      ['01.04.2026 -', 'April 1, 2026 -'],
      ['Balance at June 30, 2026', '= nothing', '= nothing'],
    ]);
    expect(read.map(({ figures }) => figures)).toEqual([false, true]);
  });

  it('takes the number of an account or a bank for no figure', async () => {
    const read = await lines((p) => {
      p.text(`ABA: ${PAY_TO.branch}`);
      p.text(`Sort code: 00-00-13 Account number: ${PAY_TO.account}`);
      p.row('Beneficiary account', PAY_TO.account);
      p.row('Bank debt', '1250');
    });
    expect(brief(read)).toEqual([
      [`ABA: ${PAY_TO.branch}`],
      [`Sort code: 00-00-13 Account number: ${PAY_TO.account}`],
      ['Beneficiary account', PAY_TO.account],
      ['Bank debt', '= 1250'],
    ]);
  });

  it('puts a currency sign, a bracket or a percent sign of its own with the figure beside it', async () => {
    const read = await lines(
      (p) => {
        p.row('Ending balance', '$', '20,940,000');
        p.row('Distributions', '($', '350,000', ')');
        p.row('Ownership', '', '12.50', '%');
      },
      { stops: [left(72), left(400), right(500), left(515)] },
    );
    expect(brief(read)).toEqual([
      ['Ending balance', '= 20940000'],
      ['Distributions', '= -350000'],
      ['Ownership', '= 0.1250 percent'],
    ]);
    expect(read[0]!.pieces[1]!.amount).toMatchObject({ currency: '$' });
  });

  it('takes a footnote sign and the number of a call for no figure', async () => {
    const read = await lines((p) => {
      p.row('Contributions (1)', '480');
      p.text('Capital Call 7');
      p.text('Distribution No. 12');
      p.row('Distribution number', '4');
      p.row('Call No.', '12');
      p.row('Notice #', '3');
      p.row('Capital call', '7');
    });
    expect(brief(read)).toEqual([
      ['Contributions (1)', '= 480'],
      ['Capital Call 7'],
      ['Distribution No. 12'],
      ['Distribution number', '4'],
      ['Call No.', '12'],
      ['Notice #', '3'],
      // In millions this may be the money called, so it stays a figure.
      ['Capital call', '= 7'],
    ]);
  });

  it('keeps signs and codes that stand alone over the columns', async () => {
    const read = await lines(
      (p) => {
        p.row('', 'GBP', 'GBP');
        p.row('Drawdowns', '640,000', '5,900,000');
      },
      { stops: [left(72), right(400), right(500)] },
    );
    expect(brief(read)).toEqual([
      ['GBP', 'GBP'],
      ['Drawdowns', '= 640000', '= 5900000'],
    ]);
  });

  it('keeps a code beside other words over the columns, and one over the labels', async () => {
    const read = await lines(
      (p) => {
        p.row('', 'USD', 'Local currency');
        p.row('Drawdowns', '640,000', '590,000');
        p.text('Trial Cedar Holdings GmbH');
        p.row('EUR', '2026', '2025');
        p.row('Revenue', '184,200,000', '160,100,000');
        p.row('Balance sheet', 'EUR', 'EUR');
        p.row('Net debt', '91,000,000', '99,000,000');
      },
      { stops: [left(72), right(400), right(500)] },
    );
    expect(brief(read)).toEqual([
      ['USD', 'Local currency'],
      ['Drawdowns', '= 640000', '= 590000'],
      ['Trial Cedar Holdings GmbH'],
      ['EUR', '= 2026', '= 2025'],
      ['Revenue', '= 184200000', '= 160100000'],
      ['Balance sheet', 'EUR', 'EUR'],
      ['Net debt', '= 91000000', '= 99000000'],
    ]);
  });

  it('takes nothing from the sign of an amount that is not given', async () => {
    const read = await lines(
      (p) => {
        p.row('Other income', '$', '');
        p.row('Drawdowns', '$', '640,000');
        // Set to the right it stands over the figure below it, and is still in a row.
        p.rowAt([left(72), right(400)], ['Syndication costs', '$']);
        p.row('Net gain', '$', '12,000');
      },
      { stops: [left(72), left(330), right(400)] },
    );
    expect(brief(read)).toEqual([
      ['Other income'],
      ['Drawdowns', '= 640000'],
      ['Syndication costs'],
      ['Net gain', '= 12000'],
    ]);
  });

  it('takes two figures off one piece of text', async () => {
    const read = await lines((p) => p.text('Contributions 1,234 5,678'));
    expect(brief(read)).toEqual([['Contributions', '= 1234', '= 5678']]);
  });

  it('leaves a name, a date and a year over a column alone', async () => {
    const read = await lines(
      (p) => {
        p.text('Example Growth Fund 3');
        p.text('For the quarter ended June 30, 2026');
        p.row('', '2026', '2025');
        p.row('As of', '06/30/2026');
      },
      { stops: [left(72), right(440), right(540)] },
    );
    expect(brief(read)[0]).toEqual(['Example Growth Fund 3']);
    expect(brief(read)[1]).toEqual(['For the quarter ended June 30, 2026']);
    expect(read.map((line) => line.figures)).toEqual([false, false, false, false]);
  });

  it('knows running text, which makes no row though a figure ends its line', async () => {
    const read = await lines(
      (p) => {
        p.text(
          'Net debt was $31.1M and cash $2.7M against an enterprise value of $90.3M, for total equity of $59.3M',
        );
        p.text(
          'during the period, and the company expects to end the year with net debt of $30.0M',
        );
      },
      { size: 9 },
    );
    expect(read.map((line) => [line.prose, line.figures])).toEqual([
      [true, false],
      [true, false],
    ]);
  });

  it('knows the lines a sentence goes on in, whatever they name and however short they are', async () => {
    const read = await lines(
      (p) => {
        p.text(
          'In accordance with the Partnership Agreement, the General Partner is calling 6.25% of commitments, or',
        );
        p.text(
          '$50,000,000 in total, to fund a new investment, a follow-on investment and the expenses. The table',
        );
        p.text('below shows the amount called from all partners and from you.');
        p.text('Summary of your commitment');
        p.row('Investment in Sample Juniper Foods Ltd.', '1,125,000');
        p.text(
          'To fund a new investment, a follow-on investment and the expenses of the Partnership we ask you for',
        );
        p.text('a contribution of $1,125,000');
        p.row('Total capital call', '1,125,000');
      },
      { size: 9 },
      CALL_WORDS,
    );
    expect(read.map((line) => [line.prose, line.figures])).toEqual([
      [true, false],
      [true, false],
      [true, false],
      [false, false],
      [false, true],
      [true, false],
      [true, false],
      [false, true],
    ]);
  });

  it('knows a line in which one sentence ends and the next begins, and a day over its month', async () => {
    const read = await lines(
      (p) => {
        p.text('The Partnership will make a distribution of $66,987,720.00 to all partners on 9');
        p.text(
          'July 2026. Your share of this distribution is $1,674,693.00, of which $1,545,825.00',
        );
        p.text('is return of capital and $128,868.00 is income.');
        p.skip(8);
        p.text('Payment is due by Sept 9, 2026. Your share of the call is $1,250,000');
        p.row('Investment in Trial Corp. Series A', '1,125,000');
        p.row('Total capital called incl. Fees and costs of the Partnership', '1,250,000');
      },
      { size: 9 },
      CALL_WORDS,
    );
    expect(read.map((line) => [line.prose, line.figures])).toEqual([
      [true, false],
      [true, false],
      [true, false],
      [true, false],
      [false, true],
      [false, true],
    ]);
  });

  it('knows a sentence over all of its lines, the ones before it is told as well', async () => {
    const read = await lines(
      (p) => {
        p.text('Your contribution of $1,800,000 comprises an');
        p.text('investment in Trial Cedar Holdings');
        p.text('($1,650,000), management fees ($100,000)');
        p.text('and partnership expenses ($50,000).');
        p.skip(8);
        p.text('The General Partner is calling $40,000,000, of which $1,000,000');
        p.text('is your share.');
      },
      {},
      CALL_WORDS,
    );
    expect(read.map((line) => [line.prose, line.figures])).toEqual(
      Array.from({ length: 6 }, () => [true, false]),
    );
  });

  it('leaves the rows of a table their figures, though a label goes on in small letters', async () => {
    const read = await lines(
      (p) => {
        p.text('Your capital call $1,000,000');
        p.text('of which management fees $100,000');
        p.text('of which expenses $50,000');
        p.text('Contributions for investments and');
        p.row('expenses since inception', '12,500,000');
        p.text('Your unfunded commitment: $12,500,000');
        p.text('after this notice');
      },
      {},
      CALL_WORDS,
    );
    expect(read.map((line) => [line.prose, line.figures])).toEqual([
      [false, true],
      [false, true],
      [false, true],
      [false, false],
      [false, true],
      [false, true],
      [false, false],
    ]);
  });
});
