import type { RouteDefinition } from './route.js';
import { API_PREFIX } from './route.js';
import { reportDistributionBody, reportPackageDistribution } from './reporting.js';

/**
 * The route of the distribution log (docs/18 section 18, decision 0031 D27): a person records
 * that a kept file of a Released package was sent to someone on a day; the product sends nothing.
 * Operations, or investor relations entitled to the package's client, record in their own name,
 * and the package's detail lists each record to whoever reads the package. Refusals: 403 a role
 * that records none, 404 a package the caller may not record for, 422 a package not Released, a
 * file it does not serve or a day out of range, each with a sentence.
 */
export const DISTRIBUTION_ROUTES: readonly RouteDefinition[] = [
  {
    method: 'POST',
    path: `${API_PREFIX}/report-packages/{id}/distributions`,
    summary:
      "Record that a kept file of a Released package was sent to someone, in the recorder's own name: the file the package serves, who it went to, the day sent (not before the release day and not after today) and a note (operations, or investor relations entitled to the client)",
    tags: ['reporting'],
    roles: ['investor_relations', 'operations'],
    auth: true,
    body: reportDistributionBody,
    response: reportPackageDistribution,
    responseStatus: 201,
    idempotent: true,
  },
];
