import { figureTrace, figureTraceQuery } from './figures.js';
import type { RouteDefinition } from './route.js';
import { API_PREFIX } from './route.js';

/** Where a figure comes from: open to everyone who reads the figure, with what they may read of it. */
export const FIGURE_ROUTES: readonly RouteDefinition[] = [
  {
    method: 'GET',
    path: `${API_PREFIX}/figures/trace`,
    summary:
      'What a figure of a position, a vehicle or the portfolio is made of: payments, stated totals and Locked values with the file or document each came from, or the positions of a pool; the lines add up to the figure (404 when not visible)',
    tags: ['portfolio'],
    roles: [],
    auth: true,
    query: figureTraceQuery,
    response: figureTrace,
  },
];
