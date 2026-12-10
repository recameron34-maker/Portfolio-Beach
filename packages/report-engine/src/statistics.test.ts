import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ContentStatistic } from './content.js';
import { packageStatisticCiter, packageStatisticNames } from './statistics.js';
import type { RegisterCiter } from './statistics.js';
import type { ReportTemplateFile } from './template.js';

/*
 * The approved statistics a package cites (decision 0031, As built: Group E, decisions 2 and 4):
 * the statistic tokens of the files it becomes, each cited from the register at its period end.
 * Which statistic of the register that is, and the sentence when there is none, is the
 * register's own rule (citeStatistic of @pb/workflows), handed in as a function. Fictional figures.
 */

const SHIPPED = JSON.parse(
  readFileSync(new URL('../../../config/report_templates.json', import.meta.url), 'utf8'),
) as ReportTemplateFile;
/** The shipped file with only the first version of the document, which cites no statistic. */
const BEFORE: ReportTemplateFile = {
  ...SHIPPED,
  templates: SHIPPED.templates.filter(
    (t) => t.code !== 'vehicle_quarterly_document' || t.version === 1,
  ),
};

const STATISTIC: ContentStatistic = {
  id: '5a000000-0000-4000-8000-000000000001',
  name: 'co_investments_completed',
  value: '14',
  unit: 'count',
  asOf: '2025-03-31',
  expiresAt: '2030-06-30',
};

describe('the statistics a package cites', () => {
  it('are the statistic tokens of the files a package of its basis becomes', () => {
    expect(packageStatisticNames(SHIPPED, 'gross')).toEqual(['co_investments_completed']);
    // A net package has no file, so it cites no statistic.
    expect(packageStatisticNames(SHIPPED, 'net')).toEqual([]);
    expect(packageStatisticNames(SHIPPED, null)).toEqual([]);
    expect(packageStatisticNames(BEFORE, 'gross')).toEqual([]);
  });

  it('cites each once, at the period end, as the register cites it', () => {
    const asked: [string, string][] = [];
    const cite: RegisterCiter = (name, day) => {
      asked.push([name, day]);
      return STATISTIC;
    };
    expect(packageStatisticCiter(cite, SHIPPED, 'gross')('2025-06-30')).toEqual({
      statistics: [STATISTIC],
      refused: [],
    });
    expect(asked).toEqual([['co_investments_completed', '2025-06-30']]);
  });

  it('gathers the sentence of each it cannot cite, and cites nothing in its place', () => {
    const sentence = 'Co-investments completed: no Approved statistic.';
    expect(
      packageStatisticCiter(() => ({ refused: sentence }), SHIPPED, 'gross')('2025-06-30'),
    ).toEqual({ statistics: [], refused: [sentence] });
    // A package whose files cite none never reads the register.
    const unread: RegisterCiter = () => {
      throw new Error('the register was read');
    };
    expect(packageStatisticCiter(unread, SHIPPED, 'net')('2025-06-30')).toEqual({
      statistics: [],
      refused: [],
    });
    expect(packageStatisticCiter(unread, BEFORE, 'gross')('2025-06-30')).toEqual({
      statistics: [],
      refused: [],
    });
  });
});
