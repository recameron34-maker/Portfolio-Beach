import { describe, expect, it } from 'vitest';
import {
  CONTENT_VERSION,
  MARK_DATE_PLACEHOLDER,
  PACKAGE_NOTE_CODES,
  NoteRefusedError,
  buildPackageContent,
} from './content.js';
import type {
  ClientReportSpecs,
  ContentSettings,
  ContentStatistic,
  PackageNoteCiter,
  PackageNoteCode,
  PackageStatisticCiter,
} from './content.js';
import { STALE_FOOTNOTE } from './qa.js';
import { packageFilesFor } from './render.js';
import { buildPackageSnapshot, snapshotRequestOf } from './snapshot.js';
import type { PositionSource, SnapshotSource } from './snapshot.js';
import type { ReportTemplate, ReportTemplateFile } from './template.js';

/*
 * The content of a package (decision 0031, D5 and D7): the snapshot, and with it every word a
 * file prints, so nothing is read from a live record when a file is made. Fictional names.
 */

const PERIOD = '2025-06-30';
const START = '2025-03-31';

const NOTES: Readonly<Record<PackageNoteCode, string>> = {
  classification: 'Highly Confidential: for the client named in this package.',
  basis_gross: 'These figures are gross of fees and carry.',
  stale_valuation: 'Carried at the mark of {markDate}, rolled forward for cash flows since.',
  entered_in_period: 'New this quarter: the position was entered in the quarter.',
  no_mark: 'Not calculable: no locked mark on or before the end of the quarter.',
};

/** A template of one field, at a version and for the bases given. */
const workbook = (
  version: number,
  bases: ReportTemplate['bases'] = ['gross'],
  code = 'client_quarterly_workbook',
): ReportTemplate => ({
  code,
  version,
  format: 'xlsx',
  title: 'Quarterly report',
  bases,
  sheets: [
    {
      name: 'Cover',
      columnWidths: [20, 40],
      blocks: [{ kind: 'field', label: 'Client', token: 'client.name' }],
    },
  ],
});
const templates = (...list: ReportTemplate[]): ReportTemplateFile => ({
  labelMaxLength: 40,
  templates: list,
});
/** The library as generation reads it: version 1 of every code, in effect on every day. */
const CITE: PackageNoteCiter = (code) => ({ code, version: 1, text: NOTES[code] });
/** The file a package becomes, as generation gives it (`packageFilesFor`). */
const WORKBOOK_ONE = { code: 'client_quarterly_workbook', version: 1 };
/** The register of a package whose files cite no statistic. */
const NO_STATISTICS: PackageStatisticCiter = () => ({ statistics: [], refused: [] });
const SETTINGS: ContentSettings = {
  notes: CITE,
  files: [WORKBOOK_ONE],
  statistics: NO_STATISTICS,
};
const STATISTIC: ContentStatistic = {
  id: '5a000000-0000-4000-8000-000000000001',
  name: 'co_investments_completed',
  value: '14',
  unit: 'count',
  asOf: '2025-03-31',
  expiresAt: '2030-06-30',
};

const stored = (ref: string, over: Partial<PositionSource> = {}): PositionSource => ({
  ref,
  vehicleRef: 'VEH-1',
  companyName: `Company ${ref}`,
  vehicleName: 'Harbor Co-Invest Fund I',
  sponsorName: 'Tidewater Capital',
  entryDate: '2022-01-15',
  entryDateKnown: true,
  exitDate: null,
  valuations: [
    { periodEnd: START, state: 'Locked', fairValue: '100' },
    { periodEnd: PERIOD, state: 'Locked', fairValue: '120' },
  ],
  flows: [{ date: '2022-01-15', flowType: 'flow_type.contribution', amount: '-60' }],
  statements: [],
  ...over,
});

