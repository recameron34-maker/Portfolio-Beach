import { eq } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { DEAL_ENTRY_STAGES, answeredStage, dealStageCode } from '@pb/workflows';
import type { DealEntryStage } from '@pb/workflows';
import { forTheTrail } from '../audit/records.js';
import { inChunks } from '../common/batch.js';
import { canonicalName } from '../pipeline/convert.js';
import { openOpportunities } from '../pipeline/open.js';
import { sourcesOf } from '../pipeline/offer.js';
import { CLIENT_COLUMNS, filling } from './client-columns.js';
import { TO_DEAL_COLUMNS } from './deal-columns.js';
import type { AliasWrite, Deal, Facts, Party, PartyKind, Text } from './model.js';
import { asNew, notWritten } from './work.js';
import type { ApprovedRow, NewFact, Work } from './work.js';
import { goesAlong, termSource } from './write-deals.js';

/* The records that say who and what there is, written once each (work.ts). */

/** How the facts of a record fill the columns of its table. */
export type To<T extends PgTable> = Readonly<
  Record<string, (value: Text, points: Pick<Party, 'id'> | null) => Partial<T['$inferInsert']>>
>;
const year = (value: Text): number | null => (value === null ? null : Number(value));
/** Only for a column that is never empty; the plan refuses a gap in it. */
export const sure = (value: Text): string => value ?? '';
const named = (value: Text): { name: string; canonicalName: string } => ({
  name: sure(value),
  canonicalName: canonicalName(sure(value)),
});

const VEHICLE: To<typeof schema.vehicle> = {
  vehicle: (v) => ({ name: sure(v) }),
  vehicleType: (v) => ({ vehicleType: sure(v) }),
  vintage: (v) => ({ vintage: year(v) }),
  currency: (v) => ({ currency: sure(v) }),
  finalCloseDate: (v) => ({ finalCloseDate: v }),
  investmentPeriodEnd: (v) => ({ investmentPeriodEnd: v }),
  termEnd: (v) => ({ termEnd: v }),
};
const SPONSOR: To<typeof schema.sponsor> = {
  sponsor: (v) => named(v),
  tier: (v) => ({ tier: sure(v) }),
  geography: (v) => ({ hqGeography: v }),
  description: (v) => ({ description: v }),
};
const FUND: To<typeof schema.sponsorFund> = {
  fund: (v) => named(v),
  sponsor: (_v, points) => (points === null ? {} : { sponsorId: points.id }),
  vintage: (v) => ({ vintage: year(v) }),
  strategy: (v) => ({ strategy: v }),
  sizeTarget: (v) => ({ sizeTarget: v }),
  sizeHardCap: (v) => ({ sizeHardCap: v }),
  sizeFinal: (v) => ({ sizeFinal: v }),
  currency: (v) => ({ currency: sure(v) }),
  managementFee: (v) => ({ managementFee: v }),
  carriedInterest: (v) => ({ carriedInterest: v }),
  preferredReturn: (v) => ({ preferredReturn: v }),
  investmentPeriodEnd: (v) => ({ investmentPeriodEnd: v }),
  termEnd: (v) => ({ termEnd: v }),
  nextRaise: (v) => ({ nextRaiseOn: v }),
  investedShare: (v) => ({ investedShare: v }),
  investedAsOf: (v) => ({ investedAsOf: v }),
  decidedBy: (v) => ({ decidedBy: v }),
  wantedToSee: (v) => ({ wantedToSee: v }),
};
const COMPANY: To<typeof schema.portfolioCompany> = {
  company: (v) => named(v),
  sector: (v) => ({ sector: v }),
  geography: (v) => ({ geography: v }),
  description: (v) => ({ description: v }),
  // Where the old city stood says nothing of the new one; the map looks it up (`loaders.ts`).
  headOfficeCity: (v) => ({ hqCity: v, hqLatitude: null, hqLongitude: null }),
  headOfficeCountry: (v) => ({ hqCountry: v, hqLatitude: null, hqLongitude: null }),
};
const CLIENT: To<typeof schema.client> = {
  client: (v) => ({ name: sure(v) }),
  ...filling<typeof schema.client>(CLIENT_COLUMNS),
};
const CONTACT: To<typeof schema.contact> = {
  fullName: (v) => ({ fullName: sure(v) }),
  email: (v) => ({ email: sure(v) }),
  title: (v) => ({ title: v }),
};
const RESTRICTED_NAME: To<typeof schema.restrictedName> = {
  name: (v) => ({ name: sure(v) }),
  reason: (v) => ({ reason: sure(v) }),
  startsOn: (v) => ({ startsOn: v }),
  endsOn: (v) => ({ endsOn: v }),
};
const DEAL: To<typeof schema.opportunity> = {
  name: (v) => ({ name: sure(v) }),
  company: (v) => ({ companyName: sure(v) }),
  sponsor: (_v, points) => ({ sponsorId: sure(points?.id ?? null) }),
  fund: (_v, points) => ({ sponsorFundId: points?.id ?? null }),
  dealType: (v) => ({ dealType: sure(v) }),
  sector: (v) => ({ sector: v }),
  geography: (v) => ({ geography: v }),
  receivedDate: (v) => ({ receivedDate: sure(v) }),
  targetCommitment: (v) => ({ targetCommitment: v }),
  currency: (v) => ({ currency: sure(v) }),
  source: (v) => ({ source: v }),
  ...TO_DEAL_COLUMNS,
  previousFund: (_v, points) => ({ previousFundId: points?.id ?? null }),
  ownerId: (v) => ({ ownerId: v }),
};
const CLIENT_COMMITMENT: To<typeof schema.lpCommitment> = {
  committed: (v) => ({ amount: sure(v) }),
  currency: (v) => ({ currency: sure(v) }),
  commitmentDate: (v) => ({ commitmentDate: sure(v) }),
  closingNumber: (v) => ({ closingNumber: Number(v ?? '1') }),
  ownership: (v) => ({ ownershipPct: v }),
};

