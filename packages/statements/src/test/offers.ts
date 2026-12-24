import { center, left, page, wrapped } from './papers.js';
import type { Page, PaperPage, Style } from './papers.js';

/*
 * Made-up papers a manager offers a fund with, of six houses that each set out its terms their own
 * way, and papers that name such terms and offer nothing. The names, the figures and the houses
 * are invented; the forms are those such papers have.
 */

/** A page wider than it is high, as a presentation has. */
const SLIDE = { width: 792, height: 540, margin: 60 };
const BIG: Style = { size: 20, font: 'Helvetica-Bold', leading: 34 };
const HEAD: Style = { size: 13, font: 'Helvetica-Bold', leading: 26 };

/** Labels at the left and their words at the right, over as many lines as either takes. */
function terms(p: Page, wide: number, ...rows: readonly (readonly [string, string])[]): void {
  for (const [label, words] of rows) {
    const labels = label.split('|');
    const lines = wrapped(words, wide);
    for (let at = 0; at < Math.max(labels.length, lines.length); at += 1)
      p.row(labels[at] ?? null, lines[at] ?? null);
    p.skip(7);
  }
}
const paragraph = (p: Page, text: string, wide = 92): void => {
  for (const line of wrapped(text, wide)) p.text(line);
  p.skip(8);
};

