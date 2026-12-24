import { Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { Principal } from '@pb/adapters';
import { CALC_VERSION, decimalStringOf, returnInShort, traceOf } from '@pb/calc';
import type { Decimal, PositionOnDate, PositionTrace, Traced, TracePart } from '@pb/calc';
import type {
  FigureTrace,
  FigureTraceQuery,
  PooledMetrics,
  TraceLine,
  TracedFigure,
  TracedPosition,
} from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { compareDecimalDesc } from '../common/order.js';
import { ProblemError } from '../common/problem.js';
import { DbService } from '../db/db.service.js';
import type { AuditWriter } from '../db/db.service.js';
import {
  figuresInput,
  loadInvestmentsWithFigures,
  loadInvestmentsWithMetrics,
} from '../portfolio/loaders.js';
import type {
  InvestmentFigures,
  LoadedPosition,
  RecordedFlow,
  RecordedValuation,
} from '../portfolio/loaders.js';
import { onDate, pooledPositionMetrics, str, typedFlows } from '../portfolio/metrics.js';
import type { StatementRow } from '../portfolio/statements.js';
import { lineageOf } from './lineage.js';
import type { Lineage } from './lineage.js';

export type FigureAsked = Omit<FigureTraceQuery, 'asOf'> & { asOf: string };
type Position = LoadedPosition<InvestmentFigures>;
type Sum = 'invested' | 'distributions' | 'nav';

/** What each multiple is made of, in the order it is worked out. */
const MADE_OF: Readonly<Partial<Record<TracedFigure, readonly Sum[]>>> = {
  grossMoic: ['distributions', 'nav', 'invested'],
  tvpi: ['distributions', 'nav', 'invested'],
  dpi: ['distributions', 'invested'],
  rvpi: ['nav', 'invested'],
};
const isSum = (figure: TracedFigure): figure is Sum =>
  figure === 'invested' || figure === 'distributions' || figure === 'nav';

/**
 * Where a figure comes from (decision 0041, D28). The positions are loaded and their figures
 * worked out by what the pages themselves use (portfolio/), and the lines are read off that: of a
 * pool what each position adds, of a position its payments, stated totals and Locked value
 * (@pb/calc, traceOf). So a list adds up to its figure, and row-level security decides what is in
 * both: what a person may not see is in no line and in no count.
 */
@Injectable()
export class FiguresService {
  constructor(private readonly db: DbService) {}

  trace(principal: Principal, requestId: string, asked: FigureAsked): Promise<FigureTrace> {
    return this.db.run(principal, requestId, (tx, audit) =>
      asked.of === 'position' ? ofPosition(tx, audit, asked) : ofPool(tx, audit, asked),
    );
  }
}

/** The id of the record a trace is of; the contract asks for one with everything but the portfolio. */
function idOf({ id }: FigureAsked): string {
  if (id === undefined) throw new Error('a figure was asked for of no record');
  return id;
}

/** What is the same in every answer. */
const answer = (
  { asOf, figure }: FigureAsked,
  metrics: PooledMetrics,
  rest: Pick<FigureTrace, 'of' | 'lines'> & { withNothing?: number },
): FigureTrace => ({
  asOf,
  figure,
  value: metrics[figure],
  withNothing: 0,
  ...rest,
  calcVersion: CALC_VERSION,
});

/** The sums behind a multiple, each a figure to follow in its turn. */
const sumsOf = (sums: readonly Sum[], metrics: PooledMetrics): TraceLine[] =>
  sums.map((figure) => ({ kind: 'figure', figure, amount: metrics[figure] }));

/* ---- One position ---- */

async function ofPosition(tx: Tx, audit: AuditWriter, asked: FigureAsked): Promise<FigureTrace> {
  const { asOf, figure } = asked;
  const [position] = await loadInvestmentsWithMetrics(
    tx,
    asOf,
    eq(schema.investment.id, idOf(asked)),
  );
  if (position === undefined) throw new ProblemError(404, 'not-found', 'Investment not found');
  await audit({
    action: 'investment.read',
    entity: 'core.investment',
    entityId: position.row.id,
    details: { figure },
  });
  const metrics = pooledPositionMetrics([figuresInput(position)], asOf);
  const sums = MADE_OF[figure];
  return answer(asked, metrics, {
    of: { kind: 'position', position: position.summary },
    lines:
      sums === undefined ? await recordLines(tx, position, figure, asOf) : sumsOf(sums, metrics),
  });
}

type Flow = ReturnType<typeof typedFlows>[number] & Pick<RecordedFlow, 'id' | 'flowType'>;
type Part = TracePart<Flow, RecordedValuation, StatementRow>;

/** The payments, the stated totals and the value a figure of a position is made of, by day. */
async function recordLines(
  tx: Tx,
  { row, flows, statements, valuations }: LoadedPosition,
  figure: TracedFigure,
  asOf: string,
): Promise<TraceLine[]> {
  const traced: PositionTrace<Flow, RecordedValuation, StatementRow> = traceOf({
    flows: flows.flatMap((flow) =>
      typedFlows([flow]).map((typed) => ({ ...typed, id: flow.id, flowType: flow.flowType })),
    ),
    statements,
    marks: valuations,
    asOf,
    exitDate: row.exitDate,
  });
  const { parts }: Traced<Flow, RecordedValuation, StatementRow> =
    traced[isSum(figure) ? figure : 'grossIrr'];
  const idsOf = (...kinds: Part['kind'][]): string[] => [
    ...new Set(
      parts.flatMap((part) =>
        part.kind !== 'floor' && kinds.includes(part.kind) ? [part.record.id] : [],
      ),
    ),
  ];
  const lineage = await lineageOf(tx, {
    payments: idsOf('payment'),
    statements: idsOf('stated', 'moved'),
    marks: idsOf('mark'),
    givenWith: row.commitmentId === null ? [row.id] : [row.id, row.commitmentId],
  });
  return parts.map((part) => lineOf(part, lineage));
}

function lineOf(part: Part, { originOf, noticeOf }: Lineage): TraceLine {
  const counted = { amount: decimalStringOf(part.amount), on: part.on };
  if (part.kind === 'floor') return { kind: 'floor', ...counted };
  const { id } = part.record;
  const from = { ...counted, id, ...originOf(id) };
  switch (part.kind) {
    case 'payment':
      return { kind: 'payment', ...from, flowType: part.record.flowType, notice: noticeOf(id) };
    case 'stated': {
      const { source: by, paidIn } = part.record;
      return { kind: 'stated', ...from, by, atCost: part.side === 'paidIn' && paidIn === null };
    }
    case 'mark': {
      const { periodEnd, version, method } = part.record;
      return { kind: 'mark', ...from, periodEnd, version, method };
    }
    case 'moved': {
      const side = part.side === 'paidIn' ? 'paid_in' : 'received';
      return { kind: 'moved', ...from, side, by: part.record.source };
    }
  }
}

/* ---- A vehicle, or the whole ---- */

async function ofPool(tx: Tx, audit: AuditWriter, asked: FigureAsked): Promise<FigureTrace> {
  const { asOf, figure, positions: which } = asked;
  const vehicle = asked.of === 'vehicle' ? await vehicleOf(tx, idOf(asked)) : null;
  const loaded = await loadInvestmentsWithFigures(
    tx,
    asOf,
    vehicle === null ? undefined : eq(schema.investment.vehicleId, vehicle.id),
  );
  const positions = loaded.filter(
    ({ row }) => which === 'all' || row.isActive === (which === 'active'),
  );
  await audit({ action: 'analytics.read', entity: 'core.investment', details: { figure } });
  const metrics = pooledPositionMetrics(positions.map(figuresInput), asOf);
  const pool = { positions: which, metrics };
  const sums = MADE_OF[figure];
  const lines =
    sums !== undefined
      ? sumsOf(sums, metrics)
      : isSum(figure)
        ? sumLines(positions, figure, asOf)
        : returnLines(positions, asOf);
  return answer(asked, metrics, {
    of:
      vehicle === null ? { kind: 'portfolio', ...pool } : { kind: 'vehicle', ...vehicle, ...pool },
    lines,
    withNothing: sums === undefined ? positions.length - lines.length : 0,
  });
}

async function vehicleOf(tx: Tx, id: string): Promise<{ id: string; name: string }> {
  const v = schema.vehicle;
  const [vehicle] = await tx.select({ id: v.id, name: v.name }).from(v).where(eq(v.id, id));
  if (vehicle === undefined) throw new ProblemError(404, 'not-found', 'Vehicle not found');
  return vehicle;
}

const inShort = ({ summary }: Position): TracedPosition => ({
  id: summary.id,
  investmentNumber: summary.investmentNumber,
  companyName: summary.companyName,
  sponsorFundName: summary.sponsorFundName,
  vehicleId: summary.vehicleId,
  vehicleName: summary.vehicleName,
  dealType: summary.dealType,
  isActive: summary.isActive,
  exitDate: summary.exitDate,
  payments: summary.payments,
  invested: summary.invested,
  distributions: summary.distributions,
  nav: summary.nav,
  grossMoic: summary.grossMoic,
});

const amountOf = ({ totals, nav }: PositionOnDate, figure: Sum): Decimal | null =>
  figure === 'nav' ? nav : figure === 'invested' ? totals.contributions : totals.distributions;

/** Those that leave the pool open first, then the largest; of the same amount in the order they are loaded. */
const openFirst = (a: string | null, b: string | null): number =>
  a === null || b === null ? Number(b === null) - Number(a === null) : compareDecimalDesc(a, b);

/** What each position has in a sum: one with nothing in it is left out. */
const sumLines = (positions: readonly Position[], figure: Sum, asOf: string): TraceLine[] =>
  positions
    .flatMap((position) => {
      const amount = amountOf(onDate(figuresInput(position), asOf), figure);
      return amount?.isZero() === true
        ? []
        : [{ kind: 'position' as const, amount: str(amount), position: inShort(position) }];
    })
    .sort((a, b) => openFirst(a.amount, b.amount));

/** What each position puts into the return: the payments it runs over and the value they end in. */
const returnLines = (positions: readonly Position[], asOf: string): TraceLine[] =>
  positions
    .flatMap((position) => {
      const input = figuresInput(position);
      const { payments, paid, received, end } = returnInShort(onDate(input, asOf));
      if (payments === 0 && end === null) return [];
      const { grossIrr, irrFlag } = pooledPositionMetrics([input], asOf);
      return [
        {
          kind: 'return' as const,
          position: inShort(position),
          payments,
          paid: decimalStringOf(paid),
          received: decimalStringOf(received),
          end: end === null ? null : { amount: decimalStringOf(end.amount), on: end.on },
          grossIrr,
          irrFlag,
        },
      ];
    })
    .sort((a, b) => compareDecimalDesc(a.paid, b.paid));
