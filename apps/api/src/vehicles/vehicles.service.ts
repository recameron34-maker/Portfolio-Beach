import { Inject, Injectable } from '@nestjs/common';
import { eq, inArray } from 'drizzle-orm';
import type { Principal } from '@pb/adapters';
import { CALC_VERSION, D, moic, openIn } from '@pb/calc';
import type { Decimal, OpenExchange } from '@pb/calc';
import { clientReportsOffRecord, seesAllClients } from '@pb/contracts';
import type {
  ClientList,
  ClientReports,
  ClientSummary,
  CommitmentList,
  PooledMetrics,
  VehicleDetail,
} from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { configInteger } from '../common/definitions.js';
import type { Logger } from '../common/logging.js';
import { found } from '../common/names.js';
import { CLIENT_REPORTS, DEFINITIONS, LOGGER } from '../common/tokens.js';
import { ProblemError } from '../common/problem.js';
import { DbService } from '../db/db.service.js';
import { commitmentTotals, loadCommitmentRows, loadCommitments } from '../portfolio/commitments.js';
import {
  figuresInput,
  loadInvestmentsOnRecord,
  loadInvestmentsWithMetrics,
} from '../portfolio/loaders.js';
import type { PositionOnRecord } from '../portfolio/loaders.js';
import {
  convertedFacts,
  lockedNavSeries,
  pooledPositionMetrics,
  str,
} from '../portfolio/metrics.js';
import { askedIn, inBookCurrency, loadExchange, ratesSaid } from '../portfolio/money.js';
import type { CurrencyDefinitions } from '../portfolio/money.js';
import { compareText, sumCalculable } from '../common/order.js';
import { vehicleClosingCount, vehicleLpCommitmentTotal } from '../common/subqueries.js';

/** Calculation settings from config/definitions.json (docs/03 section 4); only the keys this service reads. */
interface Definitions extends CurrencyDefinitions {
  priorYearPeriodEndToleranceDays?: number;
  analytics?: { navSeriesQuarters?: number };
  [key: string]: unknown;
}

type Position = PositionOnRecord;
type LpCommitmentRow = NonNullable<VehicleDetail['lpCommitments']>[number];
type ClientVehicleShare = ClientSummary['vehicles'][number];

/**
 * Whether the caller reads any client data: a role that reads every client (ALL_CLIENT_ROLES in
 * @pb/contracts, the one statement of pb.sees_all_clients() in the database: operations, the
 * investment team and the auditor, SEC-5.2; platform_admin is deliberately not one of them,
 * SEC-5.4), or an explicit entitlement to a client.
 */
const seesClientData = (principal: Principal): boolean =>
  principal.clientIds.length > 0 || seesAllClients(principal.roles);

/** Strings from a jsonb list column; anything else in it is not a reporting basis. */
const stringList = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string') : [];

/**
 * Pooled gross metrics over a vehicle's visible positions (docs/08 sections 2 and 3). The primary
 * program holds commitments rather than investments, so it pools no position and every figure is
 * not calculable (pooledPositionMetrics decides that for every view).
 */
const pooled = (positions: readonly Position[], asOf: string): PooledMetrics =>
  pooledPositionMetrics(positions.map(figuresInput), asOf);

/**
 * A client's share of a vehicle's pooled figures: position times lp_commitment.ownership_pct,
 * computed at read time and never stored (docs/03 section 4, decision 0004). Null when the
 * percentage is not set yet or the pooled figure is not calculable; `coverage` then says which
 * positions leave it open and what the client's share of the others comes to (docs/08 section 18).
 */
export function shareOf(
  metrics: PooledMetrics,
  ownershipPct: string | null,
): Pick<
  ClientVehicleShare,
  'invested' | 'distributions' | 'nav' | 'grossMoic' | 'positions' | 'coverage'
