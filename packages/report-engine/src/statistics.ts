import type { ContentFile, ContentStatistic, PackageStatisticCiter } from './content.js';
import { packageTemplatesOf } from './render.js';
import { statisticsOf } from './template.js';
import type { ReportTemplateFile } from './template.js';

/*
 * What a package asks of the approved statistics register (decision 0031, As built: Group E,
 * decisions 2 and 4): each statistic the files it becomes cite, by the statistic tokens of
 * their templates, cited at its period end. Which statistic of the register that is, and the
 * sentence when there is none or it has expired, is the register's own rule (citeStatistic of
 * @pb/workflows), handed in as a function, so the API and the static preview cite alike. Pure.
 */

/** The register: the statistic of a name a report cites for a period end, or the sentence saying why it cannot. */
export type RegisterCiter = (name: string, day: string) => ContentStatistic | { refused: string };

/**
 * The statistics the files of a package of a basis cite, by name, each once, in the order they
 * are made: the files its client's spec gives it, as generation records them (`packageFilesFor`,
 * S25 decision 7).
 */
export function packageStatisticNames(
  templates: ReportTemplateFile,
  basis: 'gross' | 'net' | null,
  files: readonly ContentFile[],
): string[] {
  const named = packageTemplatesOf(templates, { files }, basis);
  return [...new Set(named.flatMap((t) => statisticsOf(t)))];
}

/** The register as a package's generation reads it (ContentSettings.statistics), for the files it becomes. */
export function packageStatisticCiter(
  cite: RegisterCiter,
  templates: ReportTemplateFile,
  basis: 'gross' | 'net' | null,
  files: readonly ContentFile[],
): PackageStatisticCiter {
  const names = packageStatisticNames(templates, basis, files);
  return (periodEnd) => {
    const statistics: ContentStatistic[] = [];
    const refused: string[] = [];
    for (const name of names) {
      const cited = cite(name, periodEnd);
      if ('refused' in cited) refused.push(cited.refused);
      else statistics.push(cited);
    }
    return { statistics, refused };
  };
}
