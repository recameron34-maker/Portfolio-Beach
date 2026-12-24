import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import type { QueryKey, UseMutationResult } from '@tanstack/react-query';
import {
  capitalStructure,
  companyClasses,
  positionSecurities,
  securityClassRead,
} from '@pb/contracts';
import type { ClassListBody, CompanyClasses } from '@pb/contracts';
import { EQUITY_DEAL_TYPES } from '@pb/workflows';
import { api } from '../../api/client.js';
import { invalidate, post } from '../../app/mutations.js';
import { mayUse, routeRoles } from '../pipeline/pipeline.js';

/*
 * The reads and the one command of the classes of a company, beside the tab that shows them
 * (decision 0041, D21). A class or a right itself is written through the book's forms.
 */

const READERS = routeRoles('GET', '/investments/{id}/securities');
const SAYERS = routeRoles('POST', '/investments/{id}/securities/class-list');

/** Whether the signed-in roles see the classes of a company. */
export const canReadClasses = (roles: readonly string[]): boolean => mayUse(roles, READERS);

/** Whether the signed-in roles may say that the classes on record are all there are. */
export const canSayAllClasses = (roles: readonly string[]): boolean => mayUse(roles, SAYERS);

/** Whether a position holds shares or notes of a company itself: a fund's commitment and a loan do not. */
export const holdsClasses = ({ dealType }: { dealType: string }): boolean =>
  EQUITY_DEAL_TYPES.includes(dealType);

const pathOf = (investmentId: string): string =>
  `/api/v1/investments/${encodeURIComponent(investmentId)}`;

/** The key all reads of one position's classes sit under. */
const keyOf = (investmentId: string): QueryKey => ['securities', investmentId];

/** Each of these reads is audited (SEC-11.1): within a minute a tab switch reads the cache. */
const AUDITED = { retry: false, staleTime: 60_000 } as const;

/** What the position holds, class by class: today, or on the day given. */
export function classesQuery(investmentId: string, asOf?: string) {
  const on = asOf === undefined ? '' : `?asOf=${encodeURIComponent(asOf)}`;
  return queryOptions({
    ...AUDITED,
    queryKey: [...keyOf(investmentId), 'classes', asOf],
    queryFn: () => api(`${pathOf(investmentId)}/securities${on}`, positionSecurities),
  });
}

/** Every version of the terms of a class and of its rights. */
export function classHistoryQuery(investmentId: string, classId: string) {
  return queryOptions({
    ...AUDITED,
    queryKey: [...keyOf(investmentId), 'class', classId],
    queryFn: () =>
      api(`/api/v1/security-classes/${encodeURIComponent(classId)}`, securityClassRead),
  });
}

/** What a reader asks of a sale; what is left out is the API's to start from. */
export interface SaleAsked {
  /** The day of the sale, to which dividends and interest run. */
  asOf?: string | undefined;
  /** The equity value of the company, in dollars. */
  value?: string | undefined;
  /** Leaves out the rights that change who is paid what. */
  withoutRights?: boolean | undefined;
}

/** The company's classes in a sale. The parameters go in a fixed order: one address for one question. */
export function saleQuery(investmentId: string, { asOf, value, withoutRights }: SaleAsked) {
  const params = new URLSearchParams();
  if (asOf !== undefined) params.set('asOf', asOf);
  if (value !== undefined) params.set('value', value);
  if (withoutRights === true) params.set('withoutRights', 'true');
  const asked = params.size === 0 ? '' : `?${params.toString()}`;
  return queryOptions({
    ...AUDITED,
    queryKey: [...keyOf(investmentId), 'sale', asked],
    queryFn: () => api(`${pathOf(investmentId)}/capital-structure${asked}`, capitalStructure),
  });
}

/** Says, in the name of who is signed in, whether the classes they see are all the company has. */
export function useSayAllClasses(
  investmentId: string,
): UseMutationResult<CompanyClasses, Error, ClassListBody> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: ClassListBody) =>
      post(`${pathOf(investmentId)}/securities/class-list`, companyClasses, body),
    // Refused as well: the classes on record are then others than the ones on the page.
    onSettled: () => invalidate(queryClient, [keyOf(investmentId), ['audit']]),
  });
}
