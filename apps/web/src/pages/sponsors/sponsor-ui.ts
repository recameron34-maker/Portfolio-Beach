import type { InvestmentSummary, SponsorDetail } from '@pb/contracts';
import type { BarDatum } from '../../components/charts/index.js';
import type { Tone } from '../../components/ui.js';
import { privateMode } from '../../app/env.js';
import { BOOK_CURRENCY, headedIn, unconverted } from '../../lib/currency-words.js';
import { formatMoneyM, formatMoneyMIn, plural } from '../../lib/format.js';
import type { FileColumn } from '../../lib/table-file.js';
import { totalWaits } from '../../lib/value-words.js';
import { NOTES_TITLE } from '../notes/notes.js';

/**
 * What is said of the people at a sponsor and of what was written down with them: the private
 * portal has no mailbox to capture from, so it says nothing of messages.
 */
export const RELATIONSHIP_WORDS = privateMode
  ? {
      both: 'Contacts and notes',
      readers: 'They hold personal data, so the owner, editors and reviewers read them.',
      noContacts:
        'The people at a sponsor are added here, under Records or with a sheet of contacts.',
      list: NOTES_TITLE,
      latest: 'Latest notes',
      one: 'note',
      none: {
        title: 'Nothing written down yet',
        detail: 'Who was there, what was said and what comes next stands here once it is added.',
      },
    }
  : {
      both: 'Contacts and interactions',
      readers:
        'They hold personal data, so the deal team, approvers, operations and the auditor read them.',
      noContacts: 'Operations and the deal team record the people at a sponsor.',
      list: 'Interactions',
      latest: 'Latest interactions',
      one: 'interaction',
      none: {
        title: 'No interactions on record',
        detail:
          'A call, a meeting or a note appears here once somebody writes it down, and a message with one of the contacts once a colleague who opted in captures it.',
      },
    };

/** Tier chips: a core relationship in the brand tone, a sponsor on watch in the watch tone, the rest neutral. */
const TIER_TONES: Readonly<Record<string, Tone>> = {
  'sponsor_tier.core': 'brand',
  'sponsor_tier.watch': 'watch',
};

export function tierTone(tier: string): Tone {
  return TIER_TONES[tier] ?? 'neutral';
}

/**
 * Fund sizes are in the fund's own currency. formatMoneyM writes US dollars, so a fund in another
 * currency shows its code in place of the dollar sign ("EUR 500.0M"); the figure is never converted.
 */
export function fundSizeLabel(value: string | null, currency: string): string {
  return formatMoneyMIn(value, currency);
}

type SponsorFund = SponsorDetail['funds'][number];

/** Why what was committed is open: one of the commitments waits for an exchange rate. */
export const committedWaits = (rows: SponsorDetail['commitments']): string | undefined =>
  totalWaits(rows, 'committed', 'commitment');

/** The same of what was committed to one fund. */
export const fundWaits = (
  { commitments }: Pick<SponsorDetail, 'commitments'>,
  { id }: SponsorFund,
): string | undefined => committedWaits(commitments.filter((c) => c.sponsorFundId === id));

/**
 * What we committed to each fund, for the file of a table of them: in the currency of the book,
 * which its heading says where the size of a fund beside it is in another.
 */
export const ourCommitment = (funds: readonly SponsorFund[]): FileColumn<SponsorFund> => {
  const other = funds.find(({ currency }) => currency !== BOOK_CURRENCY);
  return [
    headedIn('Our commitment', BOOK_CURRENCY, other?.currency ?? BOOK_CURRENCY),
    'money',
    (fund) => fund.ourCommitment,
  ];
};

export function sponsorCountLabel(shown: number, total: number): string {
  const noun = total === 1 ? 'sponsor' : 'sponsors';
  return shown === total ? `${total} ${noun}` : `${shown} of ${total} ${noun}`;
}

export interface NavBars {
  /** Each position with a value: those held, and those sold for which something is still owed. */
  bars: BarDatum[];
  /** How many of the bars are of positions sold. */
  sold: number;
  /** Active positions left out because they have no Locked valuation. */
  withoutNav: number;
  /** Active positions left out because their value waits for an exchange rate (docs/08 rule 19.6). */
  withoutRate: number;
}

/**
 * NAV per position, largest first, for the bar chart: the bars add up to the NAV beside it, so a
 * sold position has one while something is still owed for it. Number is used for bar geometry
 * only; each label is the API's figure formatted. A company held twice gets its investment
 * number in the label so every bar stays distinct.
 */
export function navByPosition(positions: readonly InvestmentSummary[]): NavBars {
  const withNav = positions.filter(
    (p): p is InvestmentSummary & { nav: string } =>
      p.nav !== null && (p.isActive || Number(p.nav) > 0),
  );
  const names = new Map<string, number>();
  for (const p of withNav) names.set(p.companyName, (names.get(p.companyName) ?? 0) + 1);
  const bars = withNav
    .map((p) => {
      const apart = [
        ...((names.get(p.companyName) ?? 0) > 1 ? [p.investmentNumber] : []),
        ...(p.isActive ? [] : ['sold']),
      ];
      return {
        label: apart.length === 0 ? p.companyName : `${p.companyName} (${apart.join(', ')})`,
        value: Number(p.nav),
        display: formatMoneyM(p.nav),
      };
    })
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
  const open = positions.filter((p) => p.isActive && p.nav === null);
  const withoutRate = open.filter((p) => unconverted(p.converted, 'value') !== undefined).length;
  return {
    bars,
    sold: withNav.filter((p) => !p.isActive).length,
    withoutNav: open.length - withoutRate,
    withoutRate,
  };
}

/** What the bars are of: "2 active positions", "3 positions, 1 of them sold", "1 sold position". */
export function chartedWords(charted: number, sold: number): string {
  if (sold === 0) return plural(charted, 'active position');
  return sold === charted
    ? plural(charted, 'sold position')
    : `${plural(charted, 'position')}, ${sold} of them sold`;
}
