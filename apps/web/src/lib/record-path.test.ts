import { describe, expect, it } from 'vitest';
import { recordKind } from '@pb/contracts';
import type { RecordKind } from '@pb/contracts';
import { recordPath } from './record-path.js';

const under = (entity: RecordKind) => ({ entity, id: 'above' });
const path = (entity: RecordKind, above: RecordKind | null = null) =>
  recordPath({ entity, id: 'one', under: above === null ? null : under(above) });

describe('where a record is opened', () => {
  it('is its own page, the list it is worked in, or the page of what it stands under', () => {
    expect(path('core.vehicle')).toBe('/portfolio/vehicles/one');
    expect(path('core.investment')).toBe('/portfolio/one');
    expect(path('core.client')).toBe('/reporting/clients/one');
    expect(path('mon.capital_notice', 'core.investment')).toBe('/capital-activity/one');
    expect(path('core.commitment', 'core.sponsor')).toBe('/capital-activity/commitments');
    expect(path('mon.deal_change_request', 'core.investment')).toBe('/valuations/changes');
    expect(path('core.sponsor_fund', 'core.sponsor')).toBe('/sponsors/above');
    expect(path('rel.interaction', 'core.sponsor')).toBe('/sponsors/above');
    expect(path('core.portfolio_company', 'core.investment')).toBe('/portfolio/companies/one');
    expect(path('deal.diligence_task', 'deal.opportunity')).toBe('/pipeline/above');
    expect(path('deal.closing', 'deal.opportunity')).toBe('/pipeline/above/closing');
    expect(path('deal.closing', 'core.investment')).toBe('/portfolio/above/closing');
    expect(path('mon.underwriting_case', 'core.investment')).toBe('/portfolio/above/performance');
  });

  it('is nowhere for one with no page of its own and nothing above it, and is known for every kind', () => {
    expect(path('core.portfolio_company')).toBe('/portfolio/companies/one');
    expect(path('mon.underwriting_case')).toBeNull();
    for (const kind of recordKind.options)
      expect(path(kind, 'core.investment'), kind).not.toBeNull();
  });
});
