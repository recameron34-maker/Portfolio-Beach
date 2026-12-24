import { and, eq, ne } from 'drizzle-orm';
import { schema } from '@pb/db';
import { inChunks } from '../common/batch.js';
import { openCommitmentPositions } from '../portfolio/commitment-position.js';
import { nextInvestmentNumbers } from '../portfolio/investment-number.js';
import type { Commitment, Entity, Position, Text } from './model.js';
import { asNew, notWritten } from './work.js';
import type { ApprovedRow, NewRecord, Work } from './work.js';
import { columnsOf, patchOf, sure } from './write-parties.js';
import type { To } from './write-parties.js';

/*
 * What the vehicles hold and what they committed to funds, written once each (work.ts). A pooled
 * commitment gets the position that carries its value in the same step (docs/03 section 2), and
 * every position its number: the team's own, else the next one free.
 */

const INVESTMENT: To<typeof schema.investment> = {
  investmentNumber: (v) => ({ investmentNumber: sure(v) }),
  company: (_v, points) => (points === null ? {} : { portfolioCompanyId: points.id }),
  vehicle: (_v, points) => (points === null ? {} : { vehicleId: points.id }),
  sponsor: (_v, points) => (points === null ? {} : { sponsorId: points.id }),
  fund: (_v, points) => ({ sponsorFundId: points?.id ?? null }),
  dealType: (v) => ({ dealType: sure(v) }),
  currency: (v) => ({ currency: sure(v) }),
  entryDate: (v) => ({ entryDate: sure(v) }),
  entryDateBasis: (v) => ({ entryDateBasis: sure(v) }),
  exitDate: (v) => ({ exitDate: v }),
};
const COMMITMENT: To<typeof schema.commitment> = {
  committed: (v) => ({ amount: sure(v) }),
  currency: (v) => ({ currency: sure(v) }),
  commitmentDate: (v) => ({ commitmentDate: sure(v) }),
  dateBasis: (v) => ({ dateBasis: sure(v) }),
};

/** The same of a position and a commitment (write-parties.ts). */
export const POSITION_FACTS = { 'core.investment': INVESTMENT, 'core.commitment': COMMITMENT };

/** A position is held until the day it ends, as every page counts it (portfolio/metrics.ts). */
const isHeld = (exitDate: Text, today: string): boolean => exitDate === null || exitDate > today;

/** What a record holds once this approval is written. */
export const afterwards = (work: Work, entity: Entity, field: string): Text => {
  const fact = work.changed.get(entity)?.find(({ write }) => write.field === field);
  return fact === undefined ? (entity.facts[field] ?? null) : fact.write.after;
};

export async function writePositions(work: Work): Promise<void> {
  await writeCommitments(work);
  const opened = work.newOf('investment');
  const carriers = positionsToOpen(work);
  await giveNumbers(work, opened, carriers);
  await openInvestments(work, opened);
  await openCommitmentPositions(
    work.approval.tx,
    work.audit,
    carriers.map(({ entity, row }) => ({
      commitmentId: entity.id,
      entryDate: sure(afterwards(work, entity, 'commitmentDate')),
      entryDateBasis: sure(afterwards(work, entity, 'dateBasis')),
      ...(entity.position === null ? {} : { investmentId: entity.position.id }),
      investmentNumber: entity.position?.facts.investmentNumber ?? null,
      details: work.source(row),
    })),
  );
  await changeInvestments(work);
}

async function writeCommitments(work: Work): Promise<void> {
  const { tx, currency } = work.approval;
  const c = schema.commitment;
  const opened = work.newOf('commitment');
  for (const batch of inChunks(opened))
    await tx.insert(c).values(
      batch.map(({ entity }) => ({
        currency,
        amount: '0',
        commitmentDate: '',
        ...columnsOf(COMMITMENT, entity.facts),
        id: entity.id,
        vehicleId: entity.vehicle.id,
        sponsorFundId: entity.fund.id,
        clientId: entity.client?.id ?? null,
      })),
    );
  for (const { entity, row } of opened)
    work.event('commitment.create', 'core.commitment', entity.id, row, {
      ...asNew(entity.facts),
      vehicleId: entity.vehicle.id,
      sponsorFundId: entity.fund.id,
      clientId: entity.client?.id ?? null,
      currency: entity.facts.currency ?? currency,
    });
  for (const { entity, facts } of work.changesOf('commitment')) {
    const written = await tx
      .update(c)
      .set(patchOf(COMMITMENT, facts))
      .where(eq(c.id, entity.id))
      .returning();
    if (written.length !== 1) throw notWritten('A fund commitment');
    work.changeEvents('commitment.update', 'core.commitment', entity.id, facts);
  }
}

