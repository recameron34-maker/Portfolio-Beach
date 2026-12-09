import { describe, expect, it } from 'vitest';
import {
  CONTENT_VERSION,
  MARK_DATE_PLACEHOLDER,
  PACKAGE_FILE_TEMPLATE,
  PACKAGE_NOTE_CODES,
  buildPackageContent,
  parsePackageNotes,
} from './content.js';
import type { ContentSettings, PackageNotes } from './content.js';
import { STALE_FOOTNOTE } from './qa.js';
import { buildPackageSnapshot, snapshotRequestOf } from './snapshot.js';
import type { PositionSource, SnapshotSource } from './snapshot.js';
import type { ReportTemplate, ReportTemplateFile } from './template.js';

/*
 * The content of a package (decision 0031, D5 and D7): the snapshot, and with it every word a
 * file prints, so nothing is read from a live record when a file is made. Fictional names.
 */

const PERIOD = '2025-06-30';
const START = '2025-03-31';

const NOTES: PackageNotes = {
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
const SETTINGS: ContentSettings = { notes: NOTES, templates: templates(workbook(1)) };

const stored = (ref: string, over: Partial<PositionSource> = {}): PositionSource => ({
  ref,
  vehicleRef: 'VEH-1',
  companyName: `Company ${ref}`,
  vehicleName: 'Harbor Co-Invest Fund I',
  sponsorName: 'Tidewater Capital',
  entryDate: '2022-01-15',
  exitDate: null,
  valuations: [
    { periodEnd: START, state: 'Locked', fairValue: '100' },
    { periodEnd: PERIOD, state: 'Locked', fairValue: '120' },
  ],
  flows: [],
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
  it("writes contentVersion 2, the client's name, each line's company, vehicle and sponsor, and the sentence of every note the footnotes cite", () => {
    const from = source({
      positions: [stored('INV-A'), stale, entered],
      commitments: [
        { vehicleRef: 'VEH-1', ownershipPct: '0.25' },
        { vehicleRef: 'VEH-2', ownershipPct: '0.1' },
      ],
    });
    const content = buildPackageContent(from, SETTINGS);

    expect(CONTENT_VERSION).toBe(2);
    expect(content.contentVersion).toBe(2);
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
    // Every note the package cites, in the order of the codes, each as config words it. The
    // placeholder stays: a sentence is filled for a line where it is shown.
    expect(content.notes).toEqual(PACKAGE_NOTE_CODES.map((code) => ({ code, text: NOTES[code] })));
    expect(content.notes.find((n) => n.code === STALE_FOOTNOTE)?.text).toContain(
      MARK_DATE_PLACEHOLDER,
    );
  });

  it('adds to the snapshot and changes nothing in it', () => {
    const from = source({ positions: [stored('INV-A'), stale] });
    const {
      contentVersion: _version,
      names: _names,
      notes: _notes,
      template: _template,
      ...snapshot
    } = buildPackageContent(from, SETTINGS);
    expect(snapshot).toEqual(buildPackageSnapshot(snapshotRequestOf(from)));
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

  it('gives a different content when a name or the sentence of a note changes, so the hash over it changes', () => {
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
    const reworded = { ...NOTES, stale_valuation: 'Held at the mark of {markDate}.' };
    const later = { ...SETTINGS, templates: templates(workbook(1), workbook(2)) };
    expect(text(buildPackageContent(from, later))).not.toBe(base);
    expect(text(buildPackageContent(from, { ...SETTINGS, notes: reworded }))).not.toBe(base);
  });
});

describe('the template a package is generated with (decision 0031, D6)', () => {
  const generated = (file: ReportTemplateFile, basis: 'gross' | 'net' = 'gross') =>
    buildPackageContent(source({ basis }), { notes: NOTES, templates: file }).template;

  it('records the highest version that serves the basis, and none for a net package', () => {
    const file = templates(workbook(2), workbook(3, ['net']), workbook(1));
    expect(generated(file)).toEqual({ code: 'client_quarterly_workbook', version: 2 });
    expect(generated(templates(workbook(1), workbook(2)), 'net')).toBeNull();
    expect(generated(file, 'net')).toEqual({ code: 'client_quarterly_workbook', version: 3 });
  });

  it('records none when the file holds no template of the code a package becomes', () => {
    expect(generated(templates(workbook(4, ['gross'], 'weekly_report')))).toBeNull();
    expect(PACKAGE_FILE_TEMPLATE).toBe('client_quarterly_workbook');
  });
});

describe('parsePackageNotes: reporting.packageNotes of config/definitions.json', () => {
  it('reads one sentence per code, and leaves the comment key of the file aside', () => {
    expect(parsePackageNotes({ _note: 'What each code is for.', ...NOTES })).toEqual(NOTES);
  });

  it('refuses a missing block, a missing or empty sentence and a code outside the list, naming the key', () => {
    expect(() => parsePackageNotes(undefined)).toThrow('reporting.packageNotes');
    expect(() => parsePackageNotes([])).toThrow('reporting.packageNotes');
    const { no_mark: _dropped, ...short } = NOTES;
    expect(() => parsePackageNotes(short)).toThrow('reporting.packageNotes.no_mark');
    expect(() => parsePackageNotes({ ...NOTES, basis_gross: '  ' })).toThrow(
      'reporting.packageNotes.basis_gross',
    );
    expect(() => parsePackageNotes({ ...NOTES, classification: 7 })).toThrow(
      'reporting.packageNotes.classification',
    );
    expect(() => parsePackageNotes({ ...NOTES, basis_net: 'Net of fees.' })).toThrow(
      'reporting.packageNotes.basis_net',
    );
  });

  it('holds the mark date placeholder to the one sentence that is filled with it', () => {
    expect(() =>
      parsePackageNotes({ ...NOTES, stale_valuation: 'Carried at an earlier mark.' }),
    ).toThrow('reporting.packageNotes.stale_valuation');
    expect(() => parsePackageNotes({ ...NOTES, no_mark: 'No mark since {markDate}.' })).toThrow(
      'reporting.packageNotes.no_mark',
    );
    expect(() => parsePackageNotes({ ...NOTES, basis_gross: 'Gross of {fees}.' })).toThrow(
      'reporting.packageNotes.basis_gross',
    );
  });
});
