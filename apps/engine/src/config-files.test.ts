import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pacingConfig, readClientReports, reportTemplates } from '@pb/contracts';
import { configFiles } from './config-files.js';

const repository = (name: string): string =>
  readFileSync(join(import.meta.dirname, '../../../config', name), 'utf8');

describe("the private portal's configuration", () => {
  const files = configFiles();
  const parsed = (name: string): unknown => JSON.parse(files[name] ?? '');

  it("is the repository's own, but for the two files that name made-up records", () => {
    const different = Object.keys(files).filter((name) => files[name] !== repository(name));
    expect(different).toEqual(['client_reports.json', 'pacing.json']);
    expect(Object.keys(files)).toContain('definitions.json');
    expect(Object.keys(files).every((name) => /^[a-z_]+\.json$/.test(name))).toBe(true);
  });

  it('plans for no vehicle and sets no range', () => {
    const pacing = pacingConfig.parse(parsed('pacing.json'));
    expect(pacing.plans).toEqual([]);
    expect(pacing.exposure.ranges).toEqual({ sector: {}, geography: {} });
  });

  it('gives every client the same files, and names none', () => {
    const templates = reportTemplates.parse(parsed('report_templates.json'));
    const reports = readClientReports(parsed('client_reports.json'), templates);
    const usual = readClientReports(JSON.parse(repository('client_reports.json')), templates);
    expect(reports.clients).toEqual({});
    expect(reports.default).toEqual(usual.default);
  });
});
