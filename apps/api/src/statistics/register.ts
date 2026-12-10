import { statisticLabel } from '@pb/contracts';
import { schema } from '@pb/db';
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

const { approvedStatistic: register } = schema;

/**
 * The approved statistics register as a report reads it (decision 0031, As built: Group E,
 * decision 2), in the caller's own transaction: investor relations, who generate a package, and
 * approvers, who approve it, read every row (migration 0037). Which statistic a report cites
 * and when it is refused is the register's one rule (@pb/workflows), which the static preview
 * runs too.
 */
async function registerRows(tx: Tx): Promise<RegisterStatistic[]> {
  return tx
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
 * A package's statistics judged again at its approval, on the clock's day: one withdrawn or
 * expired since it was cited refuses the approval by name (422), and nothing of the approval is
 * written. Content stored before version 5 cites none.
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
