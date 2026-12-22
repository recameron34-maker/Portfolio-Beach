import { measureText } from '@pb/pdf';
import { center, left, page, right } from './papers.js';
import type { PaperPage } from './papers.js';
import { PAY_TO } from './pay-to.js';

/*
 * Made-up notices in the styles they come in: a table, a letter, a form, and both ways at once.
 * Every name, figure and account number is invented.
 */

const DASH = String.fromCharCode(0x2013);

export const NOTICES = {
  /** Our share beside the whole fund, with the balances before and after, and the bank below. */
  tableCall: (): PaperPage[] => [
    page((p) => {
      p.middle('Example Growth Partners III, L.P.', { size: 14, leading: 22 });
      p.middle('CAPITAL CALL NOTICE', { size: 12, leading: 24 });
      p.stops([left(72), left(200)]);
      p.row('Notice Date:', 'June 22, 2026');
      p.row('Due Date:', 'July 7, 2026');
      p.row('Limited Partner:', 'Sample Beach Co-Invest I, L.P.');
      p.skip(12);
      p.stops([left(72), right(430), right(540)]);
      p.row('', 'Total Fund', 'Your Share');
      p.row('Investment in Trial Cedar Holdings', '$40,000,000', '$2,000,000');
      p.row('Management fees', '4,000,000', '200,000');
      p.row('Partnership expenses', '1,000,000', '50,000');
      p.row('Total capital call', '$45,000,000', '$2,250,000');
      p.skip(12);
      p.row('Commitment', '$500,000,000', '$25,000,000');
      p.row('Capital called prior to this notice', '200,000,000', '10,000,000');
      p.row('Capital called including this notice', '245,000,000', '12,250,000');
      p.row('Remaining commitment after this notice', '255,000,000', '12,750,000');
      p.skip(12);
      p.text('Wire instructions');
      p.stops([left(72), left(200)]);
      p.row('Bank Name:', PAY_TO.bank);
      p.row('ABA #:', PAY_TO.branch);
      p.row('Account Name:', 'Example Growth Partners III, L.P.');
      p.row('Account #:', PAY_TO.account);
    }),
  ],

  /** The call by its number, a loan paid back, and what is taken off before the net amount. */
  numberedCall: (): PaperPage[] => [
    page((p) => {
      p.text('Sample Quarry Credit Fund II, L.P.', { size: 13, leading: 20 });
      p.text('Capital Call 8', { size: 11, leading: 22 });
      p.stops([left(72), left(200)]);
      p.row('Date of notice', 'June 22, 2026');
      p.row('Due date', 'July 7, 2026');
      p.row('Investor', 'Sample Beach Co-Invest I, L.P.');
      p.skip(12);
      p.stops([left(72), right(500)]);
      p.row('', 'USD');
      p.row('New portfolio investments', '900,000');
      p.row('Quarterly management fee', '40,000');
      p.row('Paydown of credit facility', '160,000');
      p.row('Gross capital call', '1,100,000');
      p.row('Less: management fee offset', '10,000');
      p.row('Net capital call', '1,090,000');
      p.skip(12);
      p.row('Capital commitment', '9,000,000');
      p.row('Capital previously called', '5,500,000');
      p.row('Remaining uncalled capital after this notice', '2,410,000');
    }),
  ],

  /** Every figure in a sentence, and the bank in one too. */
  letterCall: (): PaperPage[] => [
    page((p) => {
      p.text('June 22, 2026');
      p.skip(10);
      p.text('Sample Beach Co-Invest I, L.P.');
      p.text('12 Example Street');
      p.skip(10);
      p.text('Re: Example Growth Partners III, L.P. (the "Partnership"), Capital Call No. 7');
      p.skip(10);
      p.text('Dear Limited Partner,');
      p.skip(6);
      p.text(
        'Under Section 4.1 of the limited partnership agreement, the General Partner hereby calls',
      );
      p.text(
        'capital of $45,000,000 from all partners. Your portion of the call is $1,750,000, of which',
      );
      p.text(
        '$1,500,000 is for investments, $200,000 for management fees and $50,000 for partnership',
      );
      p.text('expenses. Payment is due on or before July 7, 2026.');
      p.skip(6);
      p.text(
        'After this notice, you will have contributed 40% of your commitment of $50,000,000, and',
      );
      p.text('your unfunded commitment will be $30,000,000.');
      p.skip(6);
      p.text(
        `Please wire the amount to ${PAY_TO.bank}, ABA ${PAY_TO.branch}, account number ${PAY_TO.account}.`,
      );
      p.skip(6);
      p.text('Sincerely,');
      p.text('Example Growth GP III, LLC');
      p.text('General Partner');
    }),
  ],

  /** As a word processor sets it: dots run from each label to its figure, and a sentence leads into each list. */
  dottedCall: (): PaperPage[] => [
    page((p) => {
      p.middle('Example Birch Growth Fund II, L.P.');
      p.middle('c/o Example Birch Management LLC', { leading: 30 });
      p.text('August 3, 2026', { leading: 24 });
      p.text('To: Sample Beach Co-Invest I, L.P.');
      p.text('Re: Capital Call Notice No. 9', { leading: 24 });
      p.text(
        'Pursuant to Section 3.2 of the Amended and Restated Agreement of Limited Partnership of',
      );
      p.text(
        'Example Birch Growth Fund II, L.P. (the "Partnership"), dated as of March 14, 2022, the',
      );
      p.text(
        'General Partner hereby calls capital from the Limited Partners in the aggregate amount of',
      );
      p.text(
        '$42,500,000, of which your share is $1,062,500.00. Payment is due on or before Monday,',
      );
      p.text('August 17, 2026. Your share of the capital call is made up as follows:', {
        leading: 20,
      });
      const dotted = (label: string, figure: string): void => {
        const dots = Math.floor((468 - measureText(label + figure, 'Helvetica', 10)) / 2.78);
        p.text(`${label}${'.'.repeat(dots)}${figure}`);
      };
      dotted('Investment in Trial Cedar Holdings, Inc.', '$937,500.00');
      dotted('Management fee, July 1 to December 31, 2026', '100,000.00');
      dotted('Partnership expenses', '25,000.00');
      dotted('Total amount due', '$1,062,500.00');
      p.skip(10);
      p.text('After giving effect to this capital call, your commitment stands as follows:');
      dotted('Capital commitment', '$12,500,000.00');
      dotted('Remaining unfunded commitment', '$4,187,500.00');
      p.skip(10);
      p.text('Please wire your contribution to the account below:');
      p.row('Bank', PAY_TO.bank);
      p.row('ABA number', '000 000 000');
      p.row('Account number', PAY_TO.spaced);
    }),
  ],

  /** As a reporting system prints it: two fields on a line, names and labels over two lines, the balances before and after. */
  printedCall: (): PaperPage[] => [
    page(
      (p) => {
        p.middle('CAPITAL CALL NOTICE', { size: 14, leading: 24 });
        p.stops([left(66), left(146), left(333), left(405)]);
        p.row(
          'Partnership',
          'Trial Meridian Growth Partners IV, L.P.',
          'Notice date',
          'September 8, 2026',
        );
        p.row(
          'Limited Partner',
          'Sample Beach Private Equity Fund of',
          'Due date',
          'September 22, 2026',
        );
        p.row('', 'Funds II, L.P.');
        p.row('Call number', '11', 'Currency', 'US Dollar');
        p.skip(8);
        p.text(
          'In accordance with Article IV of the Partnership Agreement, the General Partner is calling 6.25% of',
        );
        p.text(
          'commitments, or $50,000,000 in total, to fund a new investment, a follow-on investment and expenses.',
        );
        p.skip(8);
        p.stops([left(66), right(342), right(436), right(530)]);
        p.row('Description', '% of commitment', 'All partners', 'Your share');
        p.row(
          'Investment in Sample Juniper Foods Ltd.',
          '4.5000%',
          '36,000,000.00',
          '1,125,000.00',
        );
        p.text('Follow-on investment in Trial Cedar Holdings,', { leading: 11 });
        p.row('Inc., including transaction costs', '1.2500%', '10,000,000.00', '312,500.00');
        p.text('Management fee for the period from October 1,', { leading: 11 });
        p.row('2026 to December 31, 2026', '0.3750%', '3,000,000.00', '93,750.00');
        p.row('Organizational and operating expenses', '0.1250%', '1,000,000.00', '31,250.00');
        p.row('Total amount called', '6.2500%', '50,000,000.00', '1,562,500.00');
        p.skip(8);
        p.text('Summary of your commitment');
        p.stops([left(66), right(320), right(420), right(530)]);
        p.row('', 'Before this call', 'This call', 'After this call');
        p.row('Commitment', '25,000,000.00', '', '25,000,000.00');
        p.row('Contributions', '14,375,000.00', '1,562,500.00', '15,937,500.00');
        p.row('Recallable distributions', '750,000.00', '-', '750,000.00');
        p.row('Unfunded commitment', '11,375,000.00', '(1,562,500.00)', '9,812,500.00');
        p.skip(8);
        p.text('Wire instructions');
        p.stops([left(66), left(170)]);
        p.row('Bank:', PAY_TO.bank);
        p.row('ABA:', PAY_TO.branch);
        p.row('Account name:', PAY_TO.beneficiary);
        p.row('Account number:', PAY_TO.account);
        p.row('Reference:', 'Call 11, Sample Beach Private Equity Fund of Funds II');
      },
      { size: 9, margin: 66, leading: 14 },
    ),
  ],

  /** The form most managers were asked to use: fields at the top, one row for each thing called. */
  formCall: (): PaperPage[] => [
    page(
      (p) => {
        p.middle('Capital Call & Distribution Notice', { size: 13, leading: 24 });
        p.stops([left(60), left(200), left(400), right(560)]);
        p.row('Fund Name', 'Example Growth Partners III, L.P.', 'Notice Date', '22-Jun-2026');
        p.row('Investor Name', 'Sample Beach Co-Invest I, L.P.', 'Due Date', '07-Jul-2026');
        p.row('LP / ID Number', 'LP-0042', 'Fund Currency', 'USD');
        p.skip(12);
        p.stops([left(60), right(330), right(440), right(560)]);
        p.row('LP Commitment', '$25,000,000');
        p.row('Cumulative LP Amount (Prior to Current Notice)', '$10,000,000');
        p.row('LP Amount (Current Notice)', '$2,250,000');
        p.row('Cumulative LP Amount (Including Current Notice)', '$12,250,000');
        p.row('LP Unfunded Balance (Prior to Current Notice)', '$15,000,000');
        p.row('LP Unfunded Balance (Including Current Notice)', '$12,800,000');
        p.skip(12);
        p.row('Transaction Type', 'LP Amount', 'Impact on Unfunded', 'Outside Commitment');
        p.row('Capital Call: Investments', '$2,000,000', '$(2,000,000)', '$0');
        p.row('Capital Call: Management Fees', '$200,000', '$(200,000)', '$0');
        p.row('Capital Call: Partnership Expenses', '$50,000', '$0', '$50,000');
        p.row('Total', '$2,250,000', '$(2,200,000)', '$50,000');
      },
      { size: 9 },
    ),
  ],

  /** In euros, with figures and days written the European way. */
  euroCall: (): PaperPage[] => [
    page((p) => {
      p.text('Example Nordic Fund II SCSp', { size: 13, leading: 22 });
      p.text(`Drawdown Notice ${DASH} Drawdown 9`, { size: 11, leading: 20 });
      p.stops([left(72), right(500)]);
      p.row('Date of notice', '22.06.2026');
      p.row('Payment date', '07.07.2026');
      p.row('Investor', 'Sample Beach Co-Invest I, L.P.');
      p.skip(10);
      p.text('All amounts in EUR');
      p.row('Investments', '1.234.500,00');
      p.row('Management fee', '65.500,00');
      p.row('Drawdown amount', '1.300.000,00');
      p.skip(10);
      p.row('Total commitment', '20.000.000,00');
      p.row('Cumulative drawdowns including this drawdown', '9.300.000,00');
      p.row('Undrawn commitment after this drawdown', '10.700.000,00');
      p.skip(10);
      p.row('IBAN', PAY_TO.iban);
      p.row('BIC', PAY_TO.bic);
    }),
  ],

  /** A call and a distribution in one notice, set off against each other. */
  bothWays: (): PaperPage[] => [
    page((p) => {
      p.text('Example Growth Partners III, L.P.', { size: 13, leading: 20 });
      p.text('Combined Capital Call and Distribution Notice', { size: 11, leading: 22 });
      p.stops([left(72), left(200)]);
      p.row('Date of notice:', '15 May 2026');
      p.row('Payment due:', '29 May 2026');
      p.row('Investor:', 'Sample Beach Co-Invest I, L.P.');
      p.skip(12);
      p.stops([left(72), right(500)]);
      p.row('Capital call: Investments', '$1,200,000');
      p.row('Capital call: Management fees', '$300,000');
      p.row('Total capital call', '$1,500,000');
      p.row('Less: distribution of proceeds from Trial Cedar Holdings', '($600,000)');
      p.row('Net amount due', '$900,000');
      p.skip(12);
      p.row('Unfunded commitment before this notice', '$8,000,000');
      p.row('Unfunded commitment after this notice', '$6,500,000');
    }),
  ],

  /** The same notice for two of our accounts, with a total and one line nobody expects. */
  twoAccounts: (): PaperPage[] => [
    page((p) => {
      p.text('Example Growth Partners III, L.P.', { size: 13, leading: 20 });
      p.text('Capital Call Notice No. 12', { size: 11, leading: 22 });
      p.text('Notice date: 5/6/2026');
      p.text('Due date: 5/20/2026');
      p.skip(12);
      p.stops([left(72), right(300), right(420), right(540)]);
      p.row('Investor', 'Commitment', 'Amount due', 'Remaining commitment');
      p.row('Sample Beach Co-Invest I', '10,000,000', '400,000', '3,600,000');
      p.row('Sample Beach Co-Invest II', '5,000,000', '200,000', '1,800,000');
      p.row('Total', '15,000,000', '600,000', '5,400,000');
      p.skip(12);
      p.text('All amounts in US dollars.');
    }),
  ],

  /** Only the whole fund's call is given, and what is left before it. */
  wholeFundCall: (): PaperPage[] => [
    page((p) => {
      p.text('Example Growth Partners III, L.P.', { size: 13, leading: 20 });
      p.text('Capital Call Notice', { size: 11, leading: 22 });
      p.text('Notice date: May 6, 2026');
      p.text('Due date: May 20, 2026');
      p.skip(12);
      p.stops([left(72), right(500)]);
      p.row('Total fund capital call', '$45,000,000');
      p.row('Your unfunded commitment before this call', '$4,000,000');
    }),
  ],

  /** The parts are not the sum, and the two days are the wrong way round. */
  wrongCall: (): PaperPage[] => [
    page((p) => {
      p.text('Example Growth Fund IV', { size: 13, leading: 20 });
      p.text('Capital Call Notice', { size: 11, leading: 22 });
      p.stops([left(72), right(500)]);
      p.row('Notice date', '20 May 2026');
      p.row('Due date', '6 May 2026');
      p.row('Investments', '$1,000,000');
      p.row('Management fees', '$150,000');
      p.row('Amount due', '$1,250,000');
      p.row('Unfunded commitment', '$3,000,000');
    }),
  ],

  /** What was sold, what each part is, what is kept back and what may be called again. */
  tableDistribution: (): PaperPage[] => [
    page((p) => {
      p.middle('Example Growth Partners III, L.P.', { size: 14, leading: 22 });
      p.middle('Notice of Distribution', { size: 12, leading: 24 });
      p.stops([left(72), left(230)]);
      p.row('Notice Date', 'September 4, 2026');
      p.row('Payment Date', 'September 11, 2026');
      p.row('Investor', 'Sample Beach Co-Invest I, L.P.');
      p.row('Portfolio Company', 'Trial Cedar Holdings');
      p.skip(12);
      p.stops([left(72), right(500)]);
      p.row('Return of capital', '$600,000');
      p.row('Realized gain', '350,000');
      p.row('Dividend income', '50,000');
      p.row('Gross distribution', '1,000,000');
      p.row('Less: withholding tax', '(15,000)');
      p.row('Net distribution', '$985,000');
      p.skip(12);
      p.row('Recallable distributions', '$250,000');
      p.row('Cumulative distributions including this distribution', '$4,985,000');
      p.row('Unfunded commitment before this distribution', '$3,000,000');
      p.row('Unfunded commitment after this distribution', '$3,250,000');
    }),
  ],

  /** A place before the date, two kinds of capital returned, and our position in a table set elsewhere. */
  printedDistribution: (): PaperPage[] => [
    page(
      (p) => {
        p.middle('Example Alder Capital Fund V SCSp', { size: 14, leading: 24 });
        p.text('Distribution Notice No. 6', { size: 12, leading: 20 });
        p.text('Luxembourg, 11 September 2026', { leading: 20 });
        p.text('To: Sample Beach Co-Invest I, L.P.', { leading: 20 });
        p.text('Dear Investor,', { leading: 18 });
        p.text(
          'We are pleased to inform you that the Fund will distribute EUR 62.4 million to its investors on 18',
        );
        p.text(
          'September 2026 following the partial sale of Example Fern Clinics and dividends received from two companies.',
        );
        p.skip(8);
        p.stops([left(88), right(400), right(508)]);
        p.row('EUR', 'Total Fund', 'Your Share');
        p.row('Return of capital (recallable)', '20,000,000', '640,000');
        p.row('Return of capital (non-recallable)', '15,000,000', '480,000');
        p.row('Capital gains', '24,000,000', '768,000');
        p.row('Dividend income', '3,900,000', '124,800');
        p.row('Gross distribution', '62,900,000', '2,012,800');
        p.row('Withholding tax', '(500,000)', '(16,000)');
        p.row('Net distribution', '62,400,000', '1,996,800');
        p.skip(8);
        p.text('Your position in the Fund');
        p.stops([left(77), right(425)]);
        p.row('Commitment', 'EUR 24,000,000');
        p.row('Paid-in capital to date', 'EUR 19,200,000');
        p.row('Distributions to date (including this distribution)', 'EUR 7,940,800');
        p.row('Open commitment after this distribution', 'EUR 5,440,000');
        p.skip(8);
        p.text('The amount will be paid to the account we have on file for you. Yours sincerely,', {
          leading: 40,
        });
        p.text('Example Alder Capital GP V S.a r.l., acting as general partner of the Fund');
      },
      { width: 595, height: 842, size: 9, leading: 14 },
    ),
  ],

  /** Two tables under each other: the first ends in a column of yes and no, where the second has its figures. */
  answeredDistribution: (): PaperPage[] => [
    page((p) => {
      p.text('Sample Quarry Credit Fund II, L.P.', { size: 14, leading: 20 });
      p.text('Notice of Distribution', { size: 12, leading: 24 });
      p.stops([left(72), left(290)]);
      p.row('Limited Partner', 'Sample Beach Co-Invest I, L.P.');
      p.row('Notice Date', 'July 24, 2026');
      p.row('Distribution Date', 'July 31, 2026');
      p.row('Distribution Number', '14');
      p.skip(12);
      p.stops([left(76), right(290), right(400), center(460)]);
      p.row('Component', 'Total Partnership', 'Your Share', 'Recallable');
      p.row('Return of capital', '$18,000,000.00', '$900,000.00', 'Yes');
      p.row('Interest income', '2,400,000.00', '120,000.00', 'No');
      p.row('Realized gain', '600,000.00', '30,000.00', 'No');
      p.row('Less: withholding tax', '(160,000.00)', '(8,000.00)', '');
      p.row('Net distribution', '$20,840,000.00', '$1,042,000.00', '');
      p.skip(12);
      p.text('Your position after this distribution:');
      p.stops([left(72), right(500)]);
      p.row('Commitment', '$10,000,000.00');
      p.row('Unfunded commitment (including recallable', '$2,150,000.00');
      p.text('amounts)');
      p.row('Cumulative distributions', '$5,871,000.00');
    }),
  ],

  /** The number of the notice alone in the column of the names, and each part said with its company. */
  namedDistribution: (): PaperPage[] => [
    page((p) => {
      p.text('Distribution Notice', { size: 14, leading: 20 });
      p.text('Trial Harbor Capital Partners II, L.P.');
      p.stops([left(72), left(200)]);
      p.row('Notice date', '22 June 2026');
      p.row('Payment date', '30 June 2026');
      p.row('Limited Partner', 'Sample Beach Co-Invest I, L.P.');
      p.row('Distribution number', '4');
      p.row('Currency', 'US dollars');
      p.stops([left(76), right(400), right(480), right(540)]);
      p.row('Component', 'Total Fund', 'Your share', 'Recallable');
      p.row('Return of capital: sale of Sample Tide Energy', '18,000,000', '720,000', 'Yes');
      p.row('Long-term capital gain: sale of Sample Tide Energy', '9,500,000', '380,000', 'No');
      p.row('Interest income', '500,000', '20,000', 'No');
      p.row('Gross distribution', '28,000,000', '1,120,000');
      p.row('Less: carried interest to the General Partner', '(1,500,000)', '(60,000)');
      p.row('Less: withholding tax', '(250,000)', '(10,000)');
      p.row('Net distribution', '26,250,000', '1,050,000');
      p.skip(8);
      p.stops([left(76), right(540)]);
      p.row('Commitment status after this distribution', 'Your share');
      p.row('Commitment', '20,000,000');
      p.row('Contributed to date', '14,000,000');
      p.row('Recallable distributions added back', '720,000');
      p.row('Unfunded commitment', '6,720,000');
      p.row('Distributed to date', '3,050,000');
    }),
  ],

  /** Tax and a fee kept back between the gross amount and what is paid. */
  taxedDistribution: (): PaperPage[] => [
    page((p) => {
      p.text('Trial Heather Infrastructure Fund LP', { size: 13, leading: 20 });
      p.text('Distribution 4', { size: 11, leading: 22 });
      p.stops([left(72), left(200)]);
      p.row('Notice date:', '3 August 2026');
      p.row('Payment date:', '10 August 2026');
      p.row('Limited Partner:', 'Sample Beach Co-Invest I');
      p.skip(12);
      p.text('Amounts in US dollars', { leading: 18 });
      p.stops([left(72), right(500)]);
      p.row('Gross distribution', '420,000');
      p.row('Less: management fees netted', '25,000');
      p.row('Less: U.S. withholding tax', '12,000');
      p.row('Net amount to be wired', '383,000');
      p.row('Portion subject to recall', '300,000');
    }),
  ],

  /** A letter about a sale. */
  letterDistribution: (): PaperPage[] => [
    page((p) => {
      p.text('Example Growth Management LLC', { size: 12, leading: 20 });
      p.text('September 4, 2026');
      p.skip(10);
      p.text('To: Sample Beach Co-Invest I, L.P.');
      p.text('Re: Distribution Notice');
      p.skip(10);
      p.text('Dear Investor,');
      p.skip(6);
      p.text(
        'We are pleased to inform you that Example Growth Partners III, L.P. (the "Fund") will',
      );
      p.text(
        'distribute $40,000,000 to its partners following the sale of Trial Cedar Holdings. Your',
      );
      p.text(
        'share of the distribution is $2,000,000, of which $1,200,000 is a return of capital and',
      );
      p.text('$800,000 is a realized gain. The proceeds will be wired on September 11, 2026.');
      p.skip(6);
      p.text(
        'Including this distribution, you have received $6,500,000 in distributions, of which',
      );
      p.text('$1,000,000 is considered recallable under the partnership agreement.');
      p.skip(6);
      p.text('Kind regards,');
      p.text('Example Growth GP III, LLC');
      p.text('General Partner');
    }),
  ],

  /** The standard form used for a distribution, its amounts in brackets because money comes to us. */
  formDistribution: (): PaperPage[] => [
    page(
      (p) => {
        p.middle('Capital Call & Distribution Notice', { size: 13, leading: 24 });
        p.stops([left(60), left(200), left(400), right(560)]);
        p.row('Fund Name', 'Example Growth Partners III, L.P.', 'Notice Date', '09/04/2026');
        p.row('Investor Name', 'Sample Beach Co-Invest I, L.P.', 'Due Date', '09/18/2026');
        p.row('LP / ID Number', 'LP-0042', 'Fund Currency', 'USD');
        p.skip(12);
        p.stops([left(60), right(330), right(440), right(560)]);
        p.row('', '', '', 'Net Amount Called /');
        p.row('Transaction Type', 'LP Amount', 'Impact on Unfunded', '(Distributed)');
        p.row('Distribution: Return of Capital - Cash', '$500,000', '$100,000', '$(500,000)');
        p.row('Distribution: Realized Gain / (Loss) - Cash', '$260,000', '$0', '$(260,000)');
        p.row('Distribution: Carry', '$(60,000)', '$0', '$60,000');
        p.row('LP Total Net Amount Called / (Distributed)', '', '$100,000', '$(700,000)');
        p.skip(12);
        p.row('LP Unfunded Balance (Prior to Current Notice)', '$15,000,000');
        p.row('LP Unfunded Balance (Including Current Notice)', '$15,100,000');
      },
      { size: 9 },
    ),
  ],
} as const;
