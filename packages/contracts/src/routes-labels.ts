import {
  labelCommandBody,
  labelProposalBody,
  labelsOfFile,
  papersByManager,
  rememberedLabel,
} from './labels.js';
import type { RouteDefinition } from './route.js';
import { API_PREFIX } from './route.js';

/**
 * The routes of what the papers of a manager call a figure (decision 0041 D41, docs/18 section 29).
 * They are read by the people who read the book, proposed by whoever adds papers and put in use by
 * an approver, each inside the wall of the manager: one behind it is not there (404).
 */
export const LABEL_ROUTES: readonly RouteDefinition[] = [
  {
    method: 'GET',
    path: `${API_PREFIX}/data/labels`,
    summary:
      'The papers figures were taken from, by manager and kind, with how many of those a person had to give by hand, and every label that is remembered for a manager with what came of trying it (operations, deal team, approvers and the auditor)',
    tags: ['data'],
    roles: ['operations', 'deal_team', 'approver', 'auditor'],
    auth: true,
    response: papersByManager,
  },
  {
    method: 'GET',
    path: `${API_PREFIX}/book/files/{id}/labels`,
    summary:
      'What a person gave by hand on the papers of a file whose rows are approved, each with the label that was proposed for it (operations, deal team, approvers and the auditor)',
    tags: ['book'],
    roles: ['operations', 'deal_team', 'approver', 'auditor'],
    auth: true,
    response: labelsOfFile,
  },
  {
    method: 'POST',
    path: `${API_PREFIX}/book/files/{id}/labels`,
    summary:
      'Has the label beside a figure that was given by hand remembered for the papers of its manager: it is tried on those on record and waits for an approver. 422 where no label tells the figure from the others, or where one of those papers would be read otherwise than it was approved, with that paper named (operations, deal team)',
    tags: ['book'],
    roles: ['operations', 'deal_team'],
    auth: true,
    body: labelProposalBody,
    response: rememberedLabel,
    responseStatus: 201,
    idempotent: true,
  },
  {
    method: 'POST',
    path: `${API_PREFIX}/remembered-labels/{id}/commands`,
    summary:
      'Moves a label through docs/18 section 29: approve and switch_on try it again and put it in use (approvers), turn_down leaves it off (approvers, or whoever proposed it), switch_off takes it out of use at once (operations, deal team, approvers)',
    tags: ['data'],
    roles: ['operations', 'deal_team', 'approver'],
    auth: true,
    body: labelCommandBody,
    response: rememberedLabel,
    idempotent: true,
    ifMatch: 'label',
  },
];
