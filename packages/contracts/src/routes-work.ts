import { calendarPage, calendarQuery } from './calendar.js';
import type { RouteDefinition } from './route.js';
import { API_PREFIX } from './route.js';
import * as t from './tasks.js';
import { workListQuery, workPage } from './work.js';

/**
 * Who writes a task or a comment (docs/18 section 26). Everyone signed in reads them, each where
 * the record they are about is read: row-level security says so, and answers nothing otherwise.
 * Whoever a task is given to finishes it, whatever their role, so its commands are open to
 * everyone and the table of moves says who may do what.
 */
const WORK_ROLES = ['deal_team', 'operations', 'approver', 'investor_relations'] as const;

export const WORK_ROUTES: readonly RouteDefinition[] = [
  {
    method: 'GET',
    path: `${API_PREFIX}/work`,
    summary:
      'My work: every record that waits for somebody, worked out when it is read, with what it asks for, whom it waits for and by when; their own lines, or everything they read (docs/18 section 26)',
    tags: ['work'],
    roles: [],
    auth: true,
    query: workListQuery,
    response: workPage,
  },
  {
    method: 'GET',
    path: `${API_PREFIX}/calendar`,
    summary:
      'The team schedule: notices, deals, the papers, values and reports of each quarter, planned exits, commitments, terms, tasks and what the team put on it, for up to a year of months (docs/18 section 26)',
    tags: ['work'],
    roles: [],
    auth: true,
    query: calendarQuery,
    response: calendarPage,
  },
  {
    method: 'GET',
    path: `${API_PREFIX}/people`,
    summary:
      'The people a task or a deal can be given to, a comment can name and a committee can be made of, by name',
    tags: ['work'],
    roles: [],
    auth: true,
    response: t.peopleList,
  },
  {
    method: 'GET',
    path: `${API_PREFIX}/tasks`,
    summary:
      'Tasks the caller reads, of one record or all: the open ones by due date, or the done ones by the day they were done',
    tags: ['work'],
    roles: [],
    auth: true,
    query: t.taskListQuery,
    response: t.taskPage,
  },
  {
    method: 'POST',
    path: `${API_PREFIX}/tasks`,
    summary:
      'Add a task about a record or about none, for a person inside the walls of that record or for nobody yet; a question of a client says who asked and when',
    tags: ['work'],
    roles: WORK_ROLES,
    auth: true,
    body: t.taskCreateBody,
    response: t.taskRow,
    responseStatus: 201,
    idempotent: true,
  },
  {
    method: 'POST',
    path: `${API_PREFIX}/tasks/{id}/commands`,
    summary:
      'Change a task, finish it with a note, or open it again; the person it is given to finishes it whatever their role (docs/18 section 26)',
    tags: ['work'],
    roles: [],
    auth: true,
    body: t.taskCommandBody,
    response: t.taskRow,
    idempotent: true,
    ifMatch: 'task',
  },
  {
    method: 'GET',
    path: `${API_PREFIX}/comments`,
    summary:
      'What the team said about one record, the newest first; what is said about a deal is read by the deal team, approvers and the auditor',
    tags: ['work'],
    roles: [],
    auth: true,
    query: t.commentListQuery,
    response: t.commentPage,
  },
  {
    method: 'POST',
    path: `${API_PREFIX}/comments`,
    summary:
      'Say something about a record, naming colleagues who are inside its walls. A comment is never changed or deleted',
    tags: ['work'],
    roles: WORK_ROLES,
    auth: true,
    body: t.commentCreateBody,
    response: t.commentRow,
    responseStatus: 201,
    idempotent: true,
  },
  {
    method: 'POST',
    path: `${API_PREFIX}/comments/opened`,
    summary: 'The caller has a record open: the comments on it that name them stop waiting',
    tags: ['work'],
    roles: [],
    auth: true,
    body: t.commentsOpenedBody,
    response: t.commentsOpened,
  },
];
