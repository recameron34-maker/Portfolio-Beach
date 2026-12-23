import type { RouteDefinition } from './route.js';
import { API_PREFIX } from './route.js';
import {
  scheduleCommandBody,
  scheduleEntriesAdded,
  scheduleEntriesBody,
  scheduleEntryBody,
  scheduleEntryRow,
} from './schedule.js';

/**
 * Who writes on the schedule: whoever writes a task (docs/18 section 26). Everyone signed in reads
 * it, and what is about a record where that record is read: row-level security says so.
 */
const SCHEDULE_WRITERS = ['deal_team', 'operations', 'approver', 'investor_relations'] as const;

export const SCHEDULE_ROUTES: readonly RouteDefinition[] = [
  {
    method: 'POST',
    path: `${API_PREFIX}/schedule-entries`,
    summary:
      'Add a meeting, an annual meeting, travel, time away or something else to the schedule of the team, for the people named or everybody, once or repeated (docs/18 section 26)',
    tags: ['work'],
    roles: SCHEDULE_WRITERS,
    auth: true,
    body: scheduleEntryBody,
    response: scheduleEntryRow,
    responseStatus: 201,
    idempotent: true,
  },
  {
    method: 'POST',
    path: `${API_PREFIX}/schedule-entries/batch`,
    summary:
      'Add several entries to the schedule of the team in one go, as they come out of a sheet: all of them, or none where one is wrong (docs/18 section 26)',
    tags: ['work'],
    roles: SCHEDULE_WRITERS,
    auth: true,
    body: scheduleEntriesBody,
    response: scheduleEntriesAdded,
    responseStatus: 201,
    idempotent: true,
  },
  {
    method: 'GET',
    path: `${API_PREFIX}/schedule-entries/{id}`,
    summary: 'One entry of the schedule as it is written, with its note and the days left out',
    tags: ['work'],
    roles: [],
    auth: true,
    response: scheduleEntryRow,
  },
  {
    method: 'POST',
    path: `${API_PREFIX}/schedule-entries/{id}/commands`,
    summary:
      'Change an entry on all its days, leave one day of a repeated entry out or put it back, or cancel it (docs/18 section 26)',
    tags: ['work'],
    roles: SCHEDULE_WRITERS,
    auth: true,
    body: scheduleCommandBody,
    response: scheduleEntryRow,
    idempotent: true,
    ifMatch: 'schedule_entry',
  },
];
