import type {
  CompanyDeal,
  CompanyDetail,
  CompanyFund,
  CompanyPosition,
  CompanyQuarter,
  CompanyRow,
  WatchlistItem,
} from '@pb/contracts';
import { labelOf } from '../../lib/format.js';
import { positionColumns, positionLines } from '../../lib/position-file.js';
import type { PositionLine } from '../../lib/position-file.js';
import type { FileColumn } from '../../lib/table-file.js';
import { flagWords, heldBy, openPartWords } from './companies.js';

/* The list of companies and the tables of one as files (decision 0041, D27 and D31). */

const inWords = (code: string | null): string | null => (code === null ? null : labelOf(code));

export const COMPANIES: readonly FileColumn<CompanyRow>[] = [
  ['Company', 'text', (c) => c.name],
  ['Sector', 'text', (c) => inWords(c.sector)],
  ['Region', 'text', (c) => inWords(c.geography)],
  [
    'Held by',
    'text',
    (c) => {
      const { main, sub } = heldBy(c);
      return sub === undefined ? main : `${main}; ${sub}`;
    },
  ],
  ['Value', 'money', (c) => c.direct.value],
  ['Share of NAV', 'percent', (c) => c.direct.share],
  ['Remaining cost', 'money', (c) => c.direct.cost],
  ['Through funds, estimated', 'money', (c) => c.through.value],
  ['Revenue', 'money', (c) => c.figures?.revenueLtm],
  ['Revenue YoY', 'percent', (c) => c.figures?.revenueYoy],
  ['EBITDA', 'money', (c) => c.figures?.ebitdaLtm],
  ['EBITDA YoY', 'percent', (c) => c.figures?.ebitdaYoy],
  ['Net debt / EBITDA', 'multiple', (c) => c.figures?.netDebtToEbitda],
  ['Quarter', 'day', (c) => c.figures?.periodEnd],
  [
    'Flags',
    'text',
    (c) =>
      flagWords(c)
        .map(({ words }) => words)
        .join('; '),
  ],
];

/** A position with what is still at cost in it, which its other tables do not show. */
type HeldLine = PositionLine & { cost: string | null };
const AS_ELSEWHERE = positionColumns(['Vehicle']);
export const OUR_POSITIONS: readonly FileColumn<HeldLine>[] = [
  ...AS_ELSEWHERE.slice(0, -1),
  ['Remaining cost', 'money', (line) => line.cost],
  ...AS_ELSEWHERE.slice(-1),
];
/** Each position of ours and, under more than one, what they come to. */
export const ourPositions = ({ positions, metrics, direct }: CompanyDetail): HeldLine[] => [
  ...positions.flatMap((p) => positionLines([p]).map((line) => ({ ...line, cost: p.cost }))),
  ...(positions.length === 1
    ? []
    : positionLines([], metrics).map((total) => ({ ...total, cost: direct.cost }))),
];

/** A position as the watchlist has it. */
export const asFlagged = ({ id, ...position }: CompanyPosition): WatchlistItem => ({
  ...position,
  investmentId: id,
});

export const HOLDING_FUNDS: readonly FileColumn<CompanyFund>[] = [
  ['Fund', 'text', (f) => f.name],
  ['Sponsor', 'text', (f) => f.sponsor.name],
  ['As of', 'day', (f) => f.asOf],
  ['Currency', 'text', (f) => f.currency],
  ["Fund's cost", 'money', (f) => f.cost],
  ["Fund's value", 'money', (f) => f.value],
  ["Fund's ownership", 'percent', (f) => f.ownership],
  ['Our share of the fund', 'percent', (f) => f.ours.share],
  ['Our part', 'money', (f) => openPartWords(f) ?? f.ours.value],
];

export const DEALS: readonly FileColumn<CompanyDeal>[] = [
  ['Deal', 'text', (d) => d.name],
  ['Stage', 'text', (d) => d.stage],
  ['Received', 'day', (d) => d.receivedDate],
];

export const QUARTERS: readonly FileColumn<CompanyQuarter>[] = [
  ['Quarter', 'day', (q) => q.periodEnd],
  ['Revenue', 'money', (q) => q.revenueLtm],
  ['Revenue YoY', 'percent', (q) => q.revenueYoy],
  ['EBITDA', 'money', (q) => q.ebitdaLtm],
  ['EBITDA YoY', 'percent', (q) => q.ebitdaYoy],
  ['EBITDA margin', 'percent', (q) => q.ebitdaMargin],
  ['Enterprise value', 'money', (q) => q.ev],
  ['EV / EBITDA', 'multiple', (q) => q.evToEbitda],
  ['Net debt', 'money', (q) => q.netDebt],
  ['Net debt / EBITDA', 'multiple', (q) => q.netDebtToEbitda],
  ['Given for', 'text', (q) => q.investment.investmentNumber],
];
