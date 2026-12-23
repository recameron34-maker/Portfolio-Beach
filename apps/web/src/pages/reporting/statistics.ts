import { addDays, isCalendarDate } from '@pb/calc';
import {
  STATISTIC_NAMES,
  STATISTIC_READERS,
  statisticLabel,
  statisticProposalBody,
} from '@pb/contracts';
import type {
  ApprovedStatistic,
  Principal,
  StatisticProposalBody,
  StatisticState,
} from '@pb/contracts';
import { statisticExpired } from '@pb/workflows';
import definitions from '../../../../../config/definitions.json';
import type { Tone } from '../../components/ui.js';
import { dayOf } from '../../lib/day.js';
import { formatDate, groupThousands } from '../../lib/format.js';
import { quarterChoices } from './packages/packages.js';

/*
 * The approved statistics in words (docs/04 M19, docs/18 section 21, decision 0031 S29): a
 * statistic's dates, state and people as the Disclosures tab writes them, who may do what to it,
 * and the form that proposes one. Every date is judged against the API clock's day the register
 * was read on, never the browser's. The API judges every write again; the page only spares the
 * person a request it can already tell would be refused.
 */

const EXPIRY_KEY = 'reporting.statisticExpiryDays';

/** The default expiry's distance from the clock's day: a whole number of days above zero. Throws naming the key (rule 9). */
export function parseExpiryDays(value: unknown): number {
  if (typeof value === 'number' && Number.isInteger(value) && value > 0) return value;
  throw new Error(`${EXPIRY_KEY} must be a whole number of days above zero`);
}

/** How many days after the clock's day the proposal form's expiry starts (config/definitions.json). */
export const STATISTIC_EXPIRY_DAYS: number = parseExpiryDays(
  definitions.reporting.statisticExpiryDays,
);

/** A Proposed statistic waits for an approver, an Approved one is what reports cite, a Withdrawn one is history. */
export const STATISTIC_TONES: Readonly<Record<StatisticState, Tone>> = {
  Proposed: 'watch',
  Approved: 'good',
  Withdrawn: 'neutral',
};

/** A statistic as a person names it: "Co-investments completed as of Mar 31, 2025". */
export const statisticTitle = (s: Pick<ApprovedStatistic, 'name' | 'asOf'>): string =>
  `${statisticLabel(s.name)} as of ${formatDate(s.asOf)}`;

/** The value as a page prints it: a count in groups of three. */
export const statisticValue = (s: Pick<ApprovedStatistic, 'value'>): string =>
  groupThousands(s.value);

const onDay = (at: string | null): string => formatDate(at === null ? null : dayOf(at));

/**
 * A statistic's facts in words: its as-of date, its expiry (the last day a report may cite it),
 * who proposed it and when, and who approved it or what it waits for; a Withdrawn one adds who
 * withdrew it, when and why.
 */
export function statisticFacts(s: ApprovedStatistic, today: string): string[] {
  const expired = statisticExpired(s.expiresAt, today);
  const facts = [
    `As of ${formatDate(s.asOf)}`,
    expired ? `Its last day was ${formatDate(s.expiresAt)}` : `Expires ${formatDate(s.expiresAt)}`,
    `Proposed by ${s.proposedBy.name} on ${onDay(s.proposedAt)}`,
  ];
  if (s.approvedBy !== null)
    facts.push(`Approved by ${s.approvedBy.name} on ${onDay(s.approvedAt)}`);
  else if (s.state === 'Proposed')
    facts.push(
      expired
        ? 'Expired before it was approved: an approver withdraws it'
        : 'Waiting for an approver who did not propose it',
    );
  if (s.state === 'Withdrawn' && s.withdrawnBy !== null)
    facts.push(
      `Withdrawn by ${s.withdrawnBy.name} on ${onDay(s.withdrawnAt)}: ${s.withdrawReason ?? ''}`.trim(),
    );
  return facts;
}

/** What a reader may do on the register (decision 0031, As built: Group E). */
export interface StatisticRights {
  read: boolean;
  propose: boolean;
  approve: (s: ApprovedStatistic) => boolean;
  withdraw: (s: ApprovedStatistic) => boolean;
}

/**
 * Investor relations, approvers, operations and the auditor read the register. Investor
 * relations propose; an approver who did not propose a statistic approves it while its expiry has
 * not passed on the clock's day; an approver withdraws one that is Proposed or Approved.
 */
export function statisticRights(me: Principal | undefined, today: string): StatisticRights {
  const roles = me?.roles ?? [];
  const approver = roles.includes('approver');
  return {
    read: roles.some((r) => (STATISTIC_READERS as readonly string[]).includes(r)),
    propose: roles.includes('investor_relations'),
    approve: (s) =>
      approver &&
      s.state === 'Proposed' &&
      s.proposedBy.id !== me?.userId &&
      !statisticExpired(s.expiresAt, today),
    withdraw: (s) => approver && s.state !== 'Withdrawn',
  };
}

/** The proposal form as the person fills it in: each field as text until it is sent. */
export type ProposalForm = Record<keyof StatisticProposalBody, string>;

/**
 * The quarter ends a statistic may be counted as of: the latest that has ended before the clock's
 * day first. The clock's own day has not ended, so a close booked later that day could still
 * change the count, and the API refuses it.
 */
export const statisticQuarterChoices = (today: string): string[] =>
  isCalendarDate(today) ? quarterChoices(addDays(today, -1)) : [];

/** The proposal form as it opens: the register's first statistic, the latest quarter end that has ended, the configured expiry. */
export function proposalFor(today: string): ProposalForm {
  return {
    name: STATISTIC_NAMES[0] ?? '',
    asOf: statisticQuarterChoices(today)[0] ?? '',
    expiresAt: isCalendarDate(today) ? addDays(today, STATISTIC_EXPIRY_DAYS) : '',
  };
}

/** What the API would refuse in a proposal, by field, in the words of the transition table. */
export function proposalProblems(
  form: ProposalForm,
  today: string,
): Partial<Record<keyof ProposalForm, string>> {
  const problems: Partial<Record<keyof ProposalForm, string>> = {};
  if (!(STATISTIC_NAMES as readonly string[]).includes(form.name))
    problems.name = 'Choose a statistic.';
  if (!isCalendarDate(form.asOf)) problems.asOf = 'Choose the quarter end it is counted as of.';
  else if (form.asOf >= today) problems.asOf = 'Choose a quarter end that has ended.';
  if (!isCalendarDate(form.expiresAt))
    problems.expiresAt = 'Give the last day a report may cite it.';
  else if (isCalendarDate(form.asOf) && form.expiresAt <= form.asOf)
    problems.expiresAt = 'The expiry is after the as-of date.';
  else if (statisticExpired(form.expiresAt, today))
    problems.expiresAt = 'The expiry is today or later.';
  return problems;
}

/** The body a form sends, or null while it has a problem (the API judges it again). */
export function proposalBody(form: ProposalForm, today: string): StatisticProposalBody | null {
  if (Object.keys(proposalProblems(form, today)).length > 0) return null;
  const parsed = statisticProposalBody.safeParse(form);
  return parsed.success ? parsed.data : null;
}
