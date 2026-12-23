import { randomUUID } from 'node:crypto';
import { inArray, sql } from 'drizzle-orm';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { FUND_COMMITMENT_DEAL_TYPE } from '@pb/workflows';
import { inChunks, updateEach } from '../common/batch.js';
import { ProblemError } from '../common/problem.js';
import type { AuditEntry, AuditWriter } from '../db/db.service.js';
import { nextInvestmentNumbers } from './investment-number.js';

/*
 * The position of a pooled commitment (docs/03 section 2, docs/18 section 4, decision 0027: D3).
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
 * Its callers are the conversion of a fund commitment deal, the book when a team takes in what it
 * committed (apps/api/src/book, decision 0041) and the test helpers that build a fund position. The
 * conversion carries any wall of the deal to the position, as it does for every deal.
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

/** A commitment to give its position, with what its caller already knows of the position. */
export interface PositionToOpen {
  commitmentId: string;
  entryDate: string;
  /** Whether anyone stated that date (core.investment.entry_date_basis); 'stated' when left out. */
  entryDateBasis?: string;
  investmentId?: string;
  /** The team's own number; one is given when there is none. */
  investmentNumber?: string | null;
  /** Said in both audit events beside the position: the file and the row it came from. */
  details?: Record<string, unknown>;
}

const broken = (what: string): ProblemError =>
  new ProblemError(500, 'internal', `commitment position: ${what}`);

/** One commitment's position. */
export async function openCommitmentPosition(
  tx: Tx,
  audit: (entry: AuditEntry) => Promise<void>,
  commitment: { id: string },
  entryDate: string,
): Promise<CommitmentPosition> {
  const oneByOne: AuditWriter = async (entry) => {
    for (const event of 'action' in entry ? [entry] : entry) await audit(event);
  };
  const [opened] = await openCommitmentPositions(tx, oneByOne, [
    { commitmentId: commitment.id, entryDate },
  ]);
  if (opened === undefined) throw broken('the position was not written');
  return opened;
}

