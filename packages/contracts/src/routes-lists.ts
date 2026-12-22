import type { RouteDefinition } from './route.js';
import { API_PREFIX } from './route.js';
import { searchAnswer, searchQuery } from './search.js';

/**
 * The routes that serve every list of the portal alike (decision 0041, D31): finding a record by
 * name in all of them at once. Each asks the lists themselves, as the person who asks, so it can
 * say nothing that a list of theirs does not.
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
];
