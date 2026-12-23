import { left, page, right } from './papers.js';
import type { PaperPage } from './papers.js';

/*
 * Made-up papers of six houses, each with words of its own for one line that the reader does not
 * know them by. Every house writes twice: the paper a person pointed at, and the next one with
 * other days and other figures. All names, words and figures are invented.
 */

export interface OwnWords {
  /** The field that was pointed at, and what stands for it on the first paper and on the next. */
  field: string;
  pointed: string;
  next: string;
  /** What the next paper gives for the field in the record. */
  reads: string;
  /** The label that is remembered, and what for. */
  label: string;
  readsAs: string;
  pages: (which: 0 | 1) => PaperPage[];
}

const HOUSES = {
  /** One column down the page. The closing line reads as income to whoever goes by its words. */
  interest: {
    field: 'value',
    ...{ pointed: '$20,050,000', next: '$21,300,000', reads: '21300000.00' },
    label: 'Interest of the partner, end of period',
    readsAs: 'Capital balance',
    pages: (which) => [
      page((p) => {
        const later = which === 1;
        p.middle('Example Growth Partners III, L.P.', { size: 14, leading: 18 });
        p.middle('Capital Account Statement', { size: 12, leading: 16 });
        p.middle(`For the quarter ended ${later ? 'September' : 'June'} 30, 2026`, { leading: 24 });
        p.text('Investor: Sample Beach Co-Invest I, L.P.');
        p.skip(10);
        p.row('Beginning capital account balance', later ? '$20,050,000' : '$18,250,000');
        p.row('Capital contributions', later ? '900,000' : '1,750,000');
        p.row('Distributions', later ? '-' : '(800,000)');
        p.row('Net gain', later ? '350,000' : '850,000');
        p.row('Interest of the partner, end of period', later ? '$21,300,000' : '$20,050,000');
        p.skip(14);
        p.row('Total commitment', '$25,000,000');
        p.row('Unfunded commitment', later ? '$4,600,000' : '$5,500,000');
      }),
    ],
  },

  /** Three stretches of time side by side: the label says what it is, and its column says when. */
  sent: {
    field: 'paidIn',
    ...{ pointed: '19,500,000', next: '20,400,000', reads: '20400000.00' },
    label: 'Money sent in',
    readsAs: 'Contributions',
    pages: (which) => [
      page((p) => {
        const later = which === 1;
        p.text('EXAMPLE CEDAR BUYOUT II, L.P.', { size: 13, leading: 18 });
        p.text('Statement of Partner\u2019s Capital', { size: 11, leading: 16 });
        p.text(`As of ${later ? 'September' : 'June'} 30, 2026`, { leading: 16 });
        p.text('Limited Partner: Sample Beach Co-Invest I, L.P.', { leading: 24 });
        p.stops([left(72), right(330), right(435), right(540)]);
        p.row('', 'Quarter to Date', 'Year to Date', 'Inception to Date');
        p.row(
          'Net asset value, beginning of period',
          ...(later ? ['20,050,000', '16,900,000', '-'] : ['18,250,000', '16,900,000', '-']),
        );
        p.row(
          'Money sent in',
          ...(later
            ? ['900,000', '3,900,000', '20,400,000']
            : ['1,750,000', '3,000,000', '19,500,000']),
        );
        p.row(
          'Net gain (loss)',
          ...(later ? ['350,000', '500,000', '900,000'] : ['50,000', '150,000', '550,000']),
        );
        p.row(
          'Net asset value, end of period',
          ...[0, 1, 2].map(() => (later ? '21,300,000' : '20,050,000')),
        );
      }),
    ],
  },

  /** A list of accounts with its fields over the columns: the heading is the label. */
  headed: {
    field: 'unfunded',
    ...{ pointed: '$5,500,000', next: '$4,600,000', reads: '4600000.00' },
    label: 'Dry powder left',
    readsAs: 'Unfunded commitment',
    pages: (which) => [
      page((p) => {
        const later = which === 1;
        p.text('Trial Birch Credit Fund, L.P.', { size: 14, leading: 18 });
        p.text('Capital Account Statement', { size: 12, leading: 16 });
        p.text(`As of ${later ? 'September' : 'June'} 30, 2026`, { leading: 24 });
        p.stops([left(72), right(300), right(420), right(540)]);
        p.row('Investor', 'Commitment', 'Capital balance', 'Dry powder left');
        p.row(
          'Sample Beach Co-Invest I, L.P.',
          '$25,000,000',
          later ? '$21,300,000' : '$20,050,000',
          later ? '$4,600,000' : '$5,500,000',
        );
      }),
    ],
  },

  /** A call whose day stands under words of its own. */
  bythen: {
    field: 'dueDate',
    ...{ pointed: 'July 15, 2026', next: 'October 14, 2026', reads: '2026-10-14' },
    label: 'Money in our account by',
    readsAs: 'Due date',
    pages: (which) => [
      page((p) => {
        const later = which === 1;
        p.text('Sample Oak Buyout Fund IV, L.P.', { size: 14, leading: 18 });
        p.text(`Capital Call Notice No. ${later ? '8' : '7'}`, { size: 12, leading: 24 });
        p.row('Notice date', later ? 'September 30, 2026' : 'July 1, 2026');
        p.row('Investor', 'Sample Beach Co-Invest I, L.P.');
        p.row('Money in our account by', later ? 'October 14, 2026' : 'July 15, 2026');
        p.skip(10);
        p.row('Amount called', later ? '$640,000' : '$1,250,000');
      }),
    ],
  },

  /** A company's quarter in millions, with a name of its own for what the others call EBITDA. */
  trading: {
    field: 'ebitdaLtm',
    ...{ pointed: '41.2', next: '43.9', reads: '43900000.00' },
    label: 'Cash trading surplus',
    readsAs: 'EBITDA LTM',
    pages: (which) => [
      page((p) => {
        const later = which === 1;
        p.text('Trial Cedar Holdings', { size: 14, leading: 18 });
        p.text('Quarterly Report to Investors', { size: 12, leading: 16 });
        p.text(`Quarter ended ${later ? 'September' : 'June'} 30, 2026`, { leading: 16 });
        p.text('($ in millions)', { leading: 24 });
        p.row('Revenue LTM', later ? '$218.4' : '$212.0');
        p.row('Cash trading surplus', later ? '43.9' : '41.2');
        p.row('Net debt', later ? '$118.0' : '$121.5');
        p.row('Enterprise value', later ? '$520.0' : '$505.0');
      }),
    ],
  },

  /** Whom the statement is for, behind a label that no list has. */
  holder: {
    field: 'vehicle',
    ...{ pointed: 'Sample Beach Co-Invest I, L.P.', next: 'Sample Beach Co-Invest II, L.P.' },
    reads: 'Sample Beach Co-Invest II, L.P.',
    label: 'Kept for',
    readsAs: 'Investor name',
    pages: (which) => [
      page((p) => {
        const later = which === 1;
        p.text('Example Growth Partners III, L.P.', { size: 14, leading: 18 });
        p.text('Capital Account Statement', { size: 12, leading: 16 });
        p.text(`As of ${later ? 'September' : 'June'} 30, 2026`, { leading: 24 });
        p.row('Statement number', later ? '2026-118' : '2026-084');
        p.rowAt(
          [left(72), left(240)],
          [
            'Kept for',
            later ? 'Sample Beach Co-Invest II, L.P.' : 'Sample Beach Co-Invest I, L.P.',
          ],
        );
        p.skip(10);
        p.row('Beginning capital balance', later ? '$20,050,000' : '$18,250,000');
        p.row('Contributions', later ? '900,000' : '1,750,000');
        p.row('Net gain', later ? '350,000' : '50,000');
        p.row('Ending capital balance', later ? '$21,300,000' : '$20,050,000');
      }),
    ],
  },
} satisfies Record<string, OwnWords>;

export const OWN_WORDS: Readonly<Record<keyof typeof HOUSES, OwnWords>> = HOUSES;
