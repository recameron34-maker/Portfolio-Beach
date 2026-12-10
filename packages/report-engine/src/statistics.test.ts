import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ClientReportSpecs, ContentStatistic } from './content.js';
import { packageFilesFor } from './render.js';
import { packageStatisticCiter, packageStatisticNames } from './statistics.js';
import type { RegisterCiter } from './statistics.js';
import type { ReportTemplateFile } from './template.js';

/*
 * The approved statistics a package cites (decision 0031, As built: Group E, decisions 2 and 4):
 * the statistic tokens of the files it becomes, each cited from the register at its period end.
 * Which statistic of the register that is, and the sentence when there is none, is the
 * register's own rule (citeStatistic of @pb/workflows), handed in as a function. Fictional figures.
 */

const config = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../config/${name}`, import.meta.url), 'utf8'));
const SHIPPED = config('report_templates.json') as ReportTemplateFile;
const SPEC = config('client_reports.json') as ClientReportSpecs;
/** The shipped file with only the first version of the document, which cites no statistic. */
const BEFORE: ReportTemplateFile = {
  ...SHIPPED,
  templates: SHIPPED.templates.filter(
    (t) => t.code !== 'vehicle_quarterly_document' || t.version === 1,
  ),
};

/** The files a package of a client becomes, as generation records them (`packageFilesFor`). */
const filesOf = (
  templates: ReportTemplateFile,
  basis: 'gross' | 'net' | null,
  client = 'Client Alpha Pension',
) => packageFilesFor(SPEC, templates, client, basis);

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
    expect(packageStatisticNames(SHIPPED, 'gross', filesOf(SHIPPED, 'gross'))).toEqual([
      'co_investments_completed',
    ]);
    // A net package has no file, so it cites no statistic.
    expect(packageStatisticNames(SHIPPED, 'net', filesOf(SHIPPED, 'net'))).toEqual([]);
    expect(packageStatisticNames(SHIPPED, null, filesOf(SHIPPED, null))).toEqual([]);
    expect(packageStatisticNames(BEFORE, 'gross', filesOf(BEFORE, 'gross'))).toEqual([]);
    // A client whose spec lists no document becomes no file that cites one (S25).
    const gamma = filesOf(SHIPPED, 'gross', 'Client Gamma Insurance');
    expect(packageStatisticNames(SHIPPED, 'gross', gamma)).toEqual([]);
  });

  it('cites each once, at the period end, as the register cites it', () => {
    const asked: [string, string][] = [];
    const cite: RegisterCiter = (name, day) => {
      asked.push([name, day]);
      return STATISTIC;
    };
    const citer = packageStatisticCiter(cite, SHIPPED, 'gross', filesOf(SHIPPED, 'gross'));
    expect(citer('2025-06-30')).toEqual({
      statistics: [STATISTIC],
      refused: [],
    });
    expect(asked).toEqual([['co_investments_completed', '2025-06-30']]);
  });

  it('gathers the sentence of each it cannot cite, and cites nothing in its place', () => {
    const sentence = 'Co-investments completed: no Approved statistic.';
    const refusing = packageStatisticCiter(
      () => ({ refused: sentence }),
      SHIPPED,
      'gross',
      filesOf(SHIPPED, 'gross'),
    );
    expect(refusing('2025-06-30')).toEqual({ statistics: [], refused: [sentence] });
    // A package whose files cite none never reads the register.
    const unread: RegisterCiter = () => {
      throw new Error('the register was read');
    };
    const net = filesOf(SHIPPED, 'net');
    expect(packageStatisticCiter(unread, SHIPPED, 'net', net)('2025-06-30')).toEqual({
      statistics: [],
      refused: [],
    });
    const before = filesOf(BEFORE, 'gross');
    expect(packageStatisticCiter(unread, BEFORE, 'gross', before)('2025-06-30')).toEqual({
      statistics: [],
      refused: [],
    });
  });
});
