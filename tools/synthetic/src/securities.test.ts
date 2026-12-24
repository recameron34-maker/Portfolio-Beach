import { D } from '@pb/calc';
import { loadSyntheticDataset } from '@pb/db';
import { createTestDb } from '@pb/db/testing';
import { BOOK_KIND_SPECS, SECURITY_TERM_OF, bookFieldsOf } from '@pb/validation';
import { describe, expect, it } from 'vitest';
import { generateDataset } from './generate.js';
import type { GeneratedDataset } from './generate.js';
import { DATA_SCENARIOS } from './profiles.js';
import { SECURITIES_FILE_NAME, SECURITIES_SCENARIOS } from './securities.js';
import type { SecuritiesScenario } from './securities.js';
import { verifyDataset } from './verify.js';

const small = generateDataset({ profile: 'small', seed: 42 });
const full = generateDataset({ profile: 'default', seed: 42 });
const classesOf = (d: GeneratedDataset, scenario: SecuritiesScenario) =>
  d.securityClasses.filter((cls) => cls.investmentId === d.scenarios[scenario]?.[0]);
const namesOf = (d: GeneratedDataset, scenario: SecuritiesScenario): string[] =>
  classesOf(d, scenario).map((cls) => cls.shortName);
/** The columns of the two sheets, by their keys. */
const columns = {
  security: new Set(bookFieldsOf('security').map(({ key }) => key)),
  security_right: new Set(bookFieldsOf('security_right').map(({ key }) => key)),
};

describe.each([
  ['small', small],
  ['default', full],
] as const)('the classes of shares, %s profile (docs/14 section 15)', (_profile, d) => {
  it('passes the dataset check and gives four companies their classes', () => {
    expect(verifyDataset(d).problems).toEqual([]);
    for (const scenario of SECURITIES_SCENARIOS) {
      expect(DATA_SCENARIOS, scenario).toContain(scenario);
      expect(d.scenarios[scenario], scenario).toHaveLength(1);
    }
    expect(new Set(SECURITIES_SCENARIOS.map((s) => d.scenarios[s]?.[0])).size).toBe(4);
    expect(namesOf(d, 'securities_common_only')).toEqual(['Common Stock']);
    expect(namesOf(d, 'securities_convertible_preferred')).toEqual([
      'Series B Preferred',
      'Common Stock',
    ]);
    expect(namesOf(d, 'securities_three_classes')).toEqual([
      'Senior Preferred',
      'Series A Preferred',
      'Common Stock',
    ]);
    expect(namesOf(d, 'securities_note_and_warrant')).toEqual([
      'Loan Notes',
      'Warrants',
      'Common Stock',
    ]);
  });

  it('gives them the terms the owner asked to see: 2:1, a dividend that is added on, a warrant', () => {
    const [preferred] = classesOf(d, 'securities_convertible_preferred');
    expect(preferred?.versions[0]?.terms).toMatchObject({
      originalIssuePrice: '10',
      preferenceMultiple: '1',
      convertible: true,
      conversionRatioStated: '2',
    });
    const [senior] = classesOf(d, 'securities_three_classes');
    expect(senior?.versions[0]?.terms).toMatchObject({
      dividendRate: '0.08',
      dividendForm: 'dividend_form.pik_accrete',
      accruedInPreference: true,
    });
    const [notes, warrants] = classesOf(d, 'securities_note_and_warrant');
    expect(warrants?.versions[0]?.terms).toMatchObject({ exercisePrice: '5' });
    // Amended by a form later: that version states what it changed alone, and why.
    expect(notes?.versions).toHaveLength(2);
    expect(Object.keys(notes?.versions[1]?.terms ?? {})).toEqual(['maturityDate']);
    expect(notes?.versions[1]?.revisionReason).toMatch(/amendment/);
  });

  it('holds every class at a price a share near what it was bought at, and less than there are', () => {
    for (const { shortName, holding, count } of d.securityClasses) {
      if (holding === null) continue;
      const price = D(holding.cost).div(D(holding.shares));
      const bought: Record<string, string> = {
        'Series B Preferred': '10.00',
        'Senior Preferred': '100.00',
        'Loan Notes': '1.00',
      };
      if (bought[shortName] !== undefined) expect(price.toFixed(2)).toBe(bought[shortName]);
      expect(price.gt(0)).toBe(true);
      expect(D(holding.shares).lte(D(count.outstanding))).toBe(true);
    }
  });

  it('stages each record as a row of the sheet it would come on, with the terms it was given', () => {
    const [workbook, form] = d.intakeFiles;
    expect([workbook?.source, workbook?.fileName]).toEqual(['book', SECURITIES_FILE_NAME]);
    expect([form?.source, form?.fileName]).toEqual(['entry', 'Security form']);
    expect(d.intakeFiles).toHaveLength(2);
    const rows = new Map(
      d.intakeFiles.flatMap((file) => file.rows.map((row) => [row.id, row] as const)),
    );
    for (const cls of d.securityClasses)
      for (const { intakeRowId, terms, effectiveFrom, sourceNote } of cls.versions) {
        const { payload } = rows.get(intakeRowId)!;
        const values = payload.values as Record<string, string>;
        expect(values).toMatchObject({ securityClass: cls.shortName, termsFrom: effectiveFrom });
        for (const [field, term] of Object.entries(SECURITY_TERM_OF)) {
          const value = term === 'note' ? undefined : terms[term];
          expect(values[field], `${cls.shortName}: ${field}`).toBe(
            value === undefined ? undefined : String(value),
          );
        }
        expect(payload.kind).toBe('security');
        if (payload.sheet !== 'Security form')
          expect(sourceNote).toBe(
            `${SECURITIES_FILE_NAME}, row ${String(payload.row)} of ${BOOK_KIND_SPECS.security.plural}`,
          );
      }
    // No row states what its sheet has no column for.
    for (const { payload } of rows.values())
      for (const key of Object.keys(payload.values as Record<string, string>))
        expect(columns[payload.kind as keyof typeof columns].has(key), key).toBe(true);
  });
});

