import { exportCommand, exportRecord } from './exports.js';
import type { RouteDefinition } from './route.js';
import { API_PREFIX } from './route.js';
import { searchAnswer, searchQuery } from './search.js';

/**
 * The routes that serve every list of the portal alike (decision 0041, D31): finding a record by
 * name in all of them at once, and the record of a list that is taken away. Each acts as the
 * person who asks, so it can say nothing that a list of theirs does not.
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
];