/** The positions of many commitments, each opened as above, in the order they are given. */
export async function openCommitmentPositions(
  tx: Tx,
  audit: AuditWriter,
  items: readonly PositionToOpen[],
): Promise<CommitmentPosition[]> {
  if (items.length === 0) return [];
  // Read again under a lock: the checks are made on the record as it is, not as the caller held it.
  const c = schema.commitment;
  const commitments = new Map(
    (
      await tx
        .select()
        .from(c)
        .where(
          inArray(
            c.id,
            items.map((item) => item.commitmentId),
          ),
        )
        .for('update')
    ).map((row) => [row.id, row]),
  );
  const held = items.map((item) => {
    const row = commitments.get(item.commitmentId);
    if (row === undefined) throw new ProblemError(404, 'not-found', 'commitment not found');
    if (row.clientId !== null)
      throw new ProblemError(
        422,
        'workflow-precondition',
        'a client-directed commitment holds no position: only a pooled commitment carries a mark',
      );
    if (row.positionId !== null)
      throw new ProblemError(409, 'conflict', 'the commitment already has a position');
    return { item, row };
  });

  const f = schema.sponsorFund;
  const funds = new Map(
    (
      await tx
        .select({
          id: f.id,
          sponsorId: f.sponsorId,
          name: f.name,
          canonicalName: f.canonicalName,
        })
        .from(f)
        .where(inArray(f.id, [...new Set(held.map(({ row }) => row.sponsorFundId))]))
    ).map((fund) => [fund.id, fund]),
  );
  const standIns = await companiesFor(tx, [...funds.values()]);

  const numbers = await nextInvestmentNumbers(
    tx,
    items.filter((item) => (item.investmentNumber ?? null) === null).length,
    new Set(items.flatMap((item) => item.investmentNumber ?? [])),
  );
  const opened = held.map(({ item, row }) => {
    const fund = funds.get(row.sponsorFundId);
    const portfolioCompanyId = standIns.companies.get(fund?.canonicalName ?? '');
    if (fund === undefined || portfolioCompanyId === undefined)
      throw broken('the fund is not on record');
    const investmentNumber = item.investmentNumber ?? numbers.shift();
    if (investmentNumber === undefined) throw broken('no investment number was given');
    const position: CommitmentPosition = {
      commitmentId: row.id,
      investmentId: item.investmentId ?? randomUUID(),
      investmentNumber,
      portfolioCompanyId,
      // Said once, on the first commitment to the fund: the others find the company there.
      portfolioCompanyCreated: standIns.written.delete(portfolioCompanyId),
      vehicleId: row.vehicleId,
      sponsorFundId: fund.id,
      entryDate: item.entryDate,
    };
    return { item, row, fund, position };
  });
  for (const batch of inChunks(opened))
    await tx.insert(schema.investment).values(
      batch.map(({ item, row, fund, position }) => ({
        id: position.investmentId,
        investmentNumber: position.investmentNumber,
        vehicleId: row.vehicleId,
        portfolioCompanyId: position.portfolioCompanyId,
        sponsorFundId: fund.id,
        sponsorId: fund.sponsorId,
        dealType: FUND_COMMITMENT_DEAL_TYPE,
        entryDate: item.entryDate,
        ...(item.entryDateBasis === undefined ? {} : { entryDateBasis: item.entryDateBasis }),
        exitDate: null,
        isActive: true,
        currency: row.currency,
      })),
    );
  const linked = await updateEach(
    tx,
    (list) => sql`
      update core.commitment c
         set position_id = x.position
        from jsonb_to_recordset(${list}) as x(id uuid, position uuid)
       where c.id = x.id
      returning c.id`,
    opened.map(({ position }) => ({ id: position.commitmentId, position: position.investmentId })),
  );
  if (linked !== opened.length) throw broken('a commitment was not given its position');

  await audit(
    opened.flatMap(({ item, row, fund, position }): AuditEntry[] => [
      {
        action: 'investment.create',
        entity: 'core.investment',
        entityId: position.investmentId,
        details: {
          investmentNumber: position.investmentNumber,
          commitmentId: row.id,
          vehicleId: row.vehicleId,
          portfolioCompanyId: position.portfolioCompanyId,
          portfolioCompanyCreated: position.portfolioCompanyCreated,
          sponsorId: fund.sponsorId,
          sponsorFundId: fund.id,
          dealType: FUND_COMMITMENT_DEAL_TYPE,
          entryDate: position.entryDate,
          currency: row.currency,
          ...item.details,
        },
      },
      {
        action: 'commitment.link_position',
        entity: 'core.commitment',
        entityId: row.id,
        details: {
          positionId: position.investmentId,
          investmentNumber: position.investmentNumber,
          ...item.details,
        },
      },
    ]),
  );
  return opened.map(({ position }) => position);
}

export interface StandIns {
  /** The company that stands for each fund, by the fund's canonical name. */
  companies: Map<string, string>;
  /** The ones written here. */
  written: Set<string>;
}

/** The company that stands for each fund: the one on record under the fund's name, else one written here. */
export async function companiesFor(
  tx: Tx,
  funds: readonly { name: string; canonicalName: string }[],
): Promise<StandIns> {
  const pc = schema.portfolioCompany;
  const found = await tx
    .select({ id: pc.id, canonicalName: pc.canonicalName })
    .from(pc)
    .where(
      inArray(
        pc.canonicalName,
        funds.map((fund) => fund.canonicalName),
      ),
    );
  const companies = new Map(found.map(({ id, canonicalName }) => [canonicalName, id]));
  const written = new Set<string>();
  for (const batch of inChunks(funds.filter((fund) => !companies.has(fund.canonicalName)))) {
    const rows = batch.map(({ name, canonicalName }) => ({
      id: randomUUID(),
      name,
      canonicalName,
      sector: null,
      geography: null,
      description: FUND_STAND_IN_DESCRIPTION,
    }));
    await tx.insert(pc).values(rows);
    for (const { id, canonicalName } of rows) {
      companies.set(canonicalName, id);
      written.add(id);
    }
  }
  return { companies, written };
}