> {
  const positions = metrics.count;
  if (ownershipPct === null) {
    return {
      invested: null,
      distributions: null,
      nav: null,
      grossMoic: null,
      positions,
      coverage: null,
    };
  }
  const pct = D(ownershipPct);
  const times = (value: string | null): Decimal | null =>
    value === null ? null : D(value).times(pct);
  const over = metrics.coverage?.multiplesOver ?? null;
  const invested = times(metrics.invested);
  const distributions = times(metrics.distributions);
  const nav = times(metrics.nav);
  const grossMoic =
    invested === null || distributions === null || nav === null
      ? null
      : moic(distributions, nav, invested);
  return {
    invested: str(invested),
    distributions: str(distributions),
    nav: str(nav),
    grossMoic: str(grossMoic),
    positions,
    coverage:
      metrics.coverage === null || over === null
        ? metrics.coverage
        : {
            ...metrics.coverage,
            // A share of each sum; the multiples of the vehicle are the client's too.
            multiplesOver: {
              ...over,
              invested: str(times(over.invested)),
              distributions: str(times(over.distributions)),
              nav: str(times(over.nav)),
            },
          },
  };
}

/**
 * What a client committed to a vehicle, in the currency its share is shown in: that has no day of
 * its own, so it counts at the last exchange rate by the date (docs/08 rule 19.4).
 */
export function committedAsAsked(
  amount: string,
  asOf: string,
  exchange: OpenExchange,
): Pick<ClientVehicleShare, 'commitment' | 'converted'> {
  const { from, to } = exchange;
  if (from === to) return { commitment: amount };
  const { amount: there, used, needed } = openIn(amount, asOf, exchange);
  return {
    commitment: str(there),
    converted: {
      ...convertedFacts({ from, needed, undated: false }, there === null ? ['committed'] : []),
      ...(used.length === 0 ? {} : { openAt: ratesSaid(used) }),
    },
  };
}

/**
 * Sums of a client's vehicle shares. A share that is not calculable (no ownership percentage yet,
 * a vehicle with no pooled figures, such as the primary program, or an exchange rate that is
 * missing) makes the total not calculable: a sum over the other vehicles would understate the
 * client's position (CLAUDE.md rule 10).
 */
function clientTotals(vehicles: readonly ClientVehicleShare[]): ClientSummary['totals'] {
  const whole = (pick: (v: ClientVehicleShare) => string | null): Decimal | null =>
    vehicles.some((v) => pick(v) === null) ? null : sumCalculable(vehicles, pick);
  const invested = whole((v) => v.invested);
  const distributions = whole((v) => v.distributions);
  const nav = whole((v) => v.nav);
  return {
    commitment: str(whole((v) => v.commitment)),
    invested: str(invested),
    distributions: str(distributions),
    nav: str(nav),
    grossMoic:
      invested === null || distributions === null || nav === null
        ? null
        : str(moic(distributions, nav, invested)),
  };
}

/** LP commitments to a vehicle with the client's name; RLS leaves only entitled clients' rows. */
async function loadLpCommitments(tx: Tx, vehicleId: string): Promise<LpCommitmentRow[]> {
  const l = schema.lpCommitment;
  const rows = await tx
    .select({
      clientId: l.clientId,
      clientName: schema.client.name,
      amount: l.amount,
      closingNumber: l.closingNumber,
      ownershipPct: l.ownershipPct,
      commitmentDate: l.commitmentDate,
    })
    .from(l)
    .innerJoin(schema.client, eq(schema.client.id, l.clientId))
    .where(eq(l.vehicleId, vehicleId));
  return rows.sort(
    (a, b) => a.closingNumber - b.closingNumber || compareText(a.clientName, b.clientName),
  );
}

@Injectable()
export class VehiclesService {
  /** The places of config/client_reports.json already reported as naming no client on record. */
  private readonly reported = new Set<string>();

