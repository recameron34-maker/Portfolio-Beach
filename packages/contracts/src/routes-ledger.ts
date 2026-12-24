import { capitalLeftDetail, capitalLeftList } from './capital-left.js';
import { companyDetail, companyList } from './companies.js';
import { cashFlowListQuery, cashFlowPage } from './ledger.js';
import { dealLimits, limitList, limitListQuery } from './limits.js';
import type { RouteDefinition } from './route.js';
import { API_PREFIX } from './route.js';
import { ALL_CLIENT_ROLES, asOfQuery, partsSoldView } from './schemas.js';

/** One ledger, sales, companies across vehicles, capital left and limits (decision 0041, D27). */
export const LEDGER_ROUTES: readonly RouteDefinition[] = [
  {
    method: 'GET',
    path: `${API_PREFIX}/cash-flows`,
    summary:
      'Every payment on record, newest first, with where it came from and the notice it settled; the totals of what is asked for by type, beside what the investments, the vehicles and Home show as paid in and received (M16)',
    tags: ['capital'],
    roles: [],
    auth: true,
    query: cashFlowListQuery,
    response: cashFlowPage,
  },
  {
    method: 'GET',
    path: `${API_PREFIX}/analytics/parts-sold`,
    summary:
      'The parts sold of the positions still held on the as-of date, the newest first: what each part cost, what it brought and its multiple, with what is left of the position, and what they come to together (M12)',
    tags: ['analytics'],
    roles: [],
    auth: true,
    query: asOfQuery,
    response: partsSoldView,
  },
  {
    method: 'GET',
    path: `${API_PREFIX}/companies`,
    summary:
      'Every company our vehicles or the funds they are in hold on the as-of date, or our vehicles have sold: the value and the cost held directly with their share of the NAV, our part through funds as an estimate that is in no NAV, the newest quarter of its own figures and what the watchlist says of it; the totals add up to the NAV of Home (M9)',
    tags: ['portfolio'],
    roles: [],
    auth: true,
    query: asOfQuery,
    response: companyList,
  },
  {
    method: 'GET',
    path: `${API_PREFIX}/companies/{id}`,
    summary:
      'One company across our vehicles and the funds that hold it: each position with its figures and flags, what each fund states and what our part of it is, the deals about it, its own quarters and what our positions were worth at each quarter end; 404 for one that is not on record or of which all that is known is past a wall (M9)',
    tags: ['portfolio'],
    roles: [],
    auth: true,
    query: asOfQuery,
    response: companyDetail,
  },
  {
    method: 'GET',
    path: `${API_PREFIX}/capital-left`,
    summary:
      'What each vehicle has left to invest on the as-of date: what its clients committed, less what its investments and its commitments to funds take of that, the deals agreed and not closed and the reserve it keeps, or what is missing for a total; for those who read every client (M17)',
    tags: ['portfolio'],
    roles: ALL_CLIENT_ROLES,
    auth: true,
    query: asOfQuery,
    response: capitalLeftList,
  },
  {
    method: 'GET',
    path: `${API_PREFIX}/capital-left/{id}`,
    summary:
      'What one vehicle has left to invest, and what each line of it is made of: its clients, each investment and commitment with what was paid and what is still to be paid, the deals and every reserve on record; 404 for a vehicle that is not on record (M17)',
    tags: ['portfolio'],
    roles: ALL_CLIENT_ROLES,
    auth: true,
    query: asOfQuery,
    response: capitalLeftDetail,
  },
  {
    method: 'GET',
    path: `${API_PREFIX}/limits`,
    summary:
      'The limits in force on the as-of date, of every vehicle and client or of one, each beside what is held and agreed: over, near or within, and what each of its lines may still take; the ones from a later day named. A limit of a vehicle is for those who read every client, one of a client for those who may read that client, and nobody is told of another (M17, SEC-5.2)',
    tags: ['portfolio'],
    roles: [],
    auth: true,
    query: limitListQuery,
    response: limitList,
  },
  {
    method: 'GET',
    path: `${API_PREFIX}/opportunities/{id}/limits`,
    summary:
      'What a deal would do to the limits of the vehicles its allocations name and of their clients: where each stands without it and with it; nothing for a deal that is closed or passed, 404 for one the caller cannot see (M5)',
    tags: ['pipeline'],
    roles: ALL_CLIENT_ROLES,
    auth: true,
    query: asOfQuery,
    response: dealLimits,
  },
];
