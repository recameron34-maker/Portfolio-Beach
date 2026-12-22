import { registeredStatistic, statisticLabel } from '@pb/contracts';
import type { RegisteredStatistic, StatisticPosition } from '@pb/contracts';
import { inArray } from 'drizzle-orm';
import { asSystemActor, schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { NoteRefusedError, packageStatisticCiter } from '@pb/report-engine';
import type {
  ContentFile,
  ContentStatistic,
  PackageStatisticCiter,
  ReportTemplateFile,
} from '@pb/report-engine';
import { citedStatisticRefusals, statisticCiter } from '@pb/workflows';
import type { RegisterStatistic } from '@pb/workflows';
import { noteRefusalProblem } from '../disclosures/library.js';
import { loadPositionRecords } from '../portfolio/loaders.js';
import { isEntryDateKnown } from '../portfolio/metrics.js';

const { approvedStatistic: register } = schema;

/**
 * The approved statistics register as a report reads it (decision 0031, As built: Group E,
 * decision 2), in the caller's own transaction: investor relations, who generate a package, and
 * approvers, who approve it, read every row (migration 0037). Which statistic a report cites
 * and when it is refused is the register's one rule (@pb/workflows), which the static preview
 * runs too.
 */
/** A position as the register's rules read it, with what tells whether its entry date is known. */
interface RegisterPosition extends StatisticPosition {
  id: string;
  entryDateBasis: string;
  exitDate: string | null;
}

/**
 * The positions the register's rules read, each with whether a wall covers it. The system reads
 * them, so every proposer counts the same positions whatever walls they are on; a rule counts
 * only the positions on no wall, so a value shows nothing of a walled one (SEC-5.3). A wall on a
 * position's sponsor is a wall on the position (decision 0031, "Amended: D17"), the pair that
 * pb.client_position_counts asks.
 */
const statisticPositions = (tx: Tx): Promise<RegisterPosition[]> =>
  asSystemActor(tx, async (system) => {
    const walls = await system
      .select({ entity: schema.walledRecord.entity, id: schema.walledRecord.entityId })
      .from(schema.walledRecord)
      .where(inArray(schema.walledRecord.entity, ['investment', 'sponsor']));
    const walledPositions = new Set(
      walls.filter((w) => w.entity === 'investment').map((w) => w.id),
    );
    const walledSponsors = new Set(walls.filter((w) => w.entity === 'sponsor').map((w) => w.id));
    const positions = await system
      .select({
        id: schema.investment.id,
        sponsorId: schema.investment.sponsorId,
        dealType: schema.investment.dealType,
        entryDate: schema.investment.entryDate,
        entryDateBasis: schema.investment.entryDateBasis,
        exitDate: schema.investment.exitDate,
      })
      .from(schema.investment);
    return positions.map(({ sponsorId, ...p }) => ({
      ...p,
      walled: walledPositions.has(p.id) || walledSponsors.has(sponsorId),
    }));
  });

/**
 * A statistic at its as-of date, and what it would be had every position that may have been
 * bought by then been bought: one nobody says when it was bought is on record only from the first
 * day anything is known of it (docs/08 rule 18.8). Where the two differ nobody can state it.
 */
export async function countStatistic(
  tx: Tx,
  entry: RegisteredStatistic,
  asOf: string,
  today: string,
): Promise<{ count: string; most: string }> {
  const positions = await statisticPositions(tx);
  const later = positions.filter((p) => p.entryDate > asOf && p.entryDateBasis !== 'stated');
  const recordOf = await asSystemActor(tx, (system) =>
    loadPositionRecords(
      system,
      later.map((p) => p.id),
    ),
  );
  const undated = new Set(
    later.filter(
      (p) => !isEntryDateKnown({ ...p, ...recordOf(p.id), isActive: p.exitDate === null }, today),
    ),
  );
  return {
    count: entry.valueAt(positions, asOf),
    most: entry.valueAt(
      positions.map((p) => (undated.has(p) ? { ...p, entryDate: asOf } : p)),
      asOf,
    ),
  };
}

/**
 * Every statistic of the register, each Approved one with the rule counted again at its own
 * as-of date over the positions as they stand (finding 6), so a figure the books no longer give
 * is never cited, approved or released.
 */
async function registerRows(tx: Tx): Promise<RegisterStatistic[]> {
  const rows = await tx
    .select({
      id: register.id,
      name: register.name,
      value: register.value,
      unit: register.unit,
      asOf: register.asOf,
      expiresAt: register.expiresAt,
      state: register.state,
    })
    .from(register);
  if (!rows.some((r) => r.state === 'Approved')) return rows;
  const positions = await statisticPositions(tx);
  return rows.map((r) => {
    const entry = r.state === 'Approved' ? registeredStatistic(r.name) : null;
    return entry === null ? r : { ...r, recounted: entry.valueAt(positions, r.asOf) };
  });
}

/** The register as a package's generation reads it on the clock's day, for the files it records. */
export async function registerCiter(
  tx: Tx,
  today: string,
  templates: ReportTemplateFile,
  basis: 'gross' | 'net' | null,
  files: readonly ContentFile[],
): Promise<PackageStatisticCiter> {
  const cite = statisticCiter(await registerRows(tx), today, statisticLabel);
  return packageStatisticCiter(cite, templates, basis, files);
}

/**
 * A package's statistics judged again at its approval and at its release (finding 7), on the
 * clock's day: one withdrawn, expired or no longer the rule's figure since it was cited refuses
 * the command by name (422), and nothing of it is written. Content stored before version 5 cites none.
 */
export async function confirmCitedStatistics(
  tx: Tx,
  cited: readonly ContentStatistic[],
  today: string,
): Promise<void> {
  if (cited.length === 0) return;
  const refused = citedStatisticRefusals(cited, await registerRows(tx), today, statisticLabel);
  if (refused.length > 0) throw noteRefusalProblem(new NoteRefusedError(refused));
}
