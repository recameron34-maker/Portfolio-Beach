import { statisticLabel, statisticRegister } from '@pb/contracts';
import type { ApprovedStatistic } from '@pb/contracts';
import { packageStatisticCiter } from '@pb/report-engine';
import type { PackageStatisticCiter, ReportTemplateFile } from '@pb/report-engine';
import { citedStatisticRefusals, statisticCiter } from '@pb/workflows';
import type { CitedStatistic } from '@pb/workflows';
import type { Recordings } from '../fixtures.js';
import type { PreviewState } from '../state.js';
import type { SimContext } from './common.js';

/*
 * The approved statistics register (docs/18 section 21, decision 0031 D26), simulated the way
 * apps/api/src/statistics serves it, with the same rules from @pb/contracts and @pb/workflows:
 * the session starts from the register every reader's sign-in recorded (the statistic the seed
 * approves), and a package's generation and approval cite it by the register's one rule. The
 * clock's day is the recordings' as-of date, the API clock's today when the preview was built.
 */

export const STATISTICS_PATH = '/api/v1/approved-statistics';

/** The register as the build recorded it: every statistic any reader's read listed, each once. */
function seedStatistics(recordings: Recordings): Map<string, ApprovedStatistic> {
  const seeded = new Map<string, ApprovedStatistic>();
  for (const user of recordings.users)
    for (const statistic of recordings.read(user.externalId, STATISTICS_PATH, statisticRegister)
      ?.statistics ?? [])
      if (!seeded.has(statistic.id)) seeded.set(statistic.id, statistic);
  return seeded;
}

/** The session's register, seeded from the recordings on first use and again after a reset. */
export function ensureStatistics(
  state: PreviewState,
  recordings: Recordings,
): Map<string, ApprovedStatistic> {
  return (state.statistics ??= seedStatistics(recordings));
}

const registerOf = (ctx: SimContext): ApprovedStatistic[] => [
  ...ensureStatistics(ctx.state, ctx.recordings).values(),
];

/** The register as a package's generation reads it on the clock's day, for the files of its basis. */
export const sessionStatisticCiter = (
  ctx: SimContext,
  templates: ReportTemplateFile,
  basis: 'gross' | 'net' | null,
): PackageStatisticCiter =>
  packageStatisticCiter(
    statisticCiter(registerOf(ctx), ctx.recordings.asOf, statisticLabel),
    templates,
    basis,
  );

/**
 * A package's statistics judged again at its approval, as the API judges them: the sentence of
 * each one withdrawn or expired since it was cited, or none.
 */
export const sessionStatisticRefusals = (
  ctx: SimContext,
  cited: readonly CitedStatistic[],
): string[] => citedStatisticRefusals(cited, registerOf(ctx), ctx.recordings.asOf, statisticLabel);
