import { everything, everythingCommand } from './everything.js';
import { exportCommand, exportRecord } from './exports.js';
import type { RouteDefinition } from './route.js';
import { API_PREFIX } from './route.js';
import { searchAnswer, searchQuery } from './search.js';
import { changeViewCommand, keepViewCommand, keptViews } from './views.js';

/**
 * The routes that serve every list of the portal alike (decision 0041, D31): finding a record by
 * name in all of them at once, the record of a list that is taken away, everything in one file, and
 * the views that are kept of them. Each acts as the person who asks, so it can say nothing that a
 * list of theirs does not.
 */
export const LIST_ROUTES: readonly RouteDefinition[] = [
  {
    method: 'GET',
    path: `${API_PREFIX}/search`,
    summary:
      'Records of every kind whose names begin with the words typed, at most five of each beside how many there are; a record the caller may not see is neither there nor counted (SEC-5.3, SEC-8.5)',
    tags: ['lists'],
    roles: [],
    auth: true,
    query: searchQuery,
    response: searchAnswer,
  },
  {
    method: 'POST',
    path: `${API_PREFIX}/exports`,
    summary:
      'Records that a list is taken away as a file, by whom, with which filters and how many rows, before the page hands the file over; a list the caller may not read is refused, and one above the size in config needs a reason (SEC-5.5, SEC-11.1)',
    tags: ['lists'],
    roles: [],
    auth: true,
    body: exportCommand,
    responseStatus: 201,
    response: exportRecord,
  },
  {
    method: 'POST',
    path: `${API_PREFIX}/exports/everything`,
    summary:
      'Everything on record that the caller may read and what is worked out from it as of a date, sheet by sheet under names that stay (the data dictionary lists them), for the page to make one file of. It is on the audit trail as every list that is taken away, and above the size in config it needs a reason (SEC-5.5, SEC-11.1)',
    tags: ['lists'],
    roles: [],
    auth: true,
    body: everythingCommand,
    responseStatus: 201,
    response: everything,
  },
  {
    method: 'GET',
    path: `${API_PREFIX}/views`,
    summary:
      'The views the caller keeps and the ones the team shares, by name, of the pages whose list the caller reads. A filter that names a record the caller may not see is left out of its view and counted, never named (SEC-5.3)',
    tags: ['lists'],
    roles: [],
    auth: true,
    response: keptViews,
  },
  {
    method: 'POST',
    path: `${API_PREFIX}/views`,
    summary:
      'Keeps what the address of a page says under a name, for the caller or for the team, and answers every view as it is now. 403 for a page whose list the caller does not read; 409 when the caller has a view of that page by that name; 422 when a shared one would name a record behind a wall in its name or its search',
    tags: ['lists'],
    roles: [],
    auth: true,
    body: keepViewCommand,
    responseStatus: 201,
    response: keptViews,
  },
  {
    method: 'PATCH',
    path: `${API_PREFIX}/views/{id}`,
    summary:
      'Renames a view, puts other filters in it, shares it or stops sharing it: the person who keeps it, 403 for anyone else; and whether the page shows it first, for whoever may open it. 404 for a view the caller may not read',
    tags: ['lists'],
    roles: [],
    auth: true,
    body: changeViewCommand,
    response: keptViews,
  },
  {
    method: 'DELETE',
    path: `${API_PREFIX}/views/{id}`,
    summary:
      'Removes a view for everyone who has it: the person who keeps it. 403 for a view someone else shares, 404 for one the caller may not read',
    tags: ['lists'],
    roles: [],
    auth: true,
    response: keptViews,
  },
];
