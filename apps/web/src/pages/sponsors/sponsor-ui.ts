import type { InvestmentSummary, SponsorSummary } from '@pb/contracts';
import type { BarDatum } from '../../components/charts/index.js';
import type { Tone } from '../../components/ui.js';
import { privateMode } from '../../app/env.js';
import { formatMoneyM, formatMoneyMIn } from '../../lib/format.js';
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

/** Sponsors whose name contains the search text, ignoring case and surrounding spaces. */
export function filterSponsors(items: readonly SponsorSummary[], search: string): SponsorSummary[] {
  const needle = search.trim().toLowerCase();
  return needle === '' ? [...items] : items.filter((s) => s.name.toLowerCase().includes(needle));
}

export function sponsorCountLabel(shown: number, total: number): string {
  const noun = total === 1 ? 'sponsor' : 'sponsors';
  return shown === total ? `${total} ${noun}` : `${shown} of ${total} ${noun}`;
}

export interface NavBars {
  bars: BarDatum[];
  /** Active positions left out because they have no Locked valuation. */
  withoutNav: number;
}

/**
 * NAV per active position, largest first, for the bar chart. Number is used for bar geometry
 * only; each label is the API's figure formatted. A company held twice gets its investment
 * number in the label so every bar stays distinct.
 */
export function navByPosition(positions: readonly InvestmentSummary[]): NavBars {
  const active = positions.filter((p) => p.isActive);
  const withNav = active.filter((p): p is InvestmentSummary & { nav: string } => p.nav !== null);
  const names = new Map<string, number>();
  for (const p of withNav) names.set(p.companyName, (names.get(p.companyName) ?? 0) + 1);
  const bars = withNav
    .map((p) => ({
      label:
        (names.get(p.companyName) ?? 0) > 1
          ? `${p.companyName} (${p.investmentNumber})`
          : p.companyName,
      value: Number(p.nav),
      display: formatMoneyM(p.nav),
    }))
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
  return { bars, withoutNav: active.length - withNav.length };
}