const source = (over: Partial<SnapshotSource> = {}): SnapshotSource => ({
  clientRef: 'CLIENT-1',
  clientName: 'Client Alpha Pension',
  periodEnd: PERIOD,
  asOf: '2025-08-09',
  label: 'final',
  basis: 'gross',
  commitments: [{ vehicleRef: 'VEH-1', ownershipPct: '0.25' }],
  positions: [stored('INV-A')],
  released: [],
  explanations: {},
  moversCount: 3,
  toleranceDays: 7,
  ...over,
});

/** A position whose latest Locked mark is the quarter before: its line carries the stale footnote. */
const stale = stored('INV-S', {
  companyName: 'Saltmarsh Logistics',
  valuations: [{ periodEnd: START, state: 'Locked', fairValue: '90' }],
});
/** A position entered in the quarter, with no mark yet: no begin NAV and no end NAV. */
const entered = stored('INV-N', {
  companyName: 'Northgate Foods',
  vehicleRef: 'VEH-2',
  vehicleName: 'Harbor Co-Invest Fund II',
  sponsorName: 'Longshore Partners',
  entryDate: '2025-05-02',
  valuations: [],
});

describe('buildPackageContent', () => {
  it("writes contentVersion 5, the client's name, each line's company, vehicle and sponsor, the code, version and sentence of every note and every statistic the package cites", () => {
    const from = source({
      positions: [stored('INV-A'), stale, entered],
      commitments: [
        { vehicleRef: 'VEH-1', ownershipPct: '0.25' },
        { vehicleRef: 'VEH-2', ownershipPct: '0.1' },
      ],
    });
    const asked: string[] = [];
    const content = buildPackageContent(from, {
      ...SETTINGS,
      statistics: (periodEnd) => {
        asked.push(periodEnd);
        return { statistics: [STATISTIC], refused: [] };
      },
    });

    expect(CONTENT_VERSION).toBe(5);
    expect(content.contentVersion).toBe(5);
    // The register is read once, at the period end, and what it cites is recorded as it is.
    expect(asked).toEqual([PERIOD]);
    expect(content.statistics).toEqual([STATISTIC]);
    expect(buildPackageContent(from, SETTINGS).statistics).toEqual([]);
    expect(content.names).toEqual({
      client: 'Client Alpha Pension',
      lines: {
        'INV-A': {
          company: 'Company INV-A',
          vehicle: 'Harbor Co-Invest Fund I',
          sponsor: 'Tidewater Capital',
        },
        'INV-N': {
          company: 'Northgate Foods',
          vehicle: 'Harbor Co-Invest Fund II',
          sponsor: 'Longshore Partners',
        },
        'INV-S': {
          company: 'Saltmarsh Logistics',
          vehicle: 'Harbor Co-Invest Fund I',
          sponsor: 'Tidewater Capital',
        },
      },
    });
    // Every line is named, and nothing else is.
    expect(Object.keys(content.names.lines).sort()).toEqual(content.lines.map((l) => l.ref));

    expect(content.footnotes).toEqual([{ ref: 'INV-S', code: STALE_FOOTNOTE }]);
    // Every note the package cites, in the order of the codes, each by its code, the version the
    // library cites and that version's text. The placeholder stays: a sentence is filled for a
    // line where it is shown.
    expect(content.notes).toEqual(
      PACKAGE_NOTE_CODES.map((code) => ({ code, version: 1, text: NOTES[code] })),
    );
    expect(content.notes.find((n) => n.code === STALE_FOOTNOTE)?.text).toContain(
      MARK_DATE_PLACEHOLDER,
    );
  });

  it('keeps an explanation only for a position the package holds (issue 67 review)', () => {
    // INV-X was explained in an earlier generation, and was sold and paid for before this quarter.
    const left = stored('INV-X', {
      exitDate: '2025-02-14',
      valuations: [{ periodEnd: '2024-12-31', state: 'Locked', fairValue: '90' }],
      flows: [
        { date: '2022-01-15', flowType: 'flow_type.contribution', amount: '-60' },
        { date: '2025-02-14', flowType: 'flow_type.distribution', amount: '95' },
      ],
    });
    const content = buildPackageContent(
      source({
        positions: [stored('INV-A'), left],
        released: [
          {
            periodEnd: START,
            version: 1,
            lines: buildPackageSnapshot(
              snapshotRequestOf(source({ periodEnd: START, asOf: '2025-05-09' })),
            ).lines,
          },
        ],
        explanations: { 'INV-A': 'Marked again.', 'INV-X': 'Written down.' },
      }),
      SETTINGS,
    );
    expect(content.lines.map((l) => l.ref)).toEqual(['INV-A']);
    expect(content.priorRelease?.explanations).toEqual({ 'INV-A': 'Marked again.' });
  });

  it('adds to the snapshot and changes nothing in it', () => {
    const from = source({ positions: [stored('INV-A'), stale] });
    const {
      contentVersion: _version,
      names: _names,
      notes: _notes,
      template: _template,
      files: _files,
      statistics: _statistics,
      lines,
      ...snapshot
    } = buildPackageContent(from, SETTINGS);
    // Each line gains its realization (version 4), and nothing else of it changes.
    const bare = lines.map(({ realization: _realization, ...line }) => line);
    expect({ ...snapshot, lines: bare }).toEqual(buildPackageSnapshot(snapshotRequestOf(from)));
  });

  it("records each line's realization: the override in force on its element, else the outlook on record at generation, else none, and never an override's reason", () => {
    const REASON = 'MARKER-OVERRIDE-REASON-4R';
    const from = source({
      positions: [stored('INV-A', { outlook: 'partial' }), { ...stale, outlook: 'none' }, entered],
      commitments: [
        { vehicleRef: 'VEH-1', ownershipPct: '0.25' },
        { vehicleRef: 'VEH-2', ownershipPct: '0.1' },
      ],
    });
    // As the record holds an override, reason and all; generation reads its element and value.
    const overrides = [
      { elementId: 'realization:INV-S', value: 'full', reason: REASON, setBy: 'MARKER-PERSON' },
      // A position this generation does not hold: no line takes it (QA-OVR-01 fails it).
      { elementId: 'realization:INV-GONE', value: 'partial', reason: REASON },
    ];
    const content = buildPackageContent(from, { ...SETTINGS, overrides });
    expect(content.lines.map((line) => [line.ref, line.realization])).toEqual([
      ['INV-A', { value: 'partial', source: 'record' }],
      // Entered in the quarter with no outlook on record: none, which a file prints as missing.
      ['INV-N', null],
      ['INV-S', { value: 'full', source: 'override' }],
    ]);
    const stored_ = JSON.stringify(content);
    expect(stored_).not.toContain(REASON);
    expect(stored_).not.toContain('MARKER-PERSON');
    expect(stored_).not.toContain('INV-GONE');
    // With no override in force the outlook on record stands, an outlook of none included.
    expect(buildPackageContent(from, SETTINGS).lines.map((line) => line.realization)).toEqual([
      { value: 'partial', source: 'record' },
      null,
      { value: 'none', source: 'record' },
    ]);
  });

  it('generation takes the Approved version in effect at the period end, for the codes the package cites alone', () => {
    const asked: string[] = [];
    // The library: version 2 of the basis sentence is in effect on the period end.
    const cite: PackageNoteCiter = (code, day) => {
      asked.push(`${code} on ${day}`);
      return code === 'basis_gross'
        ? { code, version: 2, text: 'Every figure here is gross of fees and carry.' }
        : CITE(code, day);
    };
    const content = buildPackageContent(source({ positions: [stored('INV-A'), stale] }), {
      ...SETTINGS,
      notes: cite,
    });
    expect(asked).toEqual([
      `classification on ${PERIOD}`,
      `basis_gross on ${PERIOD}`,
      `stale_valuation on ${PERIOD}`,
    ]);
    expect(content.notes).toEqual([
      { code: 'classification', version: 1, text: NOTES.classification },
      { code: 'basis_gross', version: 2, text: 'Every figure here is gross of fees and carry.' },
      { code: 'stale_valuation', version: 1, text: NOTES.stale_valuation },
    ]);
  });

  it('a cited code with no Approved version in effect refuses generation by name, and no sentence stands in for it', () => {
    const missing = (code: string): string => `No Approved version of ${code} is in effect.`;
    const cite: PackageNoteCiter = (code, day) =>
      code === 'basis_gross' || code === 'stale_valuation'
        ? { refused: missing(code) }
        : CITE(code, day);
    const from = source({ positions: [stored('INV-A'), stale] });
    let thrown: unknown = null;
    try {
      buildPackageContent(from, { ...SETTINGS, notes: cite });
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(NoteRefusedError);
    const refused = thrown as NoteRefusedError;
    expect(refused.sentences).toEqual([missing('basis_gross'), missing('stale_valuation')]);
    expect(refused.message).toBe(`${missing('basis_gross')} ${missing('stale_valuation')}`);
    // A code the package does not cite refuses nothing.
    expect(() =>
      buildPackageContent(source(), {
        ...SETTINGS,
        notes: (code, day) => (code === 'no_mark' ? { refused: missing(code) } : CITE(code, day)),
      }),
    ).not.toThrow();
  });

  it('a statistic the register cannot cite refuses generation by name, beside each note the library cannot', () => {
    const missing = 'No Approved version of basis_gross is in effect.';
    const statistic = 'Co-investments completed: no Approved statistic is as of Jun 30, 2025.';
    let thrown: unknown = null;
    try {
      buildPackageContent(source(), {
        ...SETTINGS,
        notes: (code, day) => (code === 'basis_gross' ? { refused: missing } : CITE(code, day)),
        statistics: () => ({ statistics: [], refused: [statistic] }),
      });
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(NoteRefusedError);
    expect((thrown as NoteRefusedError).sentences).toEqual([missing, statistic]);
    expect(() =>
      buildPackageContent(source(), {
        ...SETTINGS,
        statistics: () => ({ statistics: [], refused: [statistic] }),
      }),
    ).toThrow(statistic);
  });

  it('cites a note only where the package has what the note is about', () => {
    const codes = (from: SnapshotSource): string[] =>
      buildPackageContent(from, SETTINGS).notes.map((n) => n.code);
    // Every line marked for the quarter: the classification line and the basis.
    expect(codes(source())).toEqual(['classification', 'basis_gross']);
    // A net package does not say its figures are gross.
    expect(codes(source({ basis: 'net' }))).toEqual(['classification']);
    expect(codes(source({ positions: [stale] }))).toEqual([
      'classification',
      'basis_gross',
      'stale_valuation',
    ]);
    expect(
      codes(source({ positions: [stored('INV-N', { ...entered, vehicleRef: 'VEH-1' })] })),
    ).toEqual(['classification', 'basis_gross', 'entered_in_period', 'no_mark']);
  });

  it('names no position the package does not hold', () => {
    const outside = stored('INV-X', { vehicleRef: 'VEH-9', companyName: 'Elsewhere Holdings' });
    const content = buildPackageContent(
      source({ positions: [stored('INV-A'), outside] }),
      SETTINGS,
    );
    expect(Object.keys(content.names.lines)).toEqual(['INV-A']);
    expect(JSON.stringify(content)).not.toContain('Elsewhere Holdings');
  });

  it('gives a different content when a name, the sentence of a note or its version changes, so the hash over it changes', () => {
    const from = source({ positions: [stored('INV-A'), stale] });
    const text = (content: unknown): string => JSON.stringify(content);
    const base = text(buildPackageContent(from, SETTINGS));
    expect(text(buildPackageContent(from, SETTINGS))).toBe(base);

    const renamed = source({
      positions: [stored('INV-A', { companyName: 'Company INV-A Holdings' }), stale],
    });
    expect(text(buildPackageContent(renamed, SETTINGS))).not.toBe(base);
    expect(
      text(buildPackageContent({ ...from, clientName: 'Client Alpha Pension Trust' }, SETTINGS)),
    ).not.toBe(base);
    const reworded: PackageNoteCiter = (code, day) =>
      code === 'stale_valuation'
        ? { code, version: 2, text: 'Held at the mark of {markDate}.' }
        : CITE(code, day);
    const renumbered: PackageNoteCiter = (code, day) =>
      code === 'stale_valuation' ? { code, version: 2, text: NOTES[code] } : CITE(code, day);
    const later = { ...SETTINGS, files: [{ ...WORKBOOK_ONE, version: 2 }] };
    expect(text(buildPackageContent(from, later))).not.toBe(base);
    expect(text(buildPackageContent(from, { ...SETTINGS, notes: reworded }))).not.toBe(base);
    expect(text(buildPackageContent(from, { ...SETTINGS, notes: renumbered }))).not.toBe(base);
    const cited =
      (value: string): PackageStatisticCiter =>
      () => ({
        statistics: [{ ...STATISTIC, value }],
        refused: [],
      });
    const fourteen = text(buildPackageContent(from, { ...SETTINGS, statistics: cited('14') }));
    expect(fourteen).not.toBe(base);
    expect(text(buildPackageContent(from, { ...SETTINGS, statistics: cited('15') }))).not.toBe(
      fourteen,
    );
  });
});

describe('the files a package records at generation (decision 0031 D6 and D24, S25 decision 7)', () => {
  it('records the files it is given, in their order, and the first as its template', () => {
    const files = [
      { ...WORKBOOK_ONE, version: 2 },
      { code: 'client_quarterly_deck', version: 1 },
    ];
    const content = buildPackageContent(source(), { ...SETTINGS, files });
    expect(content.files).toEqual(files);
    expect(content.template).toEqual({ ...WORKBOOK_ONE, version: 2 });
    // A package that becomes no file records none, and names no template.
    const none = buildPackageContent(source({ basis: 'net' }), { ...SETTINGS, files: [] });
    expect(none.files).toEqual([]);
    expect(none.template).toBeNull();
  });

  it("takes the client's list, else the default, each code at the highest version that serves the basis", () => {
    const spec: ClientReportSpecs = {
      default: { gross: ['client_quarterly_workbook'], net: [] },
      clients: {
        'Client Beta Endowment': {
          gross: ['client_quarterly_workbook', 'client_quarterly_deck'],
          net: ['client_quarterly_workbook'],
        },
      },
    };
    const file = templates(
      workbook(2),
      workbook(3, ['net']),
      workbook(1),
      workbook(1, ['gross'], 'client_quarterly_deck'),
      { ...workbook(4, ['gross', 'net'], 'weekly_report'), content: 'weekly_issue' },
    );
    expect(packageFilesFor(spec, file, 'Client Alpha Pension', 'gross')).toEqual([
      { ...WORKBOOK_ONE, version: 2 },
    ]);
    expect(packageFilesFor(spec, file, 'Client Alpha Pension', 'net')).toEqual([]);
    expect(packageFilesFor(spec, file, 'Client Beta Endowment', 'gross')).toEqual([
      { ...WORKBOOK_ONE, version: 2 },
      { code: 'client_quarterly_deck', version: 1 },
    ]);
    expect(packageFilesFor(spec, file, 'Client Beta Endowment', 'net')).toEqual([
      { ...WORKBOOK_ONE, version: 3 },
    ]);
    // A client is its name exactly as the record holds it, and no name reaches past the list.
    for (const other of ['client beta endowment', 'toString', '__proto__'])
      expect(packageFilesFor(spec, file, other, 'gross')).toEqual([
        { ...WORKBOOK_ONE, version: 2 },
      ]);
    // A package with no basis becomes no file.
    expect(packageFilesFor(spec, file, 'Client Beta Endowment', null)).toEqual([]);
    // A weekly issue's template is never a file of a package, whatever the spec says.
    const weekly: ClientReportSpecs = { ...spec, default: { gross: ['weekly_report'], net: [] } };
    expect(() => packageFilesFor(weekly, file, 'Client Alpha Pension', 'gross')).toThrow(
      'no version of "weekly_report" serves a gross package',
    );
  });
});
