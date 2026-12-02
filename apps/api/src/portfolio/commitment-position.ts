import { eq } from 'drizzle-orm';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { FUND_COMMITMENT_DEAL_TYPE } from '@pb/workflows';
import { ProblemError } from '../common/problem.js';
import type { AuditEntry } from '../db/db.service.js';
import { nextInvestmentNumber } from './investment-number.js';

/*
 * The position of a pooled commitment (docs/03 section 2, docs/18 section 15, decision 0027: D3).
 * A commitment to an outside fund carries its mark as a position: a core.investment of
 * deal_type.primary_fund on the commitment's vehicle and fund, valued like every position. This
 * is the one place that opens it. It has no state of its own: the position is written, the
 * commitment names it, and both events are audited, in the caller's transaction.
 *
 * A fund position still needs a company (the column is not null), so one company stands for the
 * fund: named as the fund, keyed by the fund's own canonical name, with no sector and no
 * geography. It is written once per fund and found again for every later commitment to that fund.
 *
 * Refused: a client-directed commitment (a client's separate account holds no pooled mark) and a
 * commitment that already names a position. The database refuses both again
 * (core.commitment_position_guard and the unique position, migration 0025).
 *
 * No route calls this. Its callers are the conversion of a fund commitment deal and the test
 * helpers that build a fund position, so a commitment already on record gains no position here.
 * The caller carries any wall of the deal to the position, as the conversion does for every deal.
 */

/** The description every stand-in company carries; readers know a fund position by its deal type, not by this text. */
export const FUND_STAND_IN_DESCRIPTION = 'Stands for the fund in a fund commitment.';

/** The deal type of a fund position: named once, in @pb/workflows, and passed on to this module's readers. */
export { FUND_COMMITMENT_DEAL_TYPE };

export interface CommitmentPosition {
  commitmentId: string;
  investmentId: string;
  investmentNumber: string;
  portfolioCompanyId: string;
  /** True when the company that stands for the fund was written by this call. */
  portfolioCompanyCreated: boolean;
  vehicleId: string;
  sponsorFundId: string;
  entryDate: string;
}

export async function openCommitmentPosition(
  tx: Tx,
  audit: (entry: AuditEntry) => Promise<void>,
  commitment: { id: string },
  entryDate: string,
): Promise<CommitmentPosition> {
  // Read again under a lock: the checks are made on the record as it is, not as the caller held it.
  const row = (
    await tx
      .select()
      .from(schema.commitment)
      .where(eq(schema.commitment.id, commitment.id))
      .for('update')
  )[0];
  if (row === undefined) throw new ProblemError(404, 'not-found', 'commitment not found');
  if (row.clientId !== null)
    throw new ProblemError(
      422,
      'workflow-precondition',
      'a client-directed commitment holds no position: only a pooled commitment carries a mark',
    );
  if (row.positionId !== null)
    throw new ProblemError(409, 'conflict', 'the commitment already has a position');

  const fund = (
    await tx
      .select({
        id: schema.sponsorFund.id,
        sponsorId: schema.sponsorFund.sponsorId,
        name: schema.sponsorFund.name,
        canonicalName: schema.sponsorFund.canonicalName,
      })
      .from(schema.sponsorFund)
      .where(eq(schema.sponsorFund.id, row.sponsorFundId))
      .limit(1)
  )[0];
  if (fund === undefined)
    throw new ProblemError(500, 'internal', 'commitment position: the fund is not on record');

  let portfolioCompanyId: string;
  let portfolioCompanyCreated = false;
  const onRecord = (
    await tx
      .select({ id: schema.portfolioCompany.id })
      .from(schema.portfolioCompany)
      .where(eq(schema.portfolioCompany.canonicalName, fund.canonicalName))
      .limit(1)
  )[0];
  if (onRecord !== undefined) {
    portfolioCompanyId = onRecord.id;
  } else {
    const created = (
      await tx
        .insert(schema.portfolioCompany)
        .values({
          name: fund.name,
          canonicalName: fund.canonicalName,
          sector: null,
          geography: null,
          description: FUND_STAND_IN_DESCRIPTION,
        })
        .returning()
    )[0];
    if (created === undefined)
      throw new ProblemError(
        500,
        'internal',
        'commitment position: the company that stands for the fund was not written',
      );
    portfolioCompanyId = created.id;
    portfolioCompanyCreated = true;
  }

  const investmentNumber = await nextInvestmentNumber(tx);
  const investment = (
    await tx
      .insert(schema.investment)
      .values({
        investmentNumber,
        vehicleId: row.vehicleId,
        portfolioCompanyId,
        sponsorFundId: fund.id,
        sponsorId: fund.sponsorId,
        dealType: FUND_COMMITMENT_DEAL_TYPE,
        entryDate,
        exitDate: null,
        isActive: true,
        currency: row.currency,
      })
      .returning()
  )[0];
  if (investment === undefined)
    throw new ProblemError(500, 'internal', 'commitment position: the position was not written');

  const linked = await tx
    .update(schema.commitment)
    .set({ positionId: investment.id })
    .where(eq(schema.commitment.id, row.id))
    .returning();
  if (linked.length !== 1)
    throw new ProblemError(
      500,
      'internal',
      'commitment position: the commitment was not given its position',
    );

  await audit({
    action: 'investment.create',
    entity: 'core.investment',
    entityId: investment.id,
    details: {
      investmentNumber,
      commitmentId: row.id,
      vehicleId: row.vehicleId,
      portfolioCompanyId,
      portfolioCompanyCreated,
      sponsorId: fund.sponsorId,
      sponsorFundId: fund.id,
      dealType: FUND_COMMITMENT_DEAL_TYPE,
      entryDate,
      currency: row.currency,
    },
  });
  await audit({
    action: 'commitment.link_position',
    entity: 'core.commitment',
    entityId: row.id,
    details: { positionId: investment.id, investmentNumber },
  });

  return {
    commitmentId: row.id,
    investmentId: investment.id,
    investmentNumber,
    portfolioCompanyId,
    portfolioCompanyCreated,
    vehicleId: row.vehicleId,
    sponsorFundId: fund.id,
    entryDate,
  };
}
