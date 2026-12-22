import type { RecordKind, RecordRef } from '@pb/contracts';

/*
 * Where a record is opened. One map for every page that names records it did not list itself: the
 * audit trail, My work, tasks, comments and the calendar.
 */

/** The page of a record that has one, by the table it is kept in. */
const PAGES: Readonly<Record<string, string>> = {
  'core.client': '/reporting/clients/',
  'core.investment': '/portfolio/',
  'core.vehicle': '/portfolio/vehicles/',
  'core.sponsor': '/sponsors/',
  'mon.valuation': '/valuations/',
  'mon.capital_notice': '/capital-activity/',
  'doc.document': '/documents/',
  'deal.opportunity': '/pipeline/',
  'rpt.package': '/reporting/packages/',
  'rpt.weekly_issue': '/reporting/issues/',
};

/** The page of the record itself, or null for one that has none. */
export function pageOfRecord(entity: string, id: string): string | null {
  const page = PAGES[entity];
  return page === undefined ? null : `${page}${id}`;
}

/** The list a record without a page is worked in. */
const LISTS: Partial<Record<RecordKind, string>> = {
  'core.commitment': '/capital-activity/commitments',
  'mon.deal_change_request': '/valuations/changes',
  'ops.task': '/work',
};

/** The part of its owner's page a record is on, where that is not the first. */
const PARTS: Partial<Record<RecordKind, string>> = {
  'deal.closing': '/closing',
  'mon.underwriting_case': '/performance',
};

/**
 * Where a record named in a list is opened: its own page, the list it is worked in, or the page of
 * the record it stands under. Null for one nobody can open, such as a company we hold nothing of.
 */
export function recordPath({
  entity,
  id,
  under,
}: Pick<RecordRef, 'entity' | 'id' | 'under'>): string | null {
  const own = pageOfRecord(entity, id) ?? LISTS[entity];
  if (own !== undefined) return own;
  const above = under === null ? null : pageOfRecord(under.entity, under.id);
  return above === null ? null : `${above}${PARTS[entity] ?? ''}`;
}
