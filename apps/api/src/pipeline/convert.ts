import { and, eq, sql } from 'drizzle-orm';
import { asSystemActor, schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { FUND_COMMITMENT_DEAL_TYPE, largestShare } from '@pb/workflows';
import type { VehicleShare } from '@pb/workflows';
import { keyOfName } from '../common/name-key.js';
import { isUniqueViolation } from '../common/pg-errors.js';
import { ProblemError } from '../common/problem.js';
import type { AuditWriter } from '../db/db.service.js';
import { openCommitmentPositions } from '../portfolio/commitment-position.js';
import { nextInvestmentNumbers } from '../portfolio/investment-number.js';
import type { LockedOpportunity } from './rows.js';

/*
 * What a closed deal becomes (docs/18 section 4, docs/04 M5 AC: data captured once; M8): one
 * position for each vehicle that received something of it, by vehicle name. The company, sponsor,
 * fund and deal type come from the opportunity as they were captured, and the entry date is the
 * closing's close date (the single source of every close date). The portfolio company is created
 * from the company name when the deal did not name one yet, or linked to the company already on
 * record under that name, its own or another one it goes by, so no second record is made.
 *
 * A deal into a fund becomes commitments: each vehicle's commitment to the fund, for what it
 * received, and the position that carries it (portfolio/commitment-position.ts), whose company
 * stands for the fund. The company name on such a deal is display text and is not read.
 *
 * No payment and no value is written here: an allocation says what a vehicle was given of a deal
 * and not that money moved or what the stake is worth (CLAUDE.md rules 5 and 10). The deal's page
 * offers both, filled in, to whoever keeps the records.
 *
 * The next investment number counts every position, walled ones included, so it is read as the
 * system actor (portfolio/investment-number.ts); nothing read there is returned to the caller. A
 * walled deal becomes walled positions: every wall of the opportunity is carried to each of them
 * in the same transaction (carryWalls).
 */

/** One position a deal became. */
export interface OpenedPosition {
  investmentId: string;
  investmentNumber: string;
  portfolioCompanyId: string;
  /** True on the first position of a company written by this conversion. */
  portfolioCompanyCreated: boolean;
  vehicleId: string;
  /** What the vehicle received of the deal. */
  amount: string;
  /** The commitment the position carries, for a deal into a fund. */
  commitmentId: string | null;
}

/** Every position of a deal, and the one the deal and its closing name: the largest. */
export interface Conversion {
  lead: OpenedPosition;
  positions: OpenedPosition[];
  entryDate: string;
}

/** The canonical form of a company name, as the directory keys it: lower case, no periods or commas, single spaces. */
export const canonicalName = (name: string): string =>
  name.toLowerCase().replace(/[.,]/g, '').replace(/\s+/g, ' ').trim();

/**
 * The walls of the opportunity, carried to the position it became (SEC-5.3): a walled deal must
 * not turn into a position everyone can read. Every wall that covers the opportunity is copied to
 * the investment in the conversion's own transaction, as the system actor: the person closing the
 * deal is a member of one of those walls at least, not necessarily of all, and members do not
 * manage walls. Answers how many walls were carried.
 *
 * The copy is checked before the conversion goes on. The person sees the wall rows of the walls
 * they belong to, so they see one at least when the deal is walled; every wall they see must be
 * among the walls carried. When it is not (the system actor could not read or write the wall
 * rows), the conversion is refused and nothing is written, rather than leave an unwalled position.
 */
export async function carryWalls(
  tx: Tx,
  opportunityId: string,
  investmentId: string,
): Promise<number> {
  const walled = schema.walledRecord;
  const ofOpportunity = and(eq(walled.entity, 'opportunity'), eq(walled.entityId, opportunityId));
  const seen = await tx.select({ wallId: walled.wallId }).from(walled).where(ofOpportunity);
  const carried = await asSystemActor(tx, async (sys) => {
    const walls = await sys.select({ wallId: walled.wallId }).from(walled).where(ofOpportunity);
    if (walls.length > 0)
      await sys
        .insert(walled)
        .values(
          walls.map((w) => ({ wallId: w.wallId, entity: 'investment', entityId: investmentId })),
        );
    return new Set(walls.map((w) => w.wallId));
  });
  if (seen.some((w) => !carried.has(w.wallId)))
    throw new ProblemError(
      500,
      'internal',
      'conversion: the walls of the deal could not be carried to the position; nothing was written',
    );
  return carried.size;
}

/** What the conversion reads of the closing. */
export interface ClosedRecord {
  id: string;
  closeDate: string;
  currency: string;
}

const notWritten = (what: string): ProblemError =>
  new ProblemError(500, 'internal', `conversion: ${what} was not written`);

export async function convertDeal(
  tx: Tx,
  audit: AuditWriter,
  opportunity: LockedOpportunity,
  closing: ClosedRecord,
  shares: readonly VehicleShare[],
): Promise<Conversion> {
  const largest = largestShare(shares);
  if (largest === undefined)
    throw new ProblemError(
      422,
      'workflow-precondition',
      'no vehicle received anything of this deal, so there is no position to open (M22)',
    );
  const positions =
    opportunity.dealType === FUND_COMMITMENT_DEAL_TYPE
      ? await openCommitments(tx, audit, opportunity, closing, shares)
      : await openInvestments(tx, audit, opportunity, closing, shares);
  const lead = positions.find((p) => p.vehicleId === largest.vehicle.id);
  if (lead === undefined) throw notWritten('the position of the largest allocation');
  return { lead, positions, entryDate: closing.closeDate };
}

/** The company the deal is in: the one it names, the one on record under its name, or a new one. */
async function companyOf(
  tx: Tx,
  opportunity: LockedOpportunity,
): Promise<{ id: string; created: boolean }> {
  if (opportunity.portfolioCompanyId !== null)
    return { id: opportunity.portfolioCompanyId, created: false };
  const pc = schema.portfolioCompany;
  const canonical = canonicalName(opportunity.companyName);
  const onRecord = (
    await tx.select({ id: pc.id }).from(pc).where(eq(pc.canonicalName, canonical)).limit(1)
  )[0];
  if (onRecord !== undefined) return { id: onRecord.id, created: false };
  // One that was on record twice goes by the name of the other since the two were joined.
  const a = schema.companyAlias;
  const goesByIt = (
    await tx
      .select({ id: a.portfolioCompanyId })
      .from(a)
      .where(eq(keyOfName(a.alias), keyOfName(sql`${opportunity.companyName}::text`)))
      .limit(1)
  )[0];
  if (goesByIt !== undefined) return { id: goesByIt.id, created: false };
  const created = (
    await tx
      .insert(pc)
      .values({
        name: opportunity.companyName,
        canonicalName: canonical,
        sector: opportunity.sector,
        geography: opportunity.geography,
        description: null,
      })
      .returning()
  )[0];
  if (created === undefined) throw notWritten('the portfolio company');
  return { id: created.id, created: true };
}

/** The positions of a deal into a company, one for each vehicle. */
async function openInvestments(
  tx: Tx,
  audit: AuditWriter,
  opportunity: LockedOpportunity,
  closing: ClosedRecord,
  shares: readonly VehicleShare[],
): Promise<OpenedPosition[]> {
  const numbers = await nextInvestmentNumbers(tx, shares.length);
  const company = await companyOf(tx, opportunity);
  const opened: OpenedPosition[] = [];
  for (const [i, { vehicle, amount }] of shares.entries()) {
    const investmentNumber = numbers[i];
    if (investmentNumber === undefined) throw notWritten('an investment number');
    const investment = (
      await tx
        .insert(schema.investment)
        .values({
          investmentNumber,
          vehicleId: vehicle.id,
          portfolioCompanyId: company.id,
          sponsorFundId: opportunity.sponsorFundId,
          sponsorId: opportunity.sponsorId,
          dealType: opportunity.dealType,
          entryDate: closing.closeDate,
          exitDate: null,
          isActive: true,
          currency: closing.currency,
        })
        .returning()
    )[0];
    if (investment === undefined) throw notWritten('the investment');
    const wallsCarried = await carryWalls(tx, opportunity.id, investment.id);
    const portfolioCompanyCreated = company.created && i === 0;
    await audit({
      action: 'investment.create',
      entity: 'core.investment',
      entityId: investment.id,
      details: {
        investmentNumber,
        opportunityId: opportunity.id,
        closingId: closing.id,
        vehicleId: vehicle.id,
        amount,
        portfolioCompanyId: company.id,
        portfolioCompanyCreated,
        sponsorId: opportunity.sponsorId,
        sponsorFundId: opportunity.sponsorFundId,
        dealType: opportunity.dealType,
        entryDate: closing.closeDate,
        wallsCarried,
      },
    });
    opened.push({
      investmentId: investment.id,
      investmentNumber,
      portfolioCompanyId: company.id,
      portfolioCompanyCreated,
      vehicleId: vehicle.id,
      amount,
      commitmentId: null,
    });
  }
  return opened;
}

/** The commitments of a deal into a fund, each with its position. The gate has named the fund. */
async function openCommitments(
  tx: Tx,
  audit: AuditWriter,
  opportunity: LockedOpportunity,
  closing: ClosedRecord,
  shares: readonly VehicleShare[],
): Promise<OpenedPosition[]> {
  const { sponsorFundId } = opportunity;
  if (sponsorFundId === null) throw notWritten('a commitment to a fund nobody named');
  const from = { opportunityId: opportunity.id, closingId: closing.id };
  const committed: { id: string; amount: string }[] = [];
  for (const { vehicle, amount } of shares) {
    const row = (
      await tx
        .insert(schema.commitment)
        .values({
          vehicleId: vehicle.id,
          sponsorFundId,
          clientId: null,
          amount,
          currency: closing.currency,
          commitmentDate: closing.closeDate,
        })
        .returning()
        .catch((error: unknown) => {
          // One the caller may not read, or one written since the gate was read.
          if (isUniqueViolation(error))
            throw new ProblemError(
              409,
              'conflict',
              `The commitment of ${vehicle.name} to this fund could not be recorded: one is on record already. Someone who may read every record of the vehicle can raise its amount.`,
            );
          throw error;
        })
    )[0];
    if (row === undefined) throw notWritten('the commitment');
    committed.push({ id: row.id, amount });
    await audit({
      action: 'commitment.create',
      entity: 'core.commitment',
      entityId: row.id,
      details: {
        vehicleId: vehicle.id,
        sponsorFundId,
        clientId: null,
        amount,
        currency: closing.currency,
        commitmentDate: closing.closeDate,
        ...from,
      },
    });
  }
  const positions = await openCommitmentPositions(
    tx,
    audit,
    committed.map(({ id }) => ({
      commitmentId: id,
      entryDate: closing.closeDate,
      details: from,
    })),
  );
  for (const { investmentId } of positions) await carryWalls(tx, opportunity.id, investmentId);
  return positions.map((position, i) => ({
    investmentId: position.investmentId,
    investmentNumber: position.investmentNumber,
    portfolioCompanyId: position.portfolioCompanyId,
    portfolioCompanyCreated: position.portfolioCompanyCreated,
    vehicleId: position.vehicleId,
    amount: committed[i]?.amount ?? '0.00',
    commitmentId: position.commitmentId,
  }));
}
