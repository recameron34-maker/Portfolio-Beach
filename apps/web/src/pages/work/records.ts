import { normalizeName } from '@pb/validation';
import type { FundCommitmentRow, InvestmentSummary, TaskAbout } from '@pb/contracts';

/*
 * The records a task can be about, as a person looks for them: by name, from the lists they read
 * anyway, so nobody is offered a record they cannot open. Pure.
 */

export interface RecordChoice extends TaskAbout {
  name: string;
  /** What tells it from another of the same name. */
  what: string;
}

type Named = readonly { id: string; name: string }[];

/** The lists they are taken from; one the reader's role does not open is left out. */
export interface RecordLists {
  vehicles?: Named | undefined;
  sponsors?: Named | undefined;
  clients?: Named | undefined;
  deals?: Named | undefined;
  commitments?:
    | readonly Pick<FundCommitmentRow, 'sponsorFundId' | 'sponsorFundName' | 'sponsorName'>[]
    | undefined;
  investments?:
    | readonly Pick<
        InvestmentSummary,
        | 'id'
        | 'companyId'
        | 'companyName'
        | 'vehicleName'
        | 'sponsorFundId'
        | 'sponsorFundName'
        | 'sponsorName'
      >[]
    | undefined;
}

const byName = new Intl.Collator('en-US').compare;

/** Every record of the lists once, by name. A fund and a company are named by what we hold in them. */
export function recordChoices(lists: RecordLists): RecordChoice[] {
  const found = new Map<string, RecordChoice>();
  const add = (
    entity: TaskAbout['entity'],
    id: string | null,
    name: string | null,
    what: string,
  ): void => {
    if (id !== null && name !== null) found.set(`${entity} ${id}`, { entity, id, name, what });
  };
  for (const v of lists.vehicles ?? []) add('core.vehicle', v.id, v.name, 'Vehicle');
  for (const s of lists.sponsors ?? []) add('core.sponsor', s.id, s.name, 'Sponsor');
  for (const c of lists.clients ?? []) add('core.client', c.id, c.name, 'Client');
  for (const d of lists.deals ?? []) add('deal.opportunity', d.id, d.name, 'Deal');
  for (const k of lists.commitments ?? [])
    add('core.sponsor_fund', k.sponsorFundId, k.sponsorFundName, `Fund of ${k.sponsorName}`);
  for (const i of lists.investments ?? []) {
    add('core.sponsor_fund', i.sponsorFundId, i.sponsorFundName, `Fund of ${i.sponsorName}`);
    add('core.portfolio_company', i.companyId, i.companyName, 'Company');
    add('core.investment', i.id, `${i.companyName}, ${i.vehicleName}`, 'Investment');
  }
  return [...found.values()].sort((a, b) => byName(a.name, b.name) || byName(a.what, b.what));
}

/** As many as a person reads down; typing another letter finds the rest. */
const MOST_OFFERED = 50;

/** The records whose names hold the words typed. */
export function matching(choices: readonly RecordChoice[], typed: string): RecordChoice[] {
  const sought = normalizeName(typed);
  return choices.filter(({ name }) => normalizeName(name).includes(sought)).slice(0, MOST_OFFERED);
}