  constructor(
    private readonly db: DbService,
    @Inject(DEFINITIONS) private readonly definitions: Definitions,
    @Inject(CLIENT_REPORTS) private readonly clientReports: ClientReports,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  /**
   * One vehicle with its visible positions, pooled metrics, fund commitments and, for callers
   * entitled to client data, its LP commitments. 404 for anything the caller cannot see
   * (docs/17 section 3). Opening client data is an audited sensitive read (SEC-11.1). Every
   * figure, and every row that adds up to one, is in the vehicle's currency (docs/08 rule 19.2).
   */
  async detail(
    principal: Principal,
    requestId: string,
    id: string,
    asOf: string,
  ): Promise<VehicleDetail> {
    const quarters = configInteger(
      this.definitions.analytics?.navSeriesQuarters,
      'analytics.navSeriesQuarters',
    );
    const toleranceDays = configInteger(
      this.definitions.priorYearPeriodEndToleranceDays,
      'priorYearPeriodEndToleranceDays',
    );
    const entitled = seesClientData(principal);
    const inBook = inBookCurrency(this.definitions);
    return this.db.run(principal, requestId, async (tx, audit) => {
      const vehicle = (
        await tx
          .select({
            id: schema.vehicle.id,
            name: schema.vehicle.name,
            vehicleType: schema.vehicle.vehicleType,
            vintage: schema.vehicle.vintage,
            currency: schema.vehicle.currency,
            closingCount: vehicleClosingCount,
            finalCloseDate: schema.vehicle.finalCloseDate,
            investmentPeriodEnd: schema.vehicle.investmentPeriodEnd,
            termEnd: schema.vehicle.termEnd,
            lpCommitmentsTotal: vehicleLpCommitmentTotal,
          })
          .from(schema.vehicle)
          .where(eq(schema.vehicle.id, id))
          .limit(1)
      )[0];
      if (vehicle === undefined) throw new ProblemError(404, 'not-found', 'Vehicle not found');
      const asked = askedIn(inBook, vehicle.currency);
      const positions = await loadInvestmentsWithMetrics(
        tx,
        asOf,
        asked,
        eq(schema.investment.vehicleId, id),
      );
      const fundCommitments = await loadCommitmentRows(
        tx,
        asOf,
        asked,
        eq(schema.commitment.vehicleId, id),
      );
      // Null, never an empty list, for a caller without client data (contract note on vehicleDetail).
      const lpCommitments = entitled ? await loadLpCommitments(tx, id) : null;
      if (lpCommitments !== null) {
        await audit({ action: 'vehicle.read', entity: 'core.vehicle', entityId: id });
      }
      return {
        ...vehicle,
        // Held on the as-of date, like every figure below (the vehicle list counts today).
        activeInvestments: positions.filter((p) => p.row.isActive).length,
        asOf,
        metrics: pooled(positions, asOf),
        positions: positions.map((p) => p.summary),
        fundCommitments,
        lpCommitments,
        navSeries: lockedNavSeries(positions.map(figuresInput), asOf, {
          quarters,
          toleranceDays,
        }),
        calcVersion: CALC_VERSION,
      };
    });
  }

  /**
   * Every fund commitment the caller can see (M17): the primary program's pooled commitments for
   * everyone, a separate account's for callers entitled to that client (SEC-5.2). Totals sum the
   * calculable rows, in the book's currency as every row is; disclosing a client-directed row is an
   * audited sensitive read (SEC-11.1).
   */
  async commitments(
    principal: Principal,
    requestId: string,
    asOf: string,
  ): Promise<CommitmentList> {
    const asked = inBookCurrency(this.definitions);
    return this.db.run(principal, requestId, async (tx, audit) => {
      const items = await loadCommitmentRows(tx, asOf, asked);
      if (items.some((r) => r.clientName !== null)) {
        await audit({ action: 'commitment.read', entity: 'core.commitment' });
      }
      return {
        asOf,
        items,
        totals: commitmentTotals(items),
        calcVersion: CALC_VERSION,
      };
    });
  }

  /**
   * Client look-through (docs/03 section 4): for every client the caller is entitled to (RLS on
   * core.client and core.lp_commitment, SEC-5.2), each LP commitment with the client's share of
   * the vehicle's pooled figures, and the commitments of the client's own accounts, which count in
   * no total (docs/08 rule 18.9). A caller without entitlements gets an empty list, not 403.
   * Each vehicle is pooled once per request, in the book's currency: a client's vehicles are
   * added up (docs/08 rule 19.2). The read is audited without values (SEC-11.1).
   */
  async clients(
    principal: Principal,
    requestId: string,
    asOf: string,
    q?: string,
  ): Promise<ClientList> {
    const asked = inBookCurrency(this.definitions);
    return this.db.run(principal, requestId, async (tx, audit) => {
      await audit({ action: 'client.read', entity: 'core.client' });
      const clients = (
        await tx
          .select({
            id: schema.client.id,
            name: schema.client.name,
            status: schema.client.statusCode,
            reportingBases: schema.client.reportingBases,
            reportingCadence: schema.client.reportingCadence,
          })
          .from(schema.client)
          .where(q === undefined ? undefined : found('client', q))
      ).sort((a, b) => compareText(a.name, b.name) || compareText(a.id, b.id));
      if (clients.length === 0) return { asOf, items: [], calcVersion: CALC_VERSION };
      // A reader entitled to every client reads them all, so the clients the report specs name
      // are checked here: the system actor that starts the API reads no client (SEC-5.2).
      if (q === undefined && seesAllClients(principal.roles))
        this.reportSpecsOffRecord(clients.map((c) => c.name));

      const l = schema.lpCommitment;
      const lpRows = await tx
        .select({
          clientId: l.clientId,
          vehicleId: l.vehicleId,
          vehicleName: schema.vehicle.name,
          vehicleType: schema.vehicle.vehicleType,
          commitment: l.amount,
          closingNumber: l.closingNumber,
          ownershipPct: l.ownershipPct,
          commitmentDate: l.commitmentDate,
          currency: l.currency,
        })
        .from(l)
        .innerJoin(schema.vehicle, eq(schema.vehicle.id, l.vehicleId))
        .where(
          inArray(
            l.clientId,
            clients.map((c) => c.id),
          ),
        );

      const exchangeFrom = await loadExchange(
        tx,
        asked,
        lpRows.map((r) => r.currency),
      );

      const own = await loadCommitments(
        tx,
        asOf,
        asked,
        inArray(
          schema.commitment.clientId,
          clients.map((c) => c.id),
        ),
      );
      if (own.length > 0) await audit({ action: 'commitment.read', entity: 'core.commitment' });

      const vehicleIds = [...new Set(lpRows.map((r) => r.vehicleId))];
      const positions =
        vehicleIds.length === 0
          ? []
          : await loadInvestmentsOnRecord(
              tx,
              asOf,
              asked,
              inArray(schema.investment.vehicleId, vehicleIds),
            );
      const byVehicle = new Map<string, Position[]>();
      for (const p of positions) {
        const set = byVehicle.get(p.row.vehicleId);
        if (set === undefined) byVehicle.set(p.row.vehicleId, [p]);
        else set.push(p);
      }
      const metricsByVehicle = new Map<string, PooledMetrics>(
        vehicleIds.map((v) => [v, pooled(byVehicle.get(v) ?? [], asOf)]),
      );

      const items: ClientSummary[] = clients.map((c) => {
        const vehicles: ClientVehicleShare[] = lpRows
          .filter((r) => r.clientId === c.id)
          .sort((a, b) => compareText(a.vehicleName, b.vehicleName))
          .map(({ clientId: _c, currency, ...r }) => ({
            ...r,
            ...shareOf(metricsByVehicle.get(r.vehicleId) ?? pooled([], asOf), r.ownershipPct),
            ...committedAsAsked(r.commitment, asOf, exchangeFrom(currency)),
          }));
        return {
          id: c.id,
          name: c.name,
          status: c.status,
          reportingBases: stringList(c.reportingBases),
          reportingCadence: c.reportingCadence,
          vehicles,
          ownCommitments: own.filter((o) => o.clientId === c.id).map(({ row }) => row),
          totals: clientTotals(vehicles),
        };
      });
      return { asOf, items, calcVersion: CALC_VERSION };
    });
  }

  /**
   * The clients of config/client_reports.json the record does not hold, said once a process at
   * error level by their place and never by the name (clientReportsOffRecord): such a key leaves
   * the client it was meant for on the default files (decision 0031, S25). The API keeps serving.
   * Over a record with no client at all, nothing is read and nothing is said.
   */
  private reportSpecsOffRecord(names: readonly string[]): void {
    for (const problem of clientReportsOffRecord(this.clientReports, new Set(names))) {
      if (this.reported.has(problem.path)) continue;
      this.reported.add(problem.path);
      this.logger.error(
        { file: 'client_reports.json', path: problem.path },
        'a client report spec names a client that is not on record, so the client it was meant for gets the default files',
      );
    }
  }
}