/**
 * The commitments that get their position now: every new pooled one, and one on record without a
 * position that a row gives a value or a number to.
 */
function positionsToOpen(work: Work): NewRecord<Commitment>[] {
  const out = new Map<Commitment, ApprovedRow>();
  for (const { entity, row } of work.newOf('commitment'))
    if (entity.client === null) out.set(entity, row);
  for (const row of work.approval.rows)
    for (const write of row.writes) {
      const about =
        write.what === 'value' ? write.holder : write.what === 'fact' ? write.entity : null;
      const position =
        about?.kind === 'commitment' && write.what === 'value'
          ? about.position
          : about?.kind === 'investment'
            ? about
            : null;
      const commitment = position?.commitment ?? null;
      if (position?.onRecord === false && commitment !== null && !out.has(commitment))
        out.set(commitment, row);
    }
  return [...out].map(([entity, row]) => ({ entity, row }));
}

/** A number for every position that has none, none of them one that this approval gives by name. */
async function giveNumbers(
  work: Work,
  opened: readonly NewRecord<Position>[],
  carriers: readonly NewRecord<Commitment>[],
): Promise<void> {
  const taken = new Set<string>();
  const without: Position[] = [];
  for (const position of [
    ...opened.map(({ entity }) => entity),
    ...carriers.flatMap(({ entity }) => entity.position ?? []),
  ]) {
    const number = position.facts.investmentNumber ?? null;
    if (number === null) without.push(position);
    else taken.add(number);
  }
  for (const { facts } of work.changesOf('investment'))
    for (const { write } of facts)
      if (write.field === 'investmentNumber') taken.add(sure(write.after));
  const numbers = await nextInvestmentNumbers(work.approval.tx, without.length, taken);
  without.forEach((position, i) => {
    position.number = position.facts.investmentNumber = numbers[i] ?? null;
  });
}

async function openInvestments(work: Work, opened: readonly NewRecord<Position>[]): Promise<void> {
  const { tx, currency, today } = work.approval;
  const pointers = ({ vehicle, company, fund, sponsor }: Position) => {
    if (sponsor === null) throw new Error('a new investment was left without a sponsor');
    return {
      vehicleId: vehicle.id,
      portfolioCompanyId: company.id,
      sponsorFundId: fund?.id ?? null,
      sponsorId: sponsor.id,
    };
  };
  for (const batch of inChunks(opened))
    await tx.insert(schema.investment).values(
      batch.map(({ entity }) => ({
        currency,
        investmentNumber: '',
        dealType: '',
        entryDate: '',
        ...columnsOf(INVESTMENT, entity.facts),
        ...pointers(entity),
        id: entity.id,
        isActive: isHeld(entity.facts.exitDate ?? null, today),
      })),
    );
  for (const { entity, row } of opened)
    work.event('investment.create', 'core.investment', entity.id, row, {
      ...asNew(entity.facts),
      ...pointers(entity),
      currency: entity.facts.currency ?? currency,
    });
}

async function changeInvestments(work: Work): Promise<void> {
  const { tx, today } = work.approval;
  const i = schema.investment;
  for (const { entity, facts } of work.changesOf('investment')) {
    const patch = patchOf<typeof i>(INVESTMENT, facts);
    const ends = facts.find(({ write }) => write.field === 'exitDate');
    if (ends !== undefined) patch.isActive = isHeld(ends.write.after, today);
    const written = await tx.update(i).set(patch).where(eq(i.id, entity.id)).returning();
    if (written.length !== 1) throw notWritten('An investment');
    work.changeEvents('investment.update', 'core.investment', entity.id, facts);
    const moved = facts.find(({ write }) => write.field === 'vehicle');
    if (moved !== undefined) await moveNotices(work, entity, moved.row);
  }
}

/** A capital notice names the vehicle beside the investment: it moves with the investment, or the two would disagree. */
async function moveNotices(work: Work, position: Position, row: ApprovedRow): Promise<void> {
  const n = schema.capitalNotice;
  const to = work.changed.get(position)?.find(({ write }) => write.field === 'vehicle');
  const vehicle = to?.write.points ?? null;
  if (to === undefined || vehicle === null) return;
  const moved = await work.approval.tx
    .update(n)
    .set({ vehicleId: vehicle.id })
    .where(and(eq(n.investmentId, position.id), ne(n.vehicleId, vehicle.id)))
    .returning();
  for (const { id } of moved)
    work.event('capital_notice.update', 'mon.capital_notice', id, row, {
      vehicle: { before: to.write.before, after: to.write.after },
      investmentId: position.id,
    });
}