export const OFFERS = {
  /** A memorandum: its cover, and a summary of terms in two columns that goes over two pages. */
  memorandum: (): PaperPage[] => {
    const stops = [left(72), left(200)];
    return [
      page((p) => {
        p.skip(160);
        p.middle('Confidential Private Placement Memorandum', BIG);
        p.middle('Example Growth Partners V, L.P.', HEAD);
        p.middle('November 2026');
      }),
      page(
        (p) => {
          p.middle('Summary of Principal Terms', HEAD);
          terms(
            p,
            64,
            [
              'The Partnership',
              'Example Growth Partners V, L.P., a Delaware limited partnership (the “Partnership”).',
            ],
            [
              'General Partner',
              'Example Growth GP V, LLC, a Delaware limited liability company (the “General Partner”).',
            ],
            [
              'Manager',
              'Example Growth Management, L.P. (the “Manager”) will advise the Partnership on its investments.',
            ],
            [
              'Investment|Objective',
              'The Partnership will make control buyout investments in software and healthcare companies in North America, with equity of $25 million to $75 million in each.',
            ],
            [
              'Target Size',
              'The Partnership is seeking capital commitments of $750 million. Total commitments will not exceed $900 million (the “Hard Cap”).',
            ],
            [
              'Minimum|Commitment',
              '$10 million, although the General Partner may accept commitments of a lesser amount.',
            ],
            [
              'General Partner|Commitment',
              'At least 2.5% of total commitments, up to a maximum of $20 million.',
            ],
            [
              'Closings',
              'The initial closing is expected to take place on March 31, 2027. The final closing will take place no later than March 31, 2028.',
            ],
            ['Commitment Period', 'Five years from the final closing.'],
          );
        },
        { stops },
      ),
      page(
        (p) => {
          p.middle('Summary of Principal Terms (continued)', HEAD);
          terms(
            p,
            64,
            [
              'Term',
              'Ten years from the final closing, subject to up to two one-year extensions with the consent of the advisory committee.',
            ],
            [
              'Management|Fee',
              'During the commitment period, 2.0% per annum of capital commitments. Thereafter, 1.75% per annum of invested capital.',
            ],
            [
              'Fee Offset',
              '100% of all transaction, monitoring and directors’ fees will reduce the management fee.',
            ],
            [
              'Distributions',
              'First, 100% to the limited partners until they have received their contributed capital and a preferred return of 8% per annum, compounded annually; second, 100% to the General Partner until it has received 20% of the profits; and thereafter 80% to the limited partners and 20% to the General Partner as carried interest.',
            ],
            [
              'Organizational|Expenses',
              'The Partnership will bear organizational expenses of up to $2.5 million.',
            ],
            [
              'Capital Calls',
              'Commitments are drawn down on at least ten business days’ prior written notice.',
            ],
          );
        },
        { stops },
      ),
    ];
  },

  /** A fact sheet: two labels with their figures on every line. */
  factSheet: (): PaperPage[] => {
    const stops = [left(54), left(170), left(330), left(450)];
    return [
      page(
        (p) => {
          p.text('Example Harbour Capital', { x: 54 });
          p.text('Fund overview', { ...HEAD, x: 54 });
          p.text('Key facts', { x: 54, font: 'Helvetica-Bold' });
          p.row('Fund', 'Example Harbour Fund III', 'Manager', 'Example Harbour Capital LLP');
          p.row('Strategy', 'Growth equity', 'Vintage', '2027');
          p.row('Target size', '$400m', 'Hard cap', '$500m');
          p.row('Minimum commitment', '$5m', 'GP commitment', '2%');
          p.row('Management fee', '1.8% p.a.', 'Carried interest', '20%');
          p.row('Preferred return', '8%', 'Fund term', '10 years (+1+1)');
          p.row('First close', 'Q1 2027', 'Final close', '31 December 2027');
          p.row('Target gross IRR', '25%', 'Target net multiple', '2.5x');
        },
        { size: 9, stops },
      ),
    ];
  },

  /** A presentation: a cover, what the earlier funds did, and its terms as a list of points. */
  presentation: (): PaperPage[] => {
    const stops = [left(60), left(260), left(360), left(480), left(600)];
    return [
      page((p) => {
        p.skip(120);
        p.middle('Example Cedar Partners IV, L.P.', BIG);
        p.middle('Investor Presentation', HEAD);
        p.middle('October 2026');
      }, SLIDE),
      page(
        (p) => {
          p.text('Performance of our funds', HEAD);
          p.row('Fund', 'Vintage', 'Fund size', 'Net IRR', 'Net multiple');
          p.row('Example Cedar Partners II', '2016', '$400 million', '18.2%', '2.1x');
          p.row('Example Cedar Partners III', '2020', '$850 million', '21.0%', '1.6x');
          p.skip(12);
          p.text('Example Cedar Partners III reached its hard cap of $850 million in four months.');
        },
        { ...SLIDE, stops },
      ),
      page((p) => {
        p.text('Key Terms', HEAD);
        for (const point of [
          'Sponsor: Example Cedar Management LLC',
          'Target fund size: $1.2 billion, with a hard cap of $1.5 billion',
          'Minimum commitment: $10 million for institutions, $2 million for individuals',
          'Management fee: 2.0% on commitments during the investment period, 1.5% on invested capital thereafter',
          'Carried interest: 20% over an 8% preferred return, with a 100% catch-up',
          'Term: 10 years, with two one-year extensions',
          'First close targeted for June 2027; final close expected by the first quarter of 2028',
        ])
          p.text(`• ${point}`, { leading: 22 });
      }, SLIDE),
    ];
  },

  /** A teaser of two slides, its terms on cards: each figure large, and what it is under it. */
  cards: (): PaperPage[] => {
    const stops = [center(160), center(396), center(632)];
    const card = (p: Page, figures: readonly string[], labels: readonly string[]): void => {
      p.rowAt(stops, figures, { size: 22, font: 'Helvetica-Bold', leading: 24 });
      p.rowAt(stops, labels, { size: 9, leading: 54 });
    };
    return [
      page((p) => {
        p.skip(120);
        p.middle('Example Meadow Growth Fund II', BIG);
        p.middle('Teaser', HEAD);
      }, SLIDE),
      page((p) => {
        p.text('The fund at a glance', HEAD);
        p.text('Managed by: Example Meadow Partners LLC');
        p.skip(20);
        card(p, ['$1.2bn', '$1.5bn', '$10m'], ['Target size', 'Hard cap', 'Minimum commitment']);
        card(p, ['2.0%', '20%', '8%'], ['Management fee', 'Carried interest', 'Preferred return']);
        card(p, ['10 years', 'Q2 2027', 'Q4 2027'], ['Fund life', 'First close', 'Final close']);
      }, SLIDE),
    ];
  },

  /** A page of sentences, which names the fund before as well. */
  letter: (): PaperPage[] => [
    page((p) => {
      p.text('Investment Opportunity: Example Orchard Partners III, L.P.', HEAD);
      paragraph(
        p,
        'Example Orchard Capital LLC (the “Manager”) is raising Example Orchard Partners III, L.P. (the “Fund”), which will buy control of business services companies in North America. The Fund is targeting $600 million of commitments, with a hard cap of $750 million. Its predecessor, Example Orchard Partners II, closed on its hard cap of $350 million in March 2022.',
      );
      paragraph(
        p,
        'The minimum commitment is $5 million. The Manager will receive an annual management fee of 1.75% of commitments and a carried interest of 20% above a preferred return of 8%. The Fund will have a term of ten years from its final closing. An initial closing is planned for June 30, 2027, and the final closing is expected twelve months after the initial closing.',
      );
    }),
  ],

  /** Terms in euros, each under its heading, with the day before the month. */
  european: (): PaperPage[] => [
    page((p) => {
      const term = (label: string, words: string): void => {
        p.text(label, { font: 'Helvetica-Bold' });
        paragraph(p, words);
      };
      p.text('Example Linden Capital Partners II SCSp', HEAD);
      p.text('Key terms of the offer', HEAD);
      term('Fund size', '€500m target, €600m hard cap');
      term('Minimum investment', '€5m; lower amounts at the discretion of the manager');
      term(
        'Management fee',
        '1.75% p.a. on commitments until the end of the investment period, thereafter 1.50% p.a. on invested capital',
      );
      term('Carried interest', '20% with a hurdle of 8% p.a. and full catch-up');
      term('Closings', 'First closing on 31 March 2027, final closing by 30 June 2028');
      term('Term', '10 years plus 2 x 1 year');
      term('Investment manager', 'Example Linden Fund Management S.à r.l.');
    }),
  ],
} satisfies Record<string, () => PaperPage[]>;

