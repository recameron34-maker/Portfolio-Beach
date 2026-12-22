import type { DealPapersConfig, ReportTemplates } from '@pb/contracts';
import { paperLook } from '@pb/report-engine';
import type { BrandColors, PaperLook } from '@pb/report-engine';

/** The papers of a deal as config sets them (config/deal_papers.json), with the look they take. */
export interface DealPapersSet {
  config: DealPapersConfig;
  look: PaperLook;
}

/** The papers with the look of the newest of the report templates they name (rule 9: none stops the process). */
export const dealPapersSet = (
  config: DealPapersConfig,
  templates: ReportTemplates,
  brand: BrandColors,
): DealPapersSet => ({ config, look: paperLook(templates, config.look, brand) });
