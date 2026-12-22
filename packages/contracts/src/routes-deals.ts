import * as d from './deals.js';
import { reportFileBytes } from './reporting.js';
import { API_PREFIX, DECK_MEDIA_TYPE, DOCUMENT_MEDIA_TYPE } from './route.js';
import type { FileMediaType, RouteDefinition } from './route.js';
import * as s from './schemas.js';

/*
 * What stands beside a deal, and what is learned from all of them (docs/04 M5, decision 0041 D33).
 * Every command answers with the deal's dossier, so the page redraws from one read. A deal the
 * caller may not see is 404 on every one of these routes, and is in none of the lists.
 */

const READ_ROLES = [
  'viewer',
  'deal_team',
  'operations',
  'approver',
  'investor_relations',
  'auditor',
] as const;
/** Who may sit on the committee and vote (docs/18 section 4.2). */
const VOTING_ROLES = ['deal_team', 'operations', 'approver', 'investor_relations'] as const;
const WRITES = ['deal_team', 'approver'] as const;

/** A paper is a Word document or a deck. */
export const PAPER_MEDIA_TYPES: readonly FileMediaType[] = [DOCUMENT_MEDIA_TYPE, DECK_MEDIA_TYPE];

const DEAL = `${API_PREFIX}/opportunities/{id}`;

const reads = (
  route: Pick<RouteDefinition, 'path' | 'summary' | 'query' | 'response'> &
    Partial<RouteDefinition>,
): RouteDefinition => ({
  method: 'GET',
  tags: ['pipeline'],
  roles: [...READ_ROLES],
  auth: true,
  ...route,
});

/** A command on a deal: said once, repeated by its key, answered with the dossier. */
const says = (
  path: string,
  summary: string,
  roles: readonly string[],
  body: RouteDefinition['body'],
  more: Partial<RouteDefinition> = {},
): RouteDefinition => ({
  method: 'POST',
  path: `${DEAL}${path}`,
  summary,
  tags: ['pipeline'],
  roles: [...roles],
  auth: true,
  ...(body === undefined ? {} : { body }),
  response: d.dealDossier,
  idempotent: true,
  ...more,
});

const file = (path: string, summary: string, types: readonly FileMediaType[]): RouteDefinition =>
  reads({ path, summary, response: reportFileBytes, responseContentType: types });

export const DEAL_ROUTES: readonly RouteDefinition[] = [
  reads({
    path: `${DEAL}/dossier`,
    summary:
      'What stands beside a deal: the terms offered and where each was read, earlier deals and positions, the funds before it, conflicts, votes, the split, background checks and papers (404 when walled)',
    response: d.dealDossier,
  }),
  says(
    '/follow-ups',
    'Record what became of a deal we passed on: a line, its source and the day',
    WRITES,
    d.dealFollowUpBody,
    { responseStatus: 201 },
  ),
  says(
    '/conflict-checks',
    'Record whether there is a conflict, by an approver who does not lead the deal (docs/18 section 4.1)',
    ['approver'],
    d.conflictCheckBody,
    { responseStatus: 201 },
  ),
  says(
    '/votes',
    'Vote on a deal at the committee, with a comment; a later vote takes the place of an earlier one (docs/18 section 4.2)',
    VOTING_ROLES,
    d.icVoteBody,
    { responseStatus: 201 },
  ),
  says(
    '/splits',
    'Share a deal between our vehicles: by the policy at once, or another way with a reason for an approver (docs/18 section 4.3)',
    ['deal_team', 'operations'],
    d.splitBody,
    { responseStatus: 201 },
  ),
  says(
    '/splits/{splitId}/commands',
    'Approve, return or withdraw a split that is not the one the policy gives',
    ['deal_team', 'operations', 'approver'],
    d.splitCommandBody,
  ),
  says(
    '/background-checks',
    'Ask for a background check on the sponsor, one of its people or the company; its task holds the way to the committee (docs/18 section 4.4)',
    WRITES,
    d.backgroundCheckBody,
    { responseStatus: 201 },
  ),
  says(
    '/background-checks/{checkId}/commands',
    'Record that a background check was made, by whom, when and its outcome word, or cancel it',
    WRITES,
    d.backgroundCheckCommandBody,
  ),
  says(
    '/paper-parts/{part}',
    'Write one part of the papers of a deal, where the record cannot speak for itself',
    WRITES,
    d.paperPartBody,
    { method: 'PUT' },
  ),
  says(
    '/papers',
    'Send a paper: the version made now is kept with its hash and never changes',
    WRITES,
    d.paperBody,
    { responseStatus: 201 },
  ),
  {
    ...file(
      `${DEAL}/papers/draft`,
      'The paper as it would be sent now, marked as a draft',
      PAPER_MEDIA_TYPES,
    ),
    query: d.paperDraftQuery,
  },
  file(`${DEAL}/papers/{paperId}/file`, 'A paper as it was sent', PAPER_MEDIA_TYPES),
  file(
    `${DEAL}/ic-decisions/{decisionId}/minute`,
    'The minute of a committee decision as a Word file: who voted how, the decision and its conditions',
    [DOCUMENT_MEDIA_TYPE],
  ),
  reads({
    path: `${API_PREFIX}/deals/offers`,
    summary:
      'What each sponsor offered and what we answered: taken, passed and why, days to answer, asked for and received, and the clients that took part',
    query: d.offerLogQuery,
    response: d.offerLog,
  }),
  reads({
    path: `${API_PREFIX}/deals/decisions`,
    summary: 'Every committee decision and every pass, searched and filtered',
    query: d.decisionQuery,
    response: d.decisionList,
  }),
  reads({
    path: `${API_PREFIX}/deals/coming-back`,
    summary:
      'The funds whose manager is expected to raise again, how much of each is invested, who decided last time and what they wanted to see',
    query: s.asOfQuery,
    response: d.comingBackList,
  }),
  reads({
    path: `${API_PREFIX}/deals/team`,
    summary: 'The people a deal can be given to and a committee can be made of',
    response: d.teamList,
  }),
  reads({
    path: `${API_PREFIX}/committee`,
    summary: 'Who votes on a deal and how many are needed; nobody means one recorded decision',
    response: d.committee,
  }),
  {
    method: 'PUT',
    path: `${API_PREFIX}/committee`,
    summary: 'Set who votes on a deal and how many are needed, or that there is no committee',
    tags: ['pipeline'],
    roles: ['approver'],
    auth: true,
    body: d.committeeBody,
    response: d.committee,
    idempotent: true,
  },
  reads({
    path: `${API_PREFIX}/closings`,
    summary: 'The deals closed in a month, each to be confirmed by a person',
    tags: ['closings'],
    query: d.closingMonthQuery,
    response: d.closingMonth,
  }),
  {
    method: 'POST',
    path: `${API_PREFIX}/closings/{id}/confirmations`,
    summary: 'Confirm a closing of the month as it stands: its date and its amount',
    tags: ['closings'],
    roles: ['operations', 'approver'],
    auth: true,
    body: d.closingConfirmBody,
    response: d.closingMonth,
    responseStatus: 201,
    idempotent: true,
  },
  {
    ...file(
      `${API_PREFIX}/closings/{id}/memo`,
      'The closing memo as a Word file, with the index of its documents and who signed each',
      [DOCUMENT_MEDIA_TYPE],
    ),
    tags: ['closings'],
  },
];