/** The columns the facts of a new record fill; a gap is left to the column. */
export function columnsOf<T extends PgTable>(to: To<T>, facts: Facts): Partial<T['$inferInsert']> {
  const out: Partial<T['$inferInsert']> = {};
  for (const [field, value] of Object.entries(facts))
    if (value !== null) Object.assign(out, to[field]?.(value, null));
  return out;
}

/** The columns the changed facts of a record on file fill. */
export function patchOf<T extends PgTable>(
  to: To<T>,
  facts: readonly NewFact[],
): Partial<T['$inferInsert']> {
  const out: Partial<T['$inferInsert']> = {};
  for (const { write } of facts)
    Object.assign(out, to[write.field]?.(write.after, write.points ?? null));
  return out;
}

const TABLES = {
  vehicle: { table: schema.vehicle, entity: 'core.vehicle', to: VEHICLE },
  client: { table: schema.client, entity: 'core.client', to: CLIENT },
  sponsor: { table: schema.sponsor, entity: 'core.sponsor', to: SPONSOR },
  fund: { table: schema.sponsorFund, entity: 'core.sponsor_fund', to: FUND },
  company: { table: schema.portfolioCompany, entity: 'core.portfolio_company', to: COMPANY },
} as const;
/** How the facts of each of these records fill the columns of its table, by the table. */
export const PARTY_FACTS = {
  'core.vehicle': VEHICLE,
  'core.client': CLIENT,
  'core.sponsor': SPONSOR,
  'core.sponsor_fund': FUND,
  'core.portfolio_company': COMPANY,
  'core.lp_commitment': CLIENT_COMMITMENT,
  'rel.contact': CONTACT,
  'deal.opportunity': DEAL,
  'core.restricted_name': RESTRICTED_NAME,
};
/** What has to be written before what points at it. */
const ORDER: readonly PartyKind[] = ['vehicle', 'client', 'sponsor', 'fund', 'company'];

/** Vehicles, clients, sponsors, funds and companies, and the other names kept for them. */
export async function writeParties(work: Work): Promise<void> {
  const { tx, currency } = work.approval;
  for (const kind of ORDER) {
    const { table, entity: name, to } = TABLES[kind];
    const opened = work.newOf(kind);
    for (const batch of inChunks(opened)) {
      const rows = batch.map(({ entity }) => ({
        ...(kind === 'vehicle' || kind === 'fund' ? { currency } : {}),
        ...columnsOf(to as To<PgTable>, entity.facts),
        ...(kind === 'fund' ? { sponsorId: entity.sponsor?.id } : {}),
        id: entity.id,
      }));
      // One statement for each kind; the columns come from the kind's own table above.
      await tx.insert<PgTable>(table).values(rows);
    }
    for (const { entity, row } of opened)
      work.event(`${kind}.create`, name, entity.id, row, {
        ...forTheTrail(name, asNew(entity.facts)),
        ...(entity.sponsor === null ? {} : { sponsorId: entity.sponsor.id }),
      });
    for (const { entity, facts } of work.changesOf(kind)) {
      await updateParty(tx, kind, entity, patchOf(to as To<PgTable>, facts));
      work.changeEvents(`${kind}.update`, name, entity.id, facts);
    }
  }
  await writeNames(work);
}

