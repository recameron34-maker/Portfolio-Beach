import type { PacingView } from '@pb/contracts';

const year = (
  y: number,
  committed: string,
  planned: string | null,
  shareOfPlan: string | null,
  reason: PacingView['vehicles'][number]['years'][number]['reason'],
  ahead = false,
): PacingView['vehicles'][number]['years'][number] => ({
  year: y,
  committed,
  planned,
  // A plan year ahead is answered with no comparison (decision 0033, item 27).
  difference: planned === null || ahead ? null : String(Number(committed) - Number(planned)),
  shareOfPlan,
  reason,
  ahead,
});

/**
 * A pacing view with every state the page draws: a year over, under and on its plan, a year with
 * no plan, a year planned at zero, a plan year ahead, a vehicle with no plan at all, and shares
 * above, below, within and without a range. Synthetic figures, shaped as the API answers them.
 */
export function pacingFixture(overrides: Partial<PacingView> = {}): PacingView {
  return {
    asOf: '2025-06-30',
    vehicles: [
      {
        vehicleId: '0e000000-0000-4000-8000-000000000005',
        vehicleName: 'Beach Primary Program',
        currency: 'USD',
        hasPlan: true,
        planOnRecord: false,
        commitments: 11,
        years: [
          year(2014, '34000000', null, null, 'no_plan'),
          year(2015, '56000000', '50000000', '1.12', null),
          year(2016, '31000000', '40000000', '0.775', null),
          year(2018, '100000000', '100000000', '1', null),
          year(2020, '0', '0', null, 'zero_plan'),
          year(2026, '0', '50000000', null, 'plan_year_ahead', true),
        ],
        total: {
          committed: '187000000',
          planned: '190000000',
          difference: '-3000000',
          shareOfPlan: '0.9842105263',
          reason: null,
          plannedYears: 4,
        },
        committedAllYears: '221000000',
        apart: { noVintage: { count: 1, amount: '5000000' }, otherCurrency: { count: 2 } },
      },
      {
        vehicleId: '0e000000-0000-4000-8000-000000000007',
        vehicleName: 'Client Gamma Separate Account',
        currency: 'USD',
        hasPlan: false,
        planOnRecord: false,
        commitments: 2,
        years: [
          year(2018, '14000000', null, null, 'no_plan'),
          year(2022, '14000000', null, null, 'no_plan'),
        ],
        total: {
          committed: null,
          planned: null,
          difference: null,
          shareOfPlan: null,
          reason: 'no_plan',
          plannedYears: 0,
        },
        committedAllYears: '28000000',
        apart: { noVintage: { count: 0, amount: '0' }, otherCurrency: { count: 0 } },
      },
    ],
    exposure: {
      base: 'held_nav',
      heldNav: '416994954.65',
      activePositions: 15,
      withoutValue: 0,
      dimensions: [
        {
          dimension: 'sector',
          outOfRange: 2,
          unplaced: null,
          lines: [
            {
              key: 'sector.energy_transition',
              label: 'Energy transition',
              amount: '125141028.86',
              share: '0.3001020215',
              low: null,
              high: '0.25',
              status: 'above',
              reason: null,
            },
            {
              key: 'sector.financials',
              label: 'Financial services',
              amount: '86207311.45',
              share: '0.2067346631',
              low: null,
              high: '0.25',
              status: 'within',
              reason: null,
            },
            {
              key: 'sector.industrials',
              label: 'Industrials',
              amount: '27074556',
              share: '0.0649277784',
              low: null,
              high: null,
              status: null,
              reason: 'no_range',
            },
            {
              key: 'sector.software',
              label: 'Software',
              amount: '23913964.72',
              share: '0.0573483311',
              low: '0.1',
              high: '0.3',
              status: 'below',
              reason: null,
            },
          ],
        },
        {
          dimension: 'geography',
          outOfRange: 0,
          unplaced: null,
          lines: [
            {
              key: 'geography.north_america',
              label: 'North America',
              amount: '284549610.12',
              share: '0.682381422',
              low: '0.5',
              high: '0.7',
              status: 'within',
              reason: null,
            },
            {
              key: 'geography.other',
              label: 'Other',
              amount: '0',
              share: '0',
              low: null,
              high: '0.1',
              status: 'within',
              reason: null,
            },
          ],
        },
      ],
    },
    calcVersion: '0.1.0',
    ...overrides,
  };
}
