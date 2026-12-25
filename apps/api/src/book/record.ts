import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { D } from '@pb/calc';
import type { AppRole, BookKind } from '@pb/contracts';
import { asSystemActor, schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { BOOK_KIND_ORDER, BOOK_KIND_SPECS, bookField } from '@pb/validation';
import type { BookLists } from '@pb/validation';
import { loadEnds } from '../deals/ended.js';
import { FUND_STAND_IN_DESCRIPTION } from '../portfolio/commitment-position.js';
import { stageCode, stageNote } from '../pipeline/rows.js';
import { FUND_TERMS, fundTermsOf } from '../portfolio/fund-terms.js';
import { DEAL_COLUMNS, dealFacts } from './deal-columns.js';
import type { NameGuard } from './names.js';
import { CLIENT_COLUMNS, valuesHeld } from './client-columns.js';
import { planKey, positionOf } from './model.js';
import type {
  BaseCase,
  ClientCommitment,
  ClientRecord,
  Commitment,
  Contact,
  Deal,
  Facts,
  FundHolding,
  HeldOnRecord,
  Holder,
  Party,
  PartyKind,
  PlanOnRecord,
  Position,
  RateOnRecord,
  RestrictedName,
  Said,
  Text,
  Walled,
} from './model.js';
import { loadClientRecords } from './records-clients.js';

/*
 * The record as rows are compared with it. It is read whole and as the system actor, because a
 * name that is on record behind a wall must be found and never opened a second time (decision
 * 0009). What a person may see of it is read as that person (whatReaderSees), and nothing past
 * that is ever named to them.
 */

export interface OnRecord {
  lists: BookLists;
  guards: readonly NameGuard[];
  parties: Readonly<Record<PartyKind, readonly Party[]>>;
  /** Every other name of a party. */
  otherNames: readonly { party: Party; name: string }[];
  positions: readonly Position[];
  commitments: readonly Commitment[];
  clientCommitments: readonly ClientCommitment[];
  fundHoldings: readonly FundHolding[];
  /** Every version of a base case, the ones withdrawn or corrected since among them. */
  baseCases: readonly BaseCase[];
  /** The plan in force for each vehicle and year. */
  commitmentPlans: readonly PlanOnRecord[];
  /** The exchange rate in force for each currency and day. */
  exchangeRates: readonly RateOnRecord[];
  contacts: readonly Contact[];
  /** What investor relations keeps of its clients, of the kinds there are rows of. */
  clientRecords: readonly ClientRecord[];
  deals: readonly Deal[];
  restrictedNames: readonly RestrictedName[];
  /** The members of the portal, whom a deal can be led by. Read with the deals alone. */
  people: readonly { id: string; name: string }[];
  /**
   * The latest date others have stated each position at, by the id of its investment or commitment:
   * what a schedule of an earlier date says of the position does not take the place of a later one.
   */
  statedUntil: ReadonlyMap<string, string>;
  /** The investments, sponsors and deals that stand behind any wall. */
  walled: ReadonlySet<string>;
}

/** The walled records a person reads (SEC-5.3), and the clients they are entitled to (SEC-5.2). */
export interface ReaderSees {
  sponsors: ReadonlySet<string>;
  investments: ReadonlySet<string>;
  opportunities: ReadonlySet<string>;
  /** Never named to the reader (companiesPastWalls). */
  hiddenCompanies: ReadonlySet<string>;
  clientIds: readonly string[];
  /** The kinds of record the reader's roles do not read (BookKindSpec.readBy). */
  closedKinds: ReadonlySet<BookKind>;
}

/** Whether a wall stands around a position, or around the sponsor it is held with. */
export function isWalled({ walled }: Pick<OnRecord, 'walled'>, holder: Holder): boolean {
  const position = positionOf(holder);
  const sponsor = holder.kind === 'commitment' ? holder.fund.sponsor : holder.sponsor;
  return [position, sponsor].some((record) => record !== null && walled.has(record.id));
}

/** True when the reader may read every record behind a wall that a row is about. */
const readsAll = (about: ReadonlyMap<string, Walled>, sees: ReaderSees): boolean =>
  [...about].every(([id, entity]) =>
    (entity === 'investment'
      ? sees.investments
      : entity === 'sponsor'
        ? sees.sponsors
        : sees.opportunities
    ).has(id),
  );

/**
 * True when the reader may be shown a row: every record behind a wall it is about, and its kind.
 * What a row of a kind they do not read would do is not said to them either, because that says
 * what is on record.
 */
export const readsRow = (
  { kind, about }: { kind: BookKind; about: ReadonlyMap<string, Walled> },
  sees: ReaderSees,
): boolean => !sees.closedKinds.has(kind) && readsAll(about, sees);

/**
 * The companies the reader may not know are held or looked at: every position in them and every
 * deal for them is past a wall, its own or its sponsor's. A company's own record has no wall, so
 * this is asked of those two, as pb.company_open asks it of one company (migration 0096); what the
 * system reads here only takes names out of an answer.
 */
export async function companiesPastWalls(tx: Tx): Promise<ReadonlySet<string>> {
  const { investment: i, opportunity: o, sponsor: s } = schema;
  const held = { id: i.portfolioCompanyId };
  const lookedAt = { id: o.portfolioCompanyId };
  const shown = [
    ...(await tx.selectDistinct(held).from(i).innerJoin(s, eq(s.id, i.sponsorId))),
    ...(await tx.selectDistinct(lookedAt).from(o).innerJoin(s, eq(s.id, o.sponsorId))),
  ];
  const onRecord = await asSystemActor(tx, async (stx) => [
    ...(await stx.selectDistinct(held).from(i)),
    ...(await stx.selectDistinct(lookedAt).from(o)),
  ]);
  const named = new Set(shown.map(({ id }) => id));
  return new Set(onRecord.flatMap(({ id }) => (id === null || named.has(id) ? [] : [id])));
}

/** Read in the person's own transaction, under row-level security. */
export async function whatReaderSees(tx: Tx, roles: readonly AppRole[]): Promise<ReaderSees> {
  const [sponsors, investments, opportunities, clients] = [
    await tx.select({ id: schema.sponsor.id }).from(schema.sponsor),
    await tx.select({ id: schema.investment.id }).from(schema.investment),
    await tx.select({ id: schema.opportunity.id }).from(schema.opportunity),
    await tx.select({ id: schema.client.id }).from(schema.client),
  ];
  const ids = (rows: readonly { id: string }[]): Set<string> => new Set(rows.map((r) => r.id));
  return {
    sponsors: ids(sponsors),
    investments: ids(investments),
    opportunities: ids(opportunities),
    hiddenCompanies: await companiesPastWalls(tx),
    clientIds: clients.map((c) => c.id),
    closedKinds: new Set(BOOK_KIND_ORDER.filter((kind) => !readsKind(kind, roles))),
  };
}

/** Whether these roles read the records of a kind: everyone who keeps the book, unless it says who. */
export const readsKind = (kind: BookKind, roles: readonly AppRole[]): boolean => {
  const { readBy } = BOOK_KIND_SPECS[kind];
  return readBy === undefined || readBy.some((role) => roles.includes(role));
};

/** The lists a coded value is chosen from, as the reader and the checks take them. */
export async function loadLists(tx: Tx): Promise<BookLists> {
  const t = schema.taxonomyTerm;
  const terms = await tx
    .select({ domain: t.domain, code: t.code, label: t.label })
    .from(t)
    .where(eq(t.active, true))
    .orderBy(asc(t.domain), asc(t.sortOrder), asc(t.code));
  const lists = new Map<string, { code: string; label: string }[]>();
  for (const { domain, code, label } of terms) {
    const list = lists.get(domain) ?? [];
    list.push({ code, label });
    lists.set(domain, list);
  }
  return lists;
}

const year = (value: number | null): Text => (value === null ? null : String(value));
/** A rate without the zeros its column pads it with, so it compares as text. */
export const plain = (value: Text): Text => (value === null ? null : D(value).toFixed());

const kept = (facts: Facts): { onRecord: true; facts: Facts; said: Map<string, Said> } => ({
  onRecord: true,
  facts,
  said: new Map(),
});

const byId = <T extends { id: string }>(items: readonly T[]): Map<string, T> =>
  new Map(items.map((item) => [item.id, item]));

function known<T>(map: ReadonlyMap<string, T>, id: string, what: string): T {
  const found = map.get(id);
  if (found === undefined) throw new Error(`the ${what} a record points at was not read`);
  return found;
}

async function loadParties(
  tx: Tx,
): Promise<
  Pick<OnRecord, 'parties' | 'otherNames'> & { find: Record<PartyKind, Map<string, Party>> }
> {
  const party = (
    kind: PartyKind,
    row: { id: string; name: string },
    facts: Facts,
    more: Partial<Pick<Party, 'sponsor' | 'standsForFund'>> = {},
  ): Party => ({
    kind,
    id: row.id,
    name: row.name,
    sponsor: null,
    standsForFund: false,
    ...more,
    ...kept(facts),
  });
  const vehicles = (
    await tx
      .select({
        id: schema.vehicle.id,
        name: schema.vehicle.name,
        vehicleType: schema.vehicle.vehicleType,
        vintage: schema.vehicle.vintage,
        currency: schema.vehicle.currency,
        finalCloseDate: schema.vehicle.finalCloseDate,
        investmentPeriodEnd: schema.vehicle.investmentPeriodEnd,
        termEnd: schema.vehicle.termEnd,
      })
      .from(schema.vehicle)
      .orderBy(asc(schema.vehicle.name))
  ).map(({ id, name, vintage, ...facts }) =>
    party('vehicle', { id, name }, { vehicle: name, vintage: year(vintage), ...facts }),
  );
  const sponsors = (
    await tx
      .select({
        id: schema.sponsor.id,
        name: schema.sponsor.name,
        tier: schema.sponsor.tier,
        geography: schema.sponsor.hqGeography,
        description: schema.sponsor.description,
      })
      .from(schema.sponsor)
      .orderBy(asc(schema.sponsor.name), asc(schema.sponsor.id))
  ).map(({ id, name, ...facts }) => party('sponsor', { id, name }, { sponsor: name, ...facts }));
  const sponsorById = byId(sponsors);
  const f = schema.sponsorFund;
  const funds = (
    await tx
      .select({
        id: f.id,
        name: f.name,
        sponsorId: f.sponsorId,
        vintage: f.vintage,
        strategy: f.strategy,
        sizeTarget: f.sizeTarget,
        sizeHardCap: f.sizeHardCap,
        sizeFinal: f.sizeFinal,
        currency: f.currency,
        ...FUND_TERMS,
        nextRaise: f.nextRaiseOn,
        investedShare: f.investedShare,
        investedAsOf: f.investedAsOf,
        decidedBy: f.decidedBy,
        wantedToSee: f.wantedToSee,
      })
      .from(f)
      .orderBy(asc(f.name), asc(f.id))
  ).map(({ id, name, sponsorId, vintage, ...facts }) => {
    const sponsor = known(sponsorById, sponsorId, 'sponsor');
    return party(
      'fund',
      { id, name },
      {
        fund: name,
        sponsor: sponsor.name,
        vintage: year(vintage),
        ...facts,
        ...fundTermsOf(facts),
        investedShare: plain(facts.investedShare),
      },
      { sponsor },
    );
  });
  const c = schema.portfolioCompany;
  const companies = (
    await tx
      .select({
        id: c.id,
        name: c.name,
        sector: c.sector,
        geography: c.geography,
        description: c.description,
        headOfficeCity: c.hqCity,
        headOfficeCountry: c.hqCountry,
      })
      .from(c)
      .orderBy(asc(c.name), asc(c.id))
  ).map(({ id, name, ...facts }) =>
    party(
      'company',
      { id, name },
      { company: name, ...facts },
      { standsForFund: facts.description === FUND_STAND_IN_DESCRIPTION },
    ),
  );
  const clients = (await tx.select().from(schema.client).orderBy(asc(schema.client.name))).map(
    (r) => party('client', r, { client: r.name, ...valuesHeld(CLIENT_COLUMNS, r) }),
  );

  const find = {
    vehicle: byId(vehicles),
    sponsor: sponsorById,
    fund: byId(funds),
    company: byId(companies),
    client: byId(clients),
  };
  const otherNames: { party: Party; name: string }[] = [];
  const keep = (map: ReadonlyMap<string, Party>, id: string | null, name: string): void => {
    const owner = id === null ? undefined : map.get(id);
    if (owner !== undefined) otherNames.push({ party: owner, name });
  };
  for (const a of await tx
    .select({ id: schema.companyAlias.portfolioCompanyId, name: schema.companyAlias.alias })
    .from(schema.companyAlias)
    .orderBy(asc(schema.companyAlias.alias)))
    keep(find.company, a.id, a.name);
  for (const a of await tx
    .select({ id: schema.fundAlias.sponsorFundId, name: schema.fundAlias.alias })
    .from(schema.fundAlias)
    .orderBy(asc(schema.fundAlias.alias)))
    keep(find.fund, a.id, a.name);
  const ra = schema.recordAlias;
  for (const a of await tx
    .select({
      vehicleId: ra.vehicleId,
      sponsorId: ra.sponsorId,
      clientId: ra.clientId,
      name: ra.alias,
    })
    .from(ra)
    .orderBy(asc(ra.alias))) {
    keep(find.vehicle, a.vehicleId, a.name);
    keep(find.sponsor, a.sponsorId, a.name);
    keep(find.client, a.clientId, a.name);
  }
  return {
    parties: {
      vehicle: vehicles,
      sponsor: sponsors,
      fund: funds,
      company: companies,
      client: clients,
    },
    otherNames,
    find,
  };
}

/**
 * Everything rows are linked to. The clients are the ones the person reads; every seat that may
 * use the book reads them all (docs/05 SEC-5.2). Kinds the rows do not hold are not read.
 */
export function loadRecord(
  tx: Tx,
  kinds: ReadonlySet<BookKind>,
  clientIds: readonly string[],
  zone: string,
): Promise<OnRecord> {
  return asSystemActor(
    tx,
    async (stx) => {
      const { parties, otherNames, find } = await loadParties(stx);
      const guards = await stx
        .select({
          nameA: schema.matchGuard.nameA,
          nameB: schema.matchGuard.nameB,
          reason: schema.matchGuard.reason,
        })
        .from(schema.matchGuard);
      const i = schema.investment;
      const positions = (
        await stx
          .select({
            id: i.id,
            number: i.investmentNumber,
            vehicleId: i.vehicleId,
            companyId: i.portfolioCompanyId,
            fundId: i.sponsorFundId,
            sponsorId: i.sponsorId,
            dealType: i.dealType,
            entryDate: i.entryDate,
            entryDateBasis: i.entryDateBasis,
            exitDate: i.exitDate,
            currency: i.currency,
          })
          .from(i)
          .orderBy(asc(i.investmentNumber))
      ).map(({ id, number, vehicleId, companyId, fundId, sponsorId, ...facts }): Position => ({
        kind: 'investment',
        id,
        number,
        vehicle: known(find.vehicle, vehicleId, 'vehicle'),
        company: known(find.company, companyId, 'company'),
        fund: fundId === null ? null : known(find.fund, fundId, 'fund'),
        sponsor: known(find.sponsor, sponsorId, 'sponsor'),
        commitment: null,
        ...kept({ investmentNumber: number, ...facts }),
      }));
      const positionById = byId(positions);
      const cm = schema.commitment;
      const commitments = (
        await stx
          .select({
            id: cm.id,
            vehicleId: cm.vehicleId,
            fundId: cm.sponsorFundId,
            clientId: cm.clientId,
            positionId: cm.positionId,
            committed: cm.amount,
            currency: cm.currency,
            commitmentDate: cm.commitmentDate,
            dateBasis: cm.dateBasis,
          })
          .from(cm)
          .orderBy(asc(cm.commitmentDate), asc(cm.id))
      ).map(({ id, vehicleId, fundId, clientId, positionId, ...facts }): Commitment => {
        const position = positionId === null ? null : known(positionById, positionId, 'position');
        const commitment: Commitment = {
          kind: 'commitment',
          id,
          vehicle: known(find.vehicle, vehicleId, 'vehicle'),
          fund: known(find.fund, fundId, 'fund'),
          client: clientId === null ? null : known(find.client, clientId, 'client'),
          position,
          ...kept(facts),
        };
        if (position !== null) position.commitment = commitment;
        return commitment;
      });

      return {
        lists: await loadLists(stx),
        guards,
        parties,
        otherNames,
        positions,
        commitments,
        // They are in the currency of their vehicle, and follow it to another one (currency.ts).
        clientCommitments:
          kinds.has('client_commitment') || kinds.has('vehicle')
            ? await loadClientCommitments(stx, find)
            : [],
        fundHoldings: kinds.has('fund_holding') ? await loadFundHoldings(stx, find) : [],
        baseCases:
          kinds.has('base_case') || kinds.has('base_case_year')
            ? await loadBaseCases(stx, positionById)
            : [],
        commitmentPlans: kinds.has('commitment_plan') ? await loadCommitmentPlans(stx) : [],
        exchangeRates: kinds.has('exchange_rate') ? await loadExchangeRates(stx) : [],
        contacts: kinds.has('contact') ? await loadContacts(stx, find) : [],
        clientRecords: await loadClientRecords(
          stx,
          (id) => known(find.client, id, 'client'),
          kinds,
        ),
        // A deal follows its fund to another sponsor, so they are read for whatever may name one.
        deals: [...kinds].some((kind) => bookField(kind, 'sponsor') !== undefined)
          ? await loadDeals(stx, find, zone)
          : [],
        people: kinds.has('deal') ? await loadPeople(stx) : [],
        restrictedNames: kinds.has('restricted_name') ? await loadRestrictedNames(stx) : [],
        statedUntil:
          kinds.has('holding') || kinds.has('commitment') ? await loadStatedUntil(stx) : new Map(),
        walled: new Set(
          (await stx.select({ id: schema.walledRecord.entityId }).from(schema.walledRecord)).map(
            (w) => w.id,
          ),
        ),
      };
    },
    { clientIds },
  );
}

/** From the schedules taken in and from the values others state (docs/03, mon.position_statement and mon.valuation). */
async function loadStatedUntil(tx: Tx): Promise<Map<string, string>> {
  const s = schema.positionStatement;
  const v = schema.valuation;
  const holder = sql<string>`coalesce(${s.investmentId}, ${s.commitmentId})`;
  const schedules = await tx
    .select({ id: holder, until: sql<string>`max(${s.asOf})::text` })
    .from(s)
    .where(and(eq(s.status, 'record_status.approved'), eq(s.sourceKind, 'schedule')))
    .groupBy(holder);
  const values = await tx
    .select({ id: v.investmentId, until: sql<string>`max(${v.periodEnd})::text` })
    .from(v)
    .where(and(eq(v.state, 'Locked'), isNull(v.preparedBy)))
    .groupBy(v.investmentId);
  const latest = new Map<string, string>();
  for (const { id, until } of [...schedules, ...values])
    if (until > (latest.get(id) ?? '')) latest.set(id, until);
  return latest;
}

type Find = Record<PartyKind, Map<string, Party>>;

async function loadClientCommitments(tx: Tx, find: Find): Promise<ClientCommitment[]> {
  const l = schema.lpCommitment;
  return (
    await tx
      .select({
        id: l.id,
        clientId: l.clientId,
        vehicleId: l.vehicleId,
        committed: l.amount,
        currency: l.currency,
        commitmentDate: l.commitmentDate,
        closingNumber: l.closingNumber,
        ownership: l.ownershipPct,
      })
      .from(l)
      .orderBy(asc(l.id))
  ).map(({ id, clientId, vehicleId, closingNumber, ownership, ...facts }) => ({
    kind: 'client_commitment' as const,
    id,
    client: known(find.client, clientId, 'client'),
    vehicle: known(find.vehicle, vehicleId, 'vehicle'),
    ...kept({ ...facts, closingNumber: String(closingNumber), ownership: plain(ownership) }),
  }));
}

async function loadFundHoldings(tx: Tx, find: Find): Promise<FundHolding[]> {
  const h = schema.fundHolding;
  const x = schema.fundHoldingValue;
  const pair = (fundId: string, companyId: string): string => `${fundId}|${companyId}`;
  const dated = new Map<string, HeldOnRecord[]>();
  for (const { id, fundId, companyId, asOf, currency, cost, value, ownership } of await tx
    .select({
      id: x.id,
      fundId: x.sponsorFundId,
      companyId: x.portfolioCompanyId,
      asOf: x.asOf,
      currency: x.currency,
      cost: x.cost,
      value: x.value,
      ownership: x.ownership,
    })
    .from(x)
    .where(eq(x.status, 'record_status.approved'))) {
    const held = dated.get(pair(fundId, companyId)) ?? [];
    held.push({ id, asOf, currency, figures: { cost, value, ownership: plain(ownership) } });
    dated.set(pair(fundId, companyId), held);
  }
  return (
    await tx
      .select({ id: h.id, fundId: h.sponsorFundId, companyId: h.portfolioCompanyId })
      .from(h)
      .orderBy(asc(h.id))
  ).map(({ id, fundId, companyId }) => ({
    kind: 'fund_holding' as const,
    id,
    fund: known(find.fund, fundId, 'fund'),
    company: known(find.company, companyId, 'company'),
    dated: dated.get(pair(fundId, companyId)) ?? [],
    ...kept({}),
  }));
}

async function loadBaseCases(
  tx: Tx,
  positions: ReadonlyMap<string, Position>,
): Promise<BaseCase[]> {
  const c = schema.underwritingCase;
  const p = schema.underwritingCasePoint;
  const plans = new Map<string, { years: Map<string, string>; figures: Facts }>();
  for (const { id, caseId, periodEnd, ...figures } of await tx
    .select({
      id: p.id,
      caseId: p.caseId,
      periodEnd: p.periodEnd,
      revenueLtm: p.revenueLtm,
      ebitdaLtm: p.ebitdaLtm,
      netDebt: p.netDebt,
    })
    .from(p)
    .orderBy(asc(p.periodEnd))) {
    const plan = plans.get(caseId) ?? { years: new Map<string, string>(), figures: {} };
    plans.set(caseId, plan);
    plan.years.set(periodEnd, id);
    for (const [field, value] of Object.entries(figures))
      plan.figures[planKey(periodEnd, field)] = value;
  }
  return (await tx.select().from(c).orderBy(asc(c.investmentId), asc(c.version))).map((kase) => {
    const plan = plans.get(kase.id);
    return {
      kind: 'base_case' as const,
      id: kase.id,
      position: known(positions, kase.investmentId, 'position'),
      caseDate: kase.caseDate,
      state: kase.state,
      version: kase.version,
      years: plan?.years ?? new Map<string, string>(),
      source: {
        documentId: kase.sourceDocumentId,
        page: kase.sourcePage,
        locator: kase.sourceLocator,
        note: kase.sourceNote,
      },
      rowVersion: kase.rowVersion,
      ...kept({
        caseDate: kase.caseDate,
        plannedExit: kase.plannedExitDate,
        currency: kase.currency,
        exitMultiple: plain(kase.exitMultiple),
        moic: plain(kase.grossMoic),
        irr: plain(kase.grossIrr),
        // The forms have one field for both (records-plans.ts).
        note: kase.note ?? kase.revisionReason,
        reason: kase.revisionReason,
        ...plan?.figures,
      }),
    };
  });
}

async function loadCommitmentPlans(tx: Tx): Promise<PlanOnRecord[]> {
  const p = schema.pacingPlan;
  return (
    await tx
      .select({
        id: p.id,
        vehicleId: p.vehicleId,
        year: p.year,
        currency: p.currency,
        planned: p.targetCommitments,
      })
      .from(p)
      .where(eq(p.status, 'record_status.approved'))
      .orderBy(asc(p.year), asc(p.id))
  ).map(({ planned, year, ...plan }) => ({
    ...plan,
    year: String(year),
    figures: { targetCommitments: planned },
  }));
}

async function loadExchangeRates(tx: Tx): Promise<RateOnRecord[]> {
  const x = schema.exchangeRate;
  return (
    await tx
      .select({
        id: x.id,
        currency: x.currency,
        date: x.rateDate,
        dollars: x.dollars,
        note: x.note,
      })
      .from(x)
      .where(eq(x.status, 'record_status.approved'))
      .orderBy(asc(x.currency), asc(x.rateDate))
  ).map(({ dollars, note, ...rate }) => ({
    ...rate,
    figures: { dollars: plain(dollars), note },
  }));
}

async function loadContacts(tx: Tx, find: Find): Promise<Contact[]> {
  const c = schema.contact;
  return (
    await tx
      .select({
        id: c.id,
        sponsorId: c.sponsorId,
        fullName: c.fullName,
        email: c.email,
        title: c.title,
        otherEmails: c.otherEmails,
      })
      .from(c)
      .orderBy(asc(c.id))
  ).map(({ id, sponsorId, otherEmails, ...facts }) => ({
    kind: 'contact' as const,
    id,
    sponsor: known(find.sponsor, sponsorId, 'sponsor'),
    otherEmails,
    ...kept(facts),
  }));
}

async function loadDeals(tx: Tx, find: Find, zone: string): Promise<Deal[]> {
  const o = schema.opportunity;
  const ends = await loadEnds(tx, zone);
  return (
    await tx
      .select({
        id: o.id,
        sponsorId: o.sponsorId,
        fundId: o.sponsorFundId,
        name: o.name,
        company: o.companyName,
        dealType: o.dealType,
        sector: o.sector,
        geography: o.geography,
        receivedDate: o.receivedDate,
        targetCommitment: o.targetCommitment,
        currency: o.currency,
        source: o.source,
        stage: stageCode,
        note: stageNote,
        previousFundId: o.previousFundId,
        owner: schema.appUser.displayName,
        ownerId: o.ownerId,
        ...DEAL_COLUMNS,
      })
      .from(o)
      .leftJoin(schema.appUser, eq(schema.appUser.id, o.ownerId))
      .orderBy(asc(o.id))
  ).map(({ id, sponsorId, fundId, previousFundId, ...facts }) => ({
    kind: 'deal' as const,
    id,
    sponsor: known(find.sponsor, sponsorId, 'sponsor'),
    fund: fundId === null ? null : known(find.fund, fundId, 'fund'),
    // Its own fund is not the one before it: a join of two entries of one fund leaves it so.
    previousFund:
      previousFundId === null || previousFundId === fundId
        ? null
        : known(find.fund, previousFundId, 'fund'),
    ended: ends.get(id) ?? null,
    ...kept(dealFacts(facts)),
  }));
}

async function loadRestrictedNames(tx: Tx): Promise<RestrictedName[]> {
  const r = schema.restrictedName;
  return (
    await tx
      .select({
        id: r.id,
        name: r.name,
        reason: r.reason,
        startsOn: r.startsOn,
        endsOn: r.endsOn,
      })
      .from(r)
      .orderBy(asc(r.id))
  ).map(({ id, ...facts }) => ({ kind: 'restricted_name' as const, id, ...kept(facts) }));
}

/** Everyone who is a member of the portal now, by name. */
async function loadPeople(tx: Tx): Promise<{ id: string; name: string }[]> {
  const u = schema.appUser;
  return tx
    .select({ id: u.id, name: u.displayName })
    .from(u)
    .where(eq(u.isActive, true))
    .orderBy(asc(u.displayName), asc(u.id));
}