describe('the classes of shares, loaded', () => {
  it('are in the tables with the rows they came in with, and a second load adds none', async () => {
    const handle = await createTestDb();
    try {
      const first = await loadSyntheticDataset(handle, small);
      expect(first).toMatchObject({ intakeFiles: 2, securityClasses: 9, classListStatements: 4 });
      await loadSyntheticDataset(handle, small);
      const [counts] = await handle.query<Record<string, number>>(
        `select (select count(*)::int from stg.intake_file) as files,
                (select count(*)::int from mon.security_class) as classes,
                (select count(*)::int from mon.security_class_version) as versions,
                (select count(*)::int from mon.holding_movement) as holdings,
                (select count(*)::int from mon.capital_table) as counts,
                (select count(*)::int from mon.security_right) as rights,
                (select count(*)::int from mon.class_list_statement) as statements`,
      );
      expect(counts).toEqual({
        files: 2,
        classes: 9,
        versions: 10,
        holdings: 6,
        counts: 9,
        rights: small.securityClasses.reduce((n, cls) => n + cls.rights.length, 0),
        statements: 4,
      });
      // A row is titled as the book titles one: the type of a right by its own name.
      const titles = await handle.query<{ title: string }>(
        `select c.name || ' in ' || v.name || ', ' || s.short_name || ', ' || t.label as title
           from mon.security_right r
           join mon.security_class s on s.id = r.security_class_id
           join core.investment i on i.id = r.investment_id
           join core.portfolio_company c on c.id = i.portfolio_company_id
           join core.vehicle v on v.id = i.vehicle_id
           join core.taxonomy_term t on t.code = r.right_type`,
      );
      expect(titles.map(({ title }) => title).sort()).toEqual(
        small.intakeFiles
          .flatMap((file) => file.rows)
          .filter(({ payload }) => payload.kind === 'security_right')
          .map(({ payload }) => String(payload.title))
          .sort(),
      );
    } finally {
      await handle.close();
    }
  });
});