/** Papers that name the terms of a fund and are none of its offers. */
export const NO_OFFERS = {
  /** A quarterly report with a page that says once more what the fund is. */
  'a quarterly report with a page of terms': (): PaperPage[] => [
    page((p) => {
      p.text('Example Growth Partners III, L.P.', HEAD);
      p.text('Quarterly Report', HEAD);
      p.text('September 30, 2026');
      p.skip(10);
      p.row('Total commitments', '$500,000,000');
      p.row('Contributed capital', '$350,000,000');
      p.row('Unfunded commitments', '$150,000,000');
      p.row('Net asset value', '$480,000,000');
    }),
    page((p) => {
      p.text('Summary of Terms', HEAD);
      p.row('Target size', '$450 million');
      p.row('Hard cap', '$500 million');
      p.row('Management fee', '2.0%');
      p.row('Carried interest', '20%');
    }),
  ],
  'a partnership agreement': (): PaperPage[] => [
    page((p) => {
      p.middle('Amended and Restated Agreement of Limited Partnership', HEAD);
      p.middle('of Example Growth Partners V, L.P.', HEAD);
      paragraph(
        p,
        'The aggregate amount of commitments shall not exceed $900 million. The minimum commitment of a limited partner is $10 million. The Manager shall receive a management fee of 2.0% per annum of commitments. The Partnership shall have a term of ten years from the final closing.',
      );
    }),
  ],
  'a side letter': (): PaperPage[] => [
    page((p) => {
      p.text('Side Letter', HEAD);
      p.text('Re: Example Growth Partners V, L.P.');
      p.skip(8);
      paragraph(
        p,
        'The management fee of the Investor is 1.5% per annum of its commitment. The minimum commitment of $10 million does not apply. The carried interest on its share is 15%, and the hard cap of $900 million stands.',
      );
    }),
  ],
  'our own memorandum': (): PaperPage[] => [
    page((p) => {
      p.text('Investment Committee Memorandum', HEAD);
      p.text('Example Growth Partners V, L.P.');
      p.skip(8);
      p.text('Key terms', HEAD);
      p.row('Target size', '$750 million');
      p.row('Hard cap', '$900 million');
      p.row('Management fee', '2.0%');
      p.row('Carried interest', '20%');
      p.row('Our commitment', '$25 million');
    }),
  ],
} satisfies Record<string, () => PaperPage[]>;