async function updateParty(
  tx: Tx,
  kind: PartyKind,
  party: Party,
  patch: Record<string, unknown>,
): Promise<void> {
  const { table } = TABLES[kind];
  const written = await tx.update(table).set(patch).where(eq(table.id, party.id)).returning();
  if (written.length !== 1) throw notWritten(party.name);
}

/** Names a person said mean a record on file, and the old name of one that was renamed. */
async function writeNames(work: Work): Promise<void> {
  const { tx } = work.approval;
  const kept = new Map<string, { write: AliasWrite; row: ApprovedRow }>();
  for (const row of work.approval.rows)
    for (const write of row.writes)
      if (write.what === 'alias') {
        const key = `${write.party.id}|${canonicalName(write.name)}`;
        if (!kept.has(key)) kept.set(key, { write, row });
      }
  for (const { write, row } of kept.values()) {
    const { party, name: alias } = write;
    const id = await keepName(tx, party, alias);
    // Someone else kept the name meanwhile: it is there, and that is all that was wanted.
    if (id !== undefined)
      work.event(`${party.kind}.keep_name`, TABLES[party.kind].entity, party.id, row, {
        alias: { before: null, after: alias },
        name: party.name,
      });
  }
}

async function keepName(tx: Tx, party: Party, alias: string): Promise<string | undefined> {
  if (party.kind === 'company') {
    const a = schema.companyAlias;
    const values = { portfolioCompanyId: party.id, alias };
    return (await tx.insert(a).values(values).onConflictDoNothing().returning())[0]?.id;
  }
  if (party.kind === 'fund') {
    const a = schema.fundAlias;
    const values = { sponsorFundId: party.id, alias };
    return (await tx.insert(a).values(values).onConflictDoNothing().returning())[0]?.id;
  }
  const a = schema.recordAlias;
  const values = {
    alias,
    vehicleId: party.kind === 'vehicle' ? party.id : null,
    sponsorId: party.kind === 'sponsor' ? party.id : null,
    clientId: party.kind === 'client' ? party.id : null,
  };
  return (await tx.insert(a).values(values).onConflictDoNothing().returning())[0]?.id;
}

/** Where a new deal starts: over with its answer, or at the stage its row gives, which the plan has held against the rule. */
const startOf = ({ stage, outcome = null }: Facts): DealEntryStage | 'Closed' =>
  outcome === null
    ? (DEAL_ENTRY_STAGES.find((one) => dealStageCode(one) === stage) ?? 'Sourced')
    : answeredStage(outcome);

