import type { RouteDefinition } from './route.js';
import { API_PREFIX } from './route.js';
import { asOfQuery } from './schemas.js';
import * as s from './securities-reads.js';

/** The roles that read a company's securities records (docs/05; decision 0035, D21). */
export const SECURITIES_READ_ROLES = ['operations', 'deal_team', 'approver', 'auditor'] as const;
/** The roles that approve a row of the book, so may say what the classes on record are (decision 0041). */
const WRITERS = ['operations', 'deal_team', 'approver'] as const;

/**
 * The reads of the securities a position holds in its company (decision 0035, slice S9; docs/08
 * section 15). The records follow their position: the working roles read them, any other role is
 * 403, and a position or a class the caller cannot see is 404 (SEC-5.3). Only a co-investment or
 * a continuation vehicle holds securities: a fund commitment or a private credit position is 422
 * `validation` (D1). Every figure is worked out at read time from the Current records of the one
 * position named, and none totals a company across positions (D21).
 */
export const SECURITIES_ROUTES: readonly RouteDefinition[] = [
  {
    method: 'GET',
    path: `${API_PREFIX}/investments/{id}/securities`,
    summary:
      'What a position holds in its company, class by class, on a date: every class recorded through the position with its terms, our shares (look-through counted), its preference and conversion, ownership as converted and fully diluted, what each purchase cost a share, and the value of a share at the latest Locked mark and value to cost, each figure null beside its reason (404 when not visible; 422 for a position that holds no securities)',
    tags: ['portfolio'],
    roles: [...SECURITIES_READ_ROLES],
    auth: true,
    query: asOfQuery,
    response: s.positionSecurities,
  },
  {
    method: 'GET',
    path: `${API_PREFIX}/security-classes/{id}`,
    summary:
      'One class of securities: every version of its terms, oldest first, with its rights, its source, and who entered, changed and approved it, when and why (404 when not visible)',
    tags: ['portfolio'],
    roles: [...SECURITIES_READ_ROLES],
    auth: true,
    response: s.securityClassRead,
  },
  {
    method: 'GET',
    path: `${API_PREFIX}/investments/{id}/securities/payoff`,
    summary:
      "The payoff curve of a position's company on a date (docs/08 rule 15.8): every breakpoint of the stack the position records, what changes there and what each class and our holding are paid, then the end point, or the first reason the stack gives no curve (404 when not visible; 422 for a position that holds no securities)",
    tags: ['portfolio'],
    roles: [...SECURITIES_READ_ROLES],
    auth: true,
    query: asOfQuery,
    response: s.securitiesPayoff,
  },
  {
    method: 'GET',
    path: `${API_PREFIX}/investments/{id}/securities/at-mark`,
    summary:
      "A position's Locked mark through its company's waterfall (docs/08 rule 15.9): the company value the mark implies, the value of a share of every class there, and the mark against our payout at the sponsor's reported company value for the same period, inside or outside the tolerance, never adjusted (the latest Locked mark on or before today unless a period end is named; 404 when not visible; 422 for a position that holds no securities)",
    tags: ['portfolio'],
    roles: [...SECURITIES_READ_ROLES],
    auth: true,
    query: s.securitiesAtMarkQuery,
    response: s.securitiesAtMark,
  },
  {
    method: 'GET',
    path: `${API_PREFIX}/investments/{id}/capital-structure`,
    summary:
      "A position's company as recorded through the position on a date: its counts rolled to the date, the stack the waterfall reads with each claim's total, the payoff curve's breakpoints, a sale on the date at the value asked for (else at the reported company value, else at the one the mark implies) with what we receive and our multiple, and the waterfall at the position's reported company value (the latest approved quarter on or before the date) and at the company value its latest Locked mark implies, each on the stack of its own period end, or what is missing by class; a right no rule models stops them all unless the answer is asked for without it (404 when not visible; 422 for a position that holds no securities)",
    tags: ['portfolio'],
    roles: [...SECURITIES_READ_ROLES],
    auth: true,
    query: s.capitalStructureQuery,
    response: s.capitalStructure,
  },
  {
    method: 'POST',
    path: `${API_PREFIX}/investments/{id}/securities/class-list`,
    summary:
      'Say whether the classes on record are all the company has, in your own name (decision 0041, D21): it names the classes you saw, so it is refused (409) when others are on record, and a class recorded later ends it; saying again what stands changes nothing (404 when not visible; 422 for a position that holds no securities)',
    tags: ['portfolio'],
    roles: [...WRITERS],
    auth: true,
    body: s.classListBody,
    response: s.companyClasses,
  },
];
