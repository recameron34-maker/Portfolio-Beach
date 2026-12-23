import { asc, eq, inArray, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { GivenTo, RecordKey, RecordKind, RecordRef } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { fmtDate } from '../common/dates.js';
import { ProblemError } from '../common/problem.js';
import { occurredOn } from '../relationships/interactions.js';

/*
 * The record a task, a comment or a line of My work is about: what it is called, whether the
 * caller reads it, and whether another person could open it. Names are read under the caller's
 * row-level security, so a record they do not read has none. A record of a sponsor is joined to its
 * sponsor, whose own wall holds for it too (pb.record_visible asks the same).
 */

interface Named {
  id: string;
  name: string;
  under: RecordKey | null;
}

const { vehicle, client, sponsor, sponsorFund, portfolioCompany, investment, commitment } = schema;
const { opportunity, diligenceTask, closing, valuation, capitalNotice } = schema;

/** A position by its company and our vehicle: two vehicles can hold the same company. */
const positionName = sql<string>`${portfolioCompany.name} || ', ' || ${vehicle.name}`;

const at = (entity: RecordKind, id: string | null): RecordKey | null =>
  id === null ? null : { entity, id };

/** The names of the records of one kind among the ids given. */
const NAMES: Readonly<
  Record<RecordKind, (tx: Tx, ids: string[], zone: string) => Promise<Named[]>>
> = {
  'core.vehicle': async (tx, ids) =>
    plain(
      await tx
        .select({ id: vehicle.id, name: vehicle.name })
        .from(vehicle)
        .where(inArray(vehicle.id, ids)),
    ),
  'core.client': async (tx, ids) =>
    plain(
      await tx
        .select({ id: client.id, name: client.name })
        .from(client)
        .where(inArray(client.id, ids)),
    ),
  'core.sponsor': async (tx, ids) =>
    plain(
      await tx
        .select({ id: sponsor.id, name: sponsor.name })
        .from(sponsor)
        .where(inArray(sponsor.id, ids)),
    ),
  'core.portfolio_company': async (tx, ids) => {
    const held = await tx
      .select({ companyId: investment.portfolioCompanyId, id: investment.id })
      .from(investment)
      .where(inArray(investment.portfolioCompanyId, ids))
      .orderBy(asc(investment.investmentNumber));
    const first = new Map<string, string>();
    for (const row of held) if (!first.has(row.companyId)) first.set(row.companyId, row.id);
    const rows = await tx
      .select({ id: portfolioCompany.id, name: portfolioCompany.name })
      .from(portfolioCompany)
      .where(inArray(portfolioCompany.id, ids));
    return rows.map((r) => ({ ...r, under: at('core.investment', first.get(r.id) ?? null) }));
  },
  'core.sponsor_fund': async (tx, ids) =>
    (
      await tx
        .select({ id: sponsorFund.id, name: sponsorFund.name, sponsorId: sponsorFund.sponsorId })
        .from(sponsorFund)
        .innerJoin(sponsor, eq(sponsor.id, sponsorFund.sponsorId))
        .where(inArray(sponsorFund.id, ids))
    ).map(({ id, name, sponsorId }) => ({ id, name, under: at('core.sponsor', sponsorId) })),
  'core.investment': async (tx, ids) =>
    plain(
      await tx
        .select({ id: investment.id, name: positionName })
        .from(investment)
        .innerJoin(sponsor, eq(sponsor.id, investment.sponsorId))
        .innerJoin(portfolioCompany, eq(portfolioCompany.id, investment.portfolioCompanyId))
        .innerJoin(vehicle, eq(vehicle.id, investment.vehicleId))
        .where(inArray(investment.id, ids)),
    ),
  'core.commitment': async (tx, ids) =>
    (
      await tx
        .select({
          id: commitment.id,
          name: sql<string>`${sponsorFund.name} || ', ' || ${vehicle.name}`,
          sponsorId: sponsorFund.sponsorId,
        })
        .from(commitment)
        .innerJoin(sponsorFund, eq(sponsorFund.id, commitment.sponsorFundId))
        .innerJoin(sponsor, eq(sponsor.id, sponsorFund.sponsorId))
        .innerJoin(vehicle, eq(vehicle.id, commitment.vehicleId))
        .where(inArray(commitment.id, ids))
    ).map(({ id, name, sponsorId }) => ({ id, name, under: at('core.sponsor', sponsorId) })),
  'deal.opportunity': async (tx, ids) =>
    plain(
      await tx
        .select({ id: opportunity.id, name: opportunity.name })
        .from(opportunity)
        .innerJoin(sponsor, eq(sponsor.id, opportunity.sponsorId))
        .where(inArray(opportunity.id, ids)),
    ),
  'deal.diligence_task': async (tx, ids) =>
    (
      await tx
        .select({
          id: diligenceTask.id,
          name: diligenceTask.title,
          dealId: diligenceTask.opportunityId,
        })
        .from(diligenceTask)
        .innerJoin(opportunity, eq(opportunity.id, diligenceTask.opportunityId))
        .innerJoin(sponsor, eq(sponsor.id, opportunity.sponsorId))
        .where(inArray(diligenceTask.id, ids))
    ).map(({ id, name, dealId }) => ({ id, name, under: at('deal.opportunity', dealId) })),
  'deal.closing': async (tx, ids) =>
    (
      await tx
        .select({
          id: closing.id,
          deal: opportunity.name,
          company: portfolioCompany.name,
          dealId: closing.opportunityId,
          positionId: closing.investmentId,
        })
        .from(closing)
        .leftJoin(opportunity, eq(opportunity.id, closing.opportunityId))
        .leftJoin(investment, eq(investment.id, closing.investmentId))
        .leftJoin(portfolioCompany, eq(portfolioCompany.id, investment.portfolioCompanyId))
        .where(inArray(closing.id, ids))
    ).map(({ id, deal, company, dealId, positionId }) => ({
      id,
      name: `Closing of ${deal ?? company ?? 'a deal'}`,
      under: at('deal.opportunity', dealId) ?? at('core.investment', positionId),
    })),
  'mon.valuation': async (tx, ids) =>
    (
      await tx
        .select({
          id: valuation.id,
          name: positionName,
          periodEnd: valuation.periodEnd,
          positionId: valuation.investmentId,
        })
        .from(valuation)
        .innerJoin(investment, eq(investment.id, valuation.investmentId))
        .innerJoin(sponsor, eq(sponsor.id, investment.sponsorId))
        .innerJoin(portfolioCompany, eq(portfolioCompany.id, investment.portfolioCompanyId))
        .innerJoin(vehicle, eq(vehicle.id, investment.vehicleId))
        .where(inArray(valuation.id, ids))
    ).map(({ id, name, periodEnd, positionId }) => ({
      id,
      name: `Value of ${name}, ${fmtDate(periodEnd)}`,
      under: at('core.investment', positionId),
    })),
  'mon.capital_notice': async (tx, ids) =>
    (
      await tx
        .select({
          id: capitalNotice.id,
          type: schema.taxonomyTerm.label,
          fund: sponsorFund.name,
          company: portfolioCompany.name,
          dueDate: capitalNotice.dueDate,
          positionId: capitalNotice.investmentId,
        })
        .from(capitalNotice)
        .innerJoin(schema.taxonomyTerm, eq(schema.taxonomyTerm.code, capitalNotice.noticeType))
        .leftJoin(commitment, eq(commitment.id, capitalNotice.commitmentId))
        .leftJoin(sponsorFund, eq(sponsorFund.id, commitment.sponsorFundId))
        .leftJoin(investment, eq(investment.id, capitalNotice.investmentId))
        .leftJoin(portfolioCompany, eq(portfolioCompany.id, investment.portfolioCompanyId))
        .where(inArray(capitalNotice.id, ids))
    ).map(({ id, type, fund, company, dueDate, positionId }) => ({
      id,
      name: [type, company ?? fund, `due ${fmtDate(dueDate)}`]
        .filter((part) => part !== null)
        .join(', '),
      under: at('core.investment', positionId),
    })),
  'mon.deal_change_request': async (tx, ids) => {
    const request = schema.dealChangeRequest;
    const rows = await tx
      .select({ id: request.id, name: request.summary, positionId: request.investmentId })
      .from(request)
      .innerJoin(investment, eq(investment.id, request.investmentId))
      .innerJoin(sponsor, eq(sponsor.id, investment.sponsorId))
      .where(inArray(request.id, ids));
    return rows.map(({ id, name, positionId }) => ({
      id,
      name,
      under: at('core.investment', positionId),
    }));
  },
  'mon.underwriting_case': async (tx, ids) => {
    const base = schema.underwritingCase;
    const rows = await tx
      .select({ id: base.id, name: positionName, positionId: base.investmentId })
      .from(base)
      .innerJoin(investment, eq(investment.id, base.investmentId))
      .innerJoin(sponsor, eq(sponsor.id, investment.sponsorId))
      .innerJoin(portfolioCompany, eq(portfolioCompany.id, investment.portfolioCompanyId))
      .innerJoin(vehicle, eq(vehicle.id, investment.vehicleId))
      .where(inArray(base.id, ids));
    return rows.map((r) => ({
      id: r.id,
      name: `Base case of ${r.name}`,
      under: at('core.investment', r.positionId),
    }));
  },
  'doc.document': async (tx, ids) =>
    plain(
      await tx
        .select({ id: schema.document.id, name: schema.document.title })
        .from(schema.document)
        .where(inArray(schema.document.id, ids)),
    ),
  'rpt.package': async (tx, ids) => {
    const pack = schema.reportingPackage;
    const rows = await tx
      .select({
        id: pack.id,
        client: client.name,
        clientId: pack.clientId,
        periodEnd: pack.periodEnd,
      })
      .from(pack)
      .innerJoin(client, eq(client.id, pack.clientId))
      .where(inArray(pack.id, ids));
    return rows.map((r) => ({
      id: r.id,
      name: `Package of ${r.client}, ${fmtDate(r.periodEnd)}`,
      under: at('core.client', r.clientId),
    }));
  },
  'rel.interaction': async (tx, ids, zone) => {
    const contact = schema.interaction;
    const rows = await tx
      .select({
        id: contact.id,
        on: occurredOn(zone),
        sponsor: sponsor.name,
        sponsorId: contact.sponsorId,
      })
      .from(contact)
      .innerJoin(sponsor, eq(sponsor.id, contact.sponsorId))
      .where(inArray(contact.id, ids));
    return rows.map((r) => ({
      id: r.id,
      name: `Contact with ${r.sponsor}, ${fmtDate(r.on)}`,
      under: at('core.sponsor', r.sponsorId),
    }));
  },
};

function plain(rows: { id: string; name: string }[]): Named[] {
  return rows.map((r) => ({ ...r, under: null }));
}

export const recordKeyText = ({ entity, id }: RecordKey): string => `${entity}|${id}`;

/** The records asked for, by recordKeyText, each kind read once; one the caller does not read is not in it. */
export async function loadRecordRefs(
  tx: Tx,
  zone: string,
  keys: readonly RecordKey[],
): Promise<ReadonlyMap<string, RecordRef>> {
  const ids = new Map<RecordKind, Set<string>>();
  for (const { entity, id } of keys) ids.set(entity, (ids.get(entity) ?? new Set()).add(id));
  const out = new Map<string, RecordRef>();
  for (const [entity, wanted] of ids)
    for (const { id, name, under } of await NAMES[entity](tx, [...wanted], zone))
      out.set(recordKeyText({ entity, id }), { entity, id, name, under });
  return out;
}

type Outside = { id: string; name: string }[];

/** A kind called by its own name, whoever asks. */
const ownName =
  (table: typeof sponsor | typeof sponsorFund | typeof portfolioCompany) =>
  (tx: Tx, ids: string[]): Promise<Outside> =>
    tx.select({ id: table.id, name: table.name }).from(table).where(inArray(table.id, ids));

/** The kinds of record that concern somebody outside: the name of the company, the fund or the manager. */
const OUTSIDE: Readonly<Partial<Record<RecordKind, (tx: Tx, ids: string[]) => Promise<Outside>>>> =
  {
    'core.sponsor': ownName(sponsor),
    'core.sponsor_fund': ownName(sponsorFund),
    'core.portfolio_company': ownName(portfolioCompany),
    'core.investment': (tx, ids) =>
      tx
        .select({ id: investment.id, name: portfolioCompany.name })
        .from(investment)
        .innerJoin(portfolioCompany, eq(portfolioCompany.id, investment.portfolioCompanyId))
        .where(inArray(investment.id, ids)),
    'core.commitment': (tx, ids) =>
      tx
        .select({ id: commitment.id, name: sponsorFund.name })
        .from(commitment)
        .innerJoin(sponsorFund, eq(sponsorFund.id, commitment.sponsorFundId))
        .where(inArray(commitment.id, ids)),
    // What we call a deal among ourselves stays here.
    'deal.opportunity': (tx, ids) =>
      tx
        .select({ id: opportunity.id, name: opportunity.companyName })
        .from(opportunity)
        .where(inArray(opportunity.id, ids)),
  };

/** A name in words of small letters and digits, a space at each end: whole words are looked for. */
const inWords = (name: string): string =>
  ` ${name
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()} `;

/**
 * What each record may be called in a file that leaves the portal, by recordKeyText: the company,
 * the fund or the manager it concerns, or the record above it does. A client has no such name, nor
 * has a vehicle of ours, which can be named after one; and a fund or a company that carries the
 * name of a client the caller knows is left without.
 */
export async function outsideNames(
  tx: Tx,
  refs: readonly RecordRef[],
): Promise<ReadonlyMap<string, string>> {
  const named = refs.flatMap((ref) => {
    const from = [ref, ref.under].find((key) => key !== null && OUTSIDE[key.entity] !== undefined);
    return from === undefined || from === null ? [] : [{ ref, from }];
  });
  const names = new Map<string, string>();
  for (const [entity, read] of Object.entries(OUTSIDE)) {
    const ids = new Set(named.flatMap(({ from }) => (from.entity === entity ? [from.id] : [])));
    if (ids.size === 0) continue;
    for (const { id, name } of await read(tx, [...ids])) names.set(`${entity}|${id}`, name);
  }
  if (names.size === 0) return names;
  const clients = (await tx.select({ name: client.name }).from(client)).map((c) => inWords(c.name));
  const out = new Map<string, string>();
  for (const { ref, from } of named) {
    const name = names.get(recordKeyText(from));
    if (name !== undefined && !clients.some((one) => inWords(name).includes(one)))
      out.set(recordKeyText(ref), name);
  }
  return out;
}

/** Whether the caller reads a record. */
export async function readsRecord(tx: Tx, { entity, id }: RecordKey): Promise<boolean> {
  const found = await tx.execute<{ visible: boolean }>(
    sql`select pb.record_visible(${entity}, ${id}::uuid) as visible`,
  );
  return found.rows[0]?.visible === true;
}

/** 404 for a record the caller does not read: what is said about it is not there for them either. */
export async function requireRecord(tx: Tx, key: RecordKey): Promise<void> {
  if (!(await readsRecord(tx, key))) throw new ProblemError(404, 'not-found', 'Record not found');
}

/**
 * Whether whoever something was given to cannot open its record any more. Before it was given to
 * them `requireInside` said that they could; since then they may have left the team, or a wall may
 * have gone up before the record. Then it waits with nobody, and nobody would know.
 */
export const isShutOut = (
  person: { id: AnyPgColumn; isActive: AnyPgColumn },
  entity: AnyPgColumn | string,
  record: AnyPgColumn,
): SQL<boolean | null> =>
  sql<
    boolean | null
  >`not (${person.isActive} and pb.person_inside(${entity}, ${record}, ${person.id}))`;

/** Whoever something was given to, as the lists name them; null where that is nobody. */
export const givenToOf = (
  id: string | null,
  name: string | null,
  gone: boolean | null,
): GivenTo | null =>
  id === null || name === null ? null : { id, name, ...(gone === true ? { gone } : {}) };

/** Refuses, naming them, whoever could not open the record: they are given nothing about it. */
export async function requireInside(
  tx: Tx,
  about: RecordKey | null,
  people: readonly string[],
  path: string,
): Promise<void> {
  if (people.length === 0) return;
  const { appUser } = schema;
  const inside =
    about === null
      ? sql<boolean>`true`
      : sql<boolean>`pb.person_inside(${about.entity}, ${about.id}::uuid, ${appUser.id})`;
  const rows = await tx
    .select({ id: appUser.id, name: appUser.displayName, active: appUser.isActive, inside })
    .from(appUser)
    .where(inArray(appUser.id, [...people]));
  if (rows.length < new Set(people).size || rows.some((r) => !r.active))
    throw new ProblemError(400, 'validation', 'Invalid body', [{ path, message: 'Unknown user' }]);
  const outside = rows.filter((r) => !r.inside).map((r) => r.name);
  if (outside.length > 0)
    throw new ProblemError(
      422,
      'workflow-precondition',
      `${outside.join(' and ')} cannot open this record: it is behind a wall they are outside of. Choose somebody inside it.`,
    );
}