/** What clients committed to our vehicles, what funds hold, people at sponsors and deals. */
export async function writeRelations(work: Work): Promise<void> {
  const { tx, currency, principal, templates } = work.approval;
  const lp = schema.lpCommitment;
  const commitments = work.newOf('client_commitment');
  for (const batch of inChunks(commitments))
    await tx.insert(lp).values(
      batch.map(({ entity }) => ({
        currency,
        amount: '0',
        commitmentDate: '',
        ...columnsOf(CLIENT_COMMITMENT, entity.facts),
        id: entity.id,
        clientId: entity.client.id,
        vehicleId: entity.vehicle.id,
      })),
    );
  for (const { entity, row } of commitments)
    work.event('lp_commitment.create', 'core.lp_commitment', entity.id, row, {
      ...asNew(entity.facts),
      clientId: entity.client.id,
      vehicleId: entity.vehicle.id,
    });
  for (const { entity, facts } of work.changesOf('client_commitment')) {
    const written = await tx
      .update(lp)
      .set(patchOf(CLIENT_COMMITMENT, facts))
      .where(eq(lp.id, entity.id))
      .returning();
    if (written.length !== 1) throw notWritten("A client's commitment");
    work.changeEvents('lp_commitment.update', 'core.lp_commitment', entity.id, facts);
  }

  const holdings = work.newOf('fund_holding');
  for (const batch of inChunks(holdings))
    await tx.insert(schema.fundHolding).values(
      batch.map(({ entity }) => ({
        id: entity.id,
        sponsorFundId: entity.fund.id,
        portfolioCompanyId: entity.company.id,
      })),
    );
  for (const { entity, row } of holdings)
    work.event('fund_holding.create', 'core.fund_holding', entity.id, row, {
      sponsorFundId: entity.fund.id,
      portfolioCompanyId: entity.company.id,
    });

  const contacts = work.newOf('contact');
  for (const batch of inChunks(contacts))
    await tx.insert(schema.contact).values(
      batch.map(({ entity }) => ({
        fullName: '',
        email: '',
        ...columnsOf(CONTACT, entity.facts),
        id: entity.id,
        sponsorId: entity.sponsor.id,
      })),
    );
  // A person's address stays in the record: an audit event names the contact by its id alone.
  for (const { entity, row } of contacts)
    work.event('contact.create', 'rel.contact', entity.id, row, { sponsorId: entity.sponsor.id });
  for (const { entity, facts } of work.changesOf('contact')) {
    const c = schema.contact;
    const written = await tx
      .update(c)
      .set(patchOf(CONTACT, facts))
      .where(eq(c.id, entity.id))
      .returning();
    if (written.length !== 1) throw notWritten('A contact');
    for (const row of new Set(facts.map((f) => f.row)))
      work.event('contact.update', 'rel.contact', entity.id, row, {
        fields: facts.filter((f) => f.row === row).map((f) => f.write.field),
      });
  }

  await writeRestrictedNames(work);

  const deals = work.newOf('deal');
  if (deals.length > 0)
    await openOpportunities(
      tx,
      work.audit,
      deals.map(({ entity, row }) => ({
        ...columnsOf<typeof schema.opportunity>(TO_DEAL_COLUMNS, entity.facts),
        id: entity.id,
        name: sure(entity.facts.name ?? null),
        companyName: entity.facts.company ?? sure(entity.facts.name ?? null),
        sponsorId: entity.sponsor.id,
        sponsorFundId: entity.fund?.id ?? null,
        dealType: sure(entity.facts.dealType ?? null),
        sector: entity.facts.sector ?? null,
        geography: entity.facts.geography ?? null,
        receivedDate: sure(entity.facts.receivedDate ?? null),
        targetCommitment: entity.facts.targetCommitment ?? null,
        currency: entity.facts.currency ?? currency,
        source: entity.facts.source ?? null,
        termSources: sourcesOf(entity.facts, termSource(work, row, entity.facts.termsFrom)),
        previousFundId: entity.previousFund?.id ?? null,
        ownerId: entity.facts.ownerId ?? null,
        stage: startOf(entity.facts),
        note: entity.facts.note ?? null,
        details: work.source(row),
      })),
      principal.userId,
      templates,
    );
  for (const { entity, facts } of work.changesOf('deal')) await writeDeal(work, entity, facts);
}

/**
 * The register of restricted names. That a name is on it is for those who read it, so an event says
 * which entry was written and which of its facts, and never the name (its history keeps the rest).
 */
async function writeRestrictedNames(work: Work): Promise<void> {
  const { tx } = work.approval;
  const r = schema.restrictedName;
  const opened = work.newOf('restricted_name');
  for (const batch of inChunks(opened))
    await tx.insert(r).values(
      batch.map(({ entity }) => ({
        name: '',
        reason: '',
        ...columnsOf(RESTRICTED_NAME, entity.facts),
        id: entity.id,
      })),
    );
  for (const { entity, row } of opened)
    work.event('restricted_name.create', 'core.restricted_name', entity.id, row, {});
  for (const { entity, facts } of work.changesOf('restricted_name')) {
    const written = await tx
      .update(r)
      .set(patchOf(RESTRICTED_NAME, facts))
      .where(eq(r.id, entity.id))
      .returning();
    if (written.length !== 1) throw notWritten('A restricted name');
    for (const row of new Set(facts.map((f) => f.row)))
      work.event('restricted_name.update', 'core.restricted_name', entity.id, row, {
        fields: facts.filter((f) => f.row === row).map((f) => f.write.field),
      });
  }
}

/** A deal on file as the rows change it: where its terms were read and where it stands go with it. */
async function writeDeal(work: Work, deal: Deal, facts: readonly NewFact[]): Promise<void> {
  const { tx } = work.approval;
  const o = schema.opportunity;
  const along = await goesAlong(work, deal, facts);
  const patch = { ...patchOf(DEAL, facts), ...along.patch };
  // Only a lead's name changes when a member is renamed: there is no column to write.
  if (Object.keys(patch).length > 0) {
    const written = await tx.update(o).set(patch).where(eq(o.id, deal.id)).returning();
    if (written.length !== 1) throw notWritten('A deal');
  }
  work.changeEvents('opportunity.update', 'deal.opportunity', deal.id, facts, along.told);
}
