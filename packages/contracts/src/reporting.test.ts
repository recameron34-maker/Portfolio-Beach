import { describe, expect, it } from 'vitest';
import { canonicalJson } from './lock.js';
import { buildOpenApi } from './openapi.js';
import {
  contentVersionOf,
  isPackageRun,
  reportOverrideSetBody,
  reportOverrideWithdrawBody,
  reportPackageCommandBody,
  reportPackageContent,
  reportPackageCreateBody,
  reportPackageDetail,
  reportPackageFileQuery,
  reportPackageRun,
  reportPackageSendBack,
} from './reporting.js';
import { REPORTING_ROUTES } from './routes-reporting.js';
import type { ReportPackageDetail } from './reporting.js';

/*
 * The reporting package detail (docs/04 M14, docs/18 section 5) carries its change log: the
 * generation runs in run order, each by a person a page can name. Every other step of a package
 * is in the audit trail, not here.
 */

const PREPARER = { id: '11111111-1111-4111-8111-111111111111', name: 'Ira One' };

const draft: ReportPackageDetail = {
  id: '22222222-2222-4222-8222-222222222222',
  client: { id: '33333333-3333-4333-8333-333333333333', name: 'Client A' },
  periodEnd: '2025-06-30',
  asOf: '2025-08-09',
  basis: 'gross',
  label: 'preliminary',
  version: 1,
  state: 'Draft',
  preparedBy: PREPARER,
  reviewer: null,
  approvedAt: null,
  releasedAt: null,
  qa: { runNo: null, findings: 0, failed: 0, overridden: 0 },
  rowVersion: 1,
  correctionReason: null,
  contentHash: null,
  releasedBy: null,
  releasedOn: null,
  content: null,
  findings: [],
  tieOutExplanations: {},
  changeLog: [],
  sendBacks: [],
  overrides: [],
  files: [],
  distributions: [],
  fileRefusal: null,
  reviewCopies: [],
  plannedFiles: [],
};

const run = {
  at: '2025-08-09T10:15:00.000Z',
  by: PREPARER,
  runNo: 1,
  lines: 42,
  findings: 126,
  failed: 3,
};

describe('the reporting package detail: its change log', () => {
  it('lists the generation runs, each with when, who by name and what the run counted', () => {
    expect(reportPackageDetail.parse(draft).changeLog).toEqual([]);
    const second = { ...run, at: '2025-08-10T08:00:00.000Z', runNo: 2, failed: 0 };
    const parsed = reportPackageDetail.parse({ ...draft, changeLog: [run, second] });
    expect(parsed.changeLog).toEqual([run, second]);
    expect(reportPackageRun.parse(run)).toEqual(run);
  });

  it('is always there, and never names a person by a bare id', () => {
    const { changeLog: _log, ...without } = draft;
    expect(reportPackageDetail.safeParse(without).success).toBe(false);
    expect(reportPackageRun.safeParse({ ...run, by: PREPARER.id }).success).toBe(false);
    expect(reportPackageRun.safeParse({ ...run, by: { id: PREPARER.id } }).success).toBe(false);
    // The counts are whole numbers: a run never counts part of a line or of a finding.
    for (const key of ['runNo', 'lines', 'findings', 'failed'] as const)
      expect(reportPackageRun.safeParse({ ...run, [key]: 1.5 }).success, key).toBe(false);
  });

  it('names each override set or withdrawn beside the runs, and lists the overrides with their reasons (decision 0031 D23)', () => {
    const element = 'realization:INV-0001';
    const entry = { at: run.at, by: PREPARER, override: 'set', elementId: element, value: 'full' };
    const override = {
      elementId: element,
      value: 'full',
      reason: 'The sale is signed',
      setBy: PREPARER,
      setAt: run.at,
      withdrawn: { by: PREPARER, at: run.at, reason: 'The sale fell through' },
    };
    const parsed = reportPackageDetail.parse({
      ...draft,
      changeLog: [run, entry],
      overrides: [override],
    });
    expect(parsed.changeLog.map(isPackageRun)).toEqual([true, false]);
    expect(parsed.overrides).toEqual([override]);
    // An element names its kind and a position; the list is always there.
    for (const elementId of ['INV-0001', 'Realization:INV-0001', 'realization:INV/1'])
      expect(
        reportPackageDetail.safeParse({ ...draft, changeLog: [{ ...entry, elementId }] }).success,
        elementId,
      ).toBe(false);
    const { overrides: _overrides, ...without } = draft;
    expect(reportPackageDetail.safeParse(without).success).toBe(false);
    // Setting takes a value of one word and a reason; withdrawing, a reason; nothing else.
    expect(reportOverrideSetBody.safeParse({ value: 'full', reason: 'Signed' }).success).toBe(true);
    for (const body of [
      { value: 'full' },
      { value: 'Full', reason: 'Signed' },
      { value: 'full', reason: '  ' },
      { value: 'full', reason: 'Signed', elementId: element },
    ])
      expect(reportOverrideSetBody.safeParse(body).success, JSON.stringify(body)).toBe(false);
    expect(reportOverrideWithdrawBody.safeParse({ reason: 'Fell through' }).success).toBe(true);
    expect(reportOverrideWithdrawBody.safeParse({}).success).toBe(false);
  });

  it('is in the OpenAPI document of the read, the start and the command', () => {
    const doc = buildOpenApi('0.1.0');
    const answers = [
      doc.paths['/api/v1/report-packages/{id}']?.get,
      doc.paths['/api/v1/report-packages']?.post,
      doc.paths['/api/v1/report-packages/{id}/commands']?.post,
    ] as (
      | {
          responses: Record<
            string,
            {
              content: Record<
                string,
                { schema: { required?: string[]; properties?: Record<string, unknown> } }
              >;
            }
          >;
        }
      | undefined
    )[];
    for (const [i, operation] of answers.entries()) {
      const status = i === 1 ? '201' : '200';
      const schema = operation?.responses[status]?.content['application/json']?.schema;
      expect(schema?.required, String(i)).toEqual(
        expect.arrayContaining(['changeLog', 'overrides']),
      );
      expect(schema?.properties?.changeLog, String(i)).toMatchObject({
        type: 'array',
        items: {
          anyOf: [
            { required: ['at', 'by', 'runNo', 'lines', 'findings', 'failed'] },
            { required: ['at', 'by', 'override', 'elementId', 'value'] },
          ],
        },
      });
    }
  });
});

/*
 * A send back (docs/18 section 5, decision 0031 D18) returns a package to Draft with a reason.
 * The detail lists each one, so the page shows the reason to everyone who reads the package:
 * the audit trail is not theirs to read.
 */
const APPROVER = { id: '44444444-4444-4444-8444-444444444444', name: 'Ada Two' };
const sentBack = {
  at: '2025-08-12T09:30:00.000Z',
  by: APPROVER,
  from: 'Approved',
  reason: 'The cover letter names the wrong quarter',
};

describe('the reporting package detail: its send backs', () => {
  it('lists each send back with when, who by name, the state it left and the reason, in order', () => {
    expect(reportPackageDetail.parse(draft).sendBacks).toEqual([]);
    const second = { ...sentBack, at: '2025-08-13T09:00:00.000Z', from: 'QAPassed' };
    expect(
      reportPackageDetail.parse({ ...draft, sendBacks: [sentBack, second] }).sendBacks,
    ).toEqual([sentBack, second]);
    expect(reportPackageSendBack.parse(sentBack)).toEqual(sentBack);
  });

  it('is always there, never names a person by a bare id, and leaves only QA passed, In review or Approved', () => {
    const { sendBacks: _sent, ...without } = draft;
    expect(reportPackageDetail.safeParse(without).success).toBe(false);
    expect(reportPackageSendBack.safeParse({ ...sentBack, by: APPROVER.id }).success).toBe(false);
    for (const from of ['QAPassed', 'InReview', 'Approved'])
      expect(reportPackageSendBack.safeParse({ ...sentBack, from }).success, from).toBe(true);
    for (const from of ['Draft', 'Generated', 'QAFailed', 'Released'])
      expect(reportPackageSendBack.safeParse({ ...sentBack, from }).success, from).toBe(false);
  });

  it('is a command of the command route, and its send backs are in the OpenAPI document of the read', () => {
    const doc = buildOpenApi('0.1.0');
    const commands = doc.paths['/api/v1/report-packages/{id}/commands']?.post as
      { requestBody?: unknown } | undefined;
    expect(JSON.stringify(commands?.requestBody)).toContain('"sendBack"');
    const read = doc.paths['/api/v1/report-packages/{id}']?.get as
      | {
          responses: Record<
            string,
            { content: Record<string, { schema: { required?: string[] } }> }
          >;
        }
      | undefined;
    expect(read?.responses['200']?.content['application/json']?.schema.required).toContain(
      'sendBacks',
    );
  });
});

/*
 * What a person writes on a package (a reason for a new version, a reason for an override, an
 * explanation of a tie-out) is measured without the spaces around it and kept that way: text of
 * spaces is no reason, and the record refuses one (migration 0019), so the boundary does first.
 */
describe('reasons and explanations on a package: measured and kept without the spaces around them', () => {
  const start = {
    clientId: '33333333-3333-4333-8333-333333333333',
    periodEnd: '2025-06-30',
    basis: 'gross',
    label: 'final',
  };

  it('refuses a reason for a new version that is spaces, or too short once the spaces are gone', () => {
    for (const correctionReason of ['   ', '    ', ' \n\t ', ' ab ', '  a  '])
      expect(
        reportPackageCreateBody.safeParse({ ...start, correctionReason }).success,
        JSON.stringify(correctionReason),
      ).toBe(false);
    expect(
      reportPackageCreateBody.parse({ ...start, correctionReason: '  Corrected figures  ' })
        .correctionReason,
    ).toBe('Corrected figures');
    // No reason at all is still a body: only a released package asks for one.
    expect(reportPackageCreateBody.parse(start).correctionReason).toBeUndefined();
  });

  it('refuses an override reason that is spaces, and keeps a real one trimmed', () => {
    expect(
      reportPackageCommandBody.safeParse({ command: 'overrideQa', reason: '     ' }).success,
    ).toBe(false);
    expect(
      reportPackageCommandBody.safeParse({ command: 'overrideQa', reason: ' ok ' }).success,
    ).toBe(false);
    expect(
      reportPackageCommandBody.parse({ command: 'overrideQa', reason: '  agreed with ops  ' }),
    ).toEqual({ command: 'overrideQa', reason: 'agreed with ops' });
  });

  it('refuses a send back with no reason, or one that is spaces, short or too long, and keeps a real one trimmed', () => {
    expect(reportPackageCommandBody.safeParse({ command: 'sendBack' }).success).toBe(false);
    for (const reason of ['     ', ' ok ', 'a'.repeat(501), 'wrong\u0000 quarter'])
      expect(
        reportPackageCommandBody.safeParse({ command: 'sendBack', reason }).success,
        JSON.stringify(reason),
      ).toBe(false);
    expect(
      reportPackageCommandBody.parse({ command: 'sendBack', reason: '  the wrong quarter  ' }),
    ).toEqual({ command: 'sendBack', reason: 'the wrong quarter' });
    // The command names no state: a send back always goes to Draft.
    expect(
      reportPackageCommandBody.safeParse({
        command: 'sendBack',
        reason: 'the wrong quarter',
        to: 'Generated',
      }).success,
    ).toBe(false);
  });

  it('refuses an explanation that is spaces, and keeps a real one trimmed', () => {
    for (const command of ['generate', 'regenerate'] as const) {
      expect(
        reportPackageCommandBody.safeParse({ command, explanations: { 'INV-0002': '     ' } })
          .success,
        command,
      ).toBe(false);
      expect(
        reportPackageCommandBody.parse({
          command,
          explanations: { 'INV-0002': '  Restated by the sponsor ' },
        }),
      ).toEqual({ command, explanations: { 'INV-0002': 'Restated by the sponsor' } });
    }
  });

  it('still bounds the text at 500 characters and refuses a control character', () => {
    expect(
      reportPackageCommandBody.safeParse({ command: 'overrideQa', reason: 'a'.repeat(500) })
        .success,
    ).toBe(true);
    expect(
      reportPackageCommandBody.safeParse({ command: 'overrideQa', reason: 'a'.repeat(501) })
        .success,
    ).toBe(false);
    expect(
      reportPackageCommandBody.safeParse({ command: 'overrideQa', reason: 'agreed\u0000 with ops' })
        .success,
    ).toBe(false);
  });
});

/*
 * The content of a package by version (decision 0031, D5). Content stored before names and
 * notes entered it carries no version and is version 1: it still parses and is never rewritten.
 * Version 2 carries the names and the sentences a file prints, and the contract keeps them, so
 * the hash over the canonical text covers them on both sides.
 */
describe('the content of a package: read by version', () => {
  const stored = {
    periodEnd: '2025-06-30',
    asOf: '2025-08-09',
    status: 'final',
    basis: 'gross',
    lines: [
      {
        ref: 'INV-0007',
        enteredInPeriod: false,
        beginNav: '100',
        contributions: '0',
        distributions: '0',
        gainLoss: '0',
        endNav: '100',
        endNavPeriodEnd: '2025-03-31',
        endNavMarkDate: '2025-03-31',
        recordedQuarterStartNav: '100',
        latestFigureDate: '2025-03-31',
      },
    ],
    movers: ['INV-0007'],
    commentary: [],
    footnotes: [{ ref: 'INV-0007', code: 'stale_valuation' }],
    clientLines: [],
    priorRelease: null,
  };
  const named = {
    ...stored,
    contentVersion: 2,
    names: {
      client: 'Client Alpha Pension',
      lines: {
        'INV-0007': {
          company: 'Tidewater Analytics',
          vehicle: 'Harbor Co-Invest Fund I',
          sponsor: 'Longshore Partners',
        },
      },
    },
    notes: [{ code: 'stale_valuation', text: 'Carried at the mark of {markDate}.' }],
  };

  it('content without contentVersion parses and is version 1', () => {
    const content = reportPackageContent.parse(stored);
    expect(content).toEqual(stored);
    expect(contentVersionOf(content)).toBe(1);
    expect('contentVersion' in content).toBe(false);
  });

  it('content keeps the template it was generated with, by code and version, or that it has none', () => {
    const template = { code: 'client_quarterly_workbook', version: 1 };
    expect(reportPackageContent.parse({ ...named, template }).template).toEqual(template);
    expect(reportPackageContent.parse({ ...named, template: null }).template).toBeNull();
    expect('template' in reportPackageContent.parse(named)).toBe(false);
    expect(
      reportPackageContent.safeParse({ ...named, template: { ...template, version: 1.5 } }).success,
    ).toBe(false);
    expect(
      reportPackageContent.safeParse({ ...named, template: 'client_quarterly_workbook' }).success,
    ).toBe(false);
  });

  it('content of version 2 keeps its names and its notes, and no version it does not know is read', () => {
    const content = reportPackageContent.parse(named);
    expect(content).toEqual(named);
    expect(contentVersionOf(content)).toBe(2);
    expect(reportPackageContent.safeParse({ ...named, contentVersion: 7 }).success).toBe(false);
    expect(reportPackageContent.safeParse({ ...named, contentVersion: 1 }).success).toBe(false);
    const { sponsor: _sponsor, ...unnamed } = named.names.lines['INV-0007'];
    expect(
      reportPackageContent.safeParse({
        ...named,
        names: { ...named.names, lines: { 'INV-0007': unnamed } },
      }).success,
    ).toBe(false);
  });

  it('content of version 3 carries the version of the library each note was cited at, and version 2 none', () => {
    const cited = {
      ...named,
      contentVersion: 3,
      notes: [{ code: 'stale_valuation', version: 2, text: 'Carried at the mark of {markDate}.' }],
    };
    const content = reportPackageContent.parse(cited);
    expect(content).toEqual(cited);
    expect(contentVersionOf(content)).toBe(3);
    // A note of version 3 names its version; a note of version 2 never does.
    const unversioned = { ...cited, notes: named.notes };
    expect(reportPackageContent.safeParse(unversioned).success).toBe(false);
    expect(reportPackageContent.safeParse({ ...named, notes: cited.notes }).success).toBe(false);
    expect(
      reportPackageContent.safeParse({
        ...cited,
        notes: [{ ...cited.notes[0], version: 0 }],
      }).success,
    ).toBe(false);
    // The version of a note is part of the canonical text the content hash is taken over.
    const text = (value: unknown): string => canonicalJson(reportPackageContent.parse(value));
    expect(text({ ...cited, notes: [{ ...cited.notes[0], version: 3 }] })).not.toBe(text(cited));
    // Version 2 reads back with no version on its notes, so its hash is the one on record.
    const [note] = reportPackageContent.parse(named).notes ?? [];
    expect(note).toEqual(named.notes[0]);
    expect(note !== undefined && 'version' in note).toBe(false);
  });

  it('content of version 4 records the realization of each line, its value and its source, and no earlier version does', () => {
    const cited = {
      ...named,
      contentVersion: 3,
      notes: [{ code: 'stale_valuation', version: 1, text: 'Carried at the mark of {markDate}.' }],
    };
    const realized = (realization: unknown) => ({
      ...cited,
      contentVersion: 4,
      lines: cited.lines.map((line) => ({ ...line, realization })),
      files: [],
    });
    const override = { value: 'partial', source: 'override' };
    const content = reportPackageContent.parse(realized(override));
    expect(content).toEqual(realized(override));
    expect(contentVersionOf(content)).toBe(4);
    // None on record is said as such, and is never left out.
    expect(reportPackageContent.parse(realized(null)).lines[0]?.realization).toBeNull();
    expect(reportPackageContent.safeParse({ ...cited, contentVersion: 4 }).success).toBe(false);
    // A value from the closed list, from the record or an override, and nothing else beside them.
    for (const wrong of [
      { value: 'most', source: 'record' },
      { value: 'full', source: 'guess' },
      { ...override, reason: 'The sponsor said so.' },
    ])
      expect(reportPackageContent.safeParse(realized(wrong)).success).toBe(false);
    // A line of an earlier version never carries one.
    const early = { ...cited, lines: cited.lines.map((line) => ({ ...line, realization: null })) };
    expect(reportPackageContent.safeParse(early).success).toBe(false);
    // The realization is part of the canonical text the content hash is taken over.
    const text = (value: unknown): string => canonicalJson(reportPackageContent.parse(value));
    expect(text(realized({ value: 'full', source: 'override' }))).not.toBe(
      text(realized(override)),
    );
  });

  it('content of version 4 records the files the package becomes, by code and version, and no earlier version does', () => {
    const cited = {
      ...named,
      contentVersion: 3,
      notes: [{ code: 'stale_valuation', version: 1, text: 'Carried at the mark of {markDate}.' }],
    };
    const files = [
      { code: 'client_quarterly_workbook', version: 1 },
      { code: 'client_summary_deck', version: 2 },
    ];
    const generated = (listed: unknown) => ({
      ...cited,
      contentVersion: 4,
      lines: cited.lines.map((line) => ({ ...line, realization: null })),
      files: listed,
      template: files[0],
    });
    expect(reportPackageContent.parse(generated(files))).toEqual(generated(files));
    // A package whose spec lists no file for its basis records none, and says so.
    expect(reportPackageContent.parse(generated([])).files).toEqual([]);
    const { files: _none, ...unlisted } = generated(files);
    expect(reportPackageContent.safeParse(unlisted).success).toBe(false);
    expect(
      reportPackageContent.safeParse(generated([{ code: 'client_summary_deck' }])).success,
    ).toBe(false);
    // An earlier version records none: it becomes the files it became before (S25 decision 6).
    expect(reportPackageContent.safeParse({ ...cited, files }).success).toBe(false);
    // The files are part of the canonical text the content hash is taken over.
    const text = (value: unknown): string => canonicalJson(reportPackageContent.parse(value));
    expect(text(generated(files.slice(0, 1)))).not.toBe(text(generated(files)));
  });

  it('content of version 6 names its currency and the rates of a line kept in another, and no earlier version does', () => {
    const before = {
      ...named,
      contentVersion: 5,
      notes: [{ code: 'stale_valuation', version: 2, text: 'Carried at the mark of {markDate}.' }],
      lines: named.lines.map((line) => ({ ...line, realization: null })),
      files: [],
      statistics: [],
    };
    const exchange = {
      from: 'EUR',
      rates: [{ currency: 'EUR', day: '2025-03-31', date: '2025-03-28', dollars: '1.08' }],
      open: [
        { figure: 'contributions', why: 'no_day' },
        { figure: 'endNav', why: 'no_rate' },
      ],
      ratesMissing: [{ currency: 'EUR', days: ['2025-06-30'] }],
      note: 'Kept in EUR and shown in USD at the exchange rates on record.',
    };
    const recorded = {
      ...before,
      contentVersion: 6,
      currency: 'USD',
      lines: before.lines.map((line) => ({ ...line, exchange })),
      priorRelease: { endNav: { 'INV-0007': '100' }, explanations: {}, currency: 'EUR' },
    };
    const content = reportPackageContent.parse(recorded);
    expect(content).toEqual(recorded);
    expect(contentVersionOf(content)).toBe(6);
    // A line in the package's own currency says nothing of any, and neither does its last release.
    const inIts = { ...before, contentVersion: 6, currency: 'EUR' };
    expect(reportPackageContent.parse(inIts)).toEqual(inIts);
    const isRead = (value: unknown): boolean => reportPackageContent.safeParse(value).success;
    // Version 6 names its currency, and version 5 names none.
    expect(isRead({ ...before, contentVersion: 6 })).toBe(false);
    expect(isRead({ ...before, currency: 'USD' })).toBe(false);
    expect(isRead({ ...before, lines: recorded.lines })).toBe(false);
    expect(isRead({ ...before, priorRelease: recorded.priorRelease })).toBe(false);
    // Everything version 5 records beside it.
    const { statistics: _statistics, ...unrecorded } = recorded;
    expect(isRead(unrecorded)).toBe(false);
    for (const wrong of [
      { ...exchange, open: [{ figure: 'gainLoss', why: 'no_rate' }] },
      { ...exchange, open: [{ figure: 'endNav', why: 'guess' }] },
      { ...exchange, rates: [{ ...exchange.rates[0], dollars: 'about one' }] },
      { ...exchange, reason: 'more' },
    ])
      expect(
        isRead({ ...recorded, lines: before.lines.map((line) => ({ ...line, exchange: wrong })) }),
      ).toBe(false);
    // The rates are part of the canonical text the content hash is taken over.
    const text = (value: unknown): string => canonicalJson(reportPackageContent.parse(value));
    const other = {
      ...exchange,
      rates: [{ ...exchange.rates[0], dollars: '1.09' }],
    };
    expect(
      text({ ...recorded, lines: before.lines.map((line) => ({ ...line, exchange: other })) }),
    ).not.toBe(text(recorded));
  });

  it('content of version 5 records each statistic it cites, and an earlier version none', () => {
    const statistic = {
      id: '5a000000-0000-4000-8000-000000000001',
      name: 'co_investments_completed',
      value: '12',
      unit: 'count',
      asOf: '2025-03-31',
      expiresAt: '2030-06-30',
    };
    const notes = [
      { code: 'stale_valuation', version: 2, text: 'Carried at the mark of {markDate}.' },
    ];
    // Everything version 4 records beside it: each line's realization and the files it becomes.
    const recorded = {
      ...named,
      contentVersion: 5,
      notes,
      lines: named.lines.map((line) => ({ ...line, realization: null })),
      files: [{ code: 'vehicle_quarterly_document', version: 2 }],
      statistics: [statistic],
    };
    const content = reportPackageContent.parse(recorded);
    expect(content).toEqual(recorded);
    expect(contentVersionOf(content)).toBe(5);
    // A package that cites none still says so on version 5.
    expect(reportPackageContent.parse({ ...recorded, statistics: [] }).statistics).toEqual([]);
    const { statistics: _statistics, ...unrecorded } = recorded;
    expect(reportPackageContent.safeParse(unrecorded).success).toBe(false);
    // Neither version 3 nor version 4 has statistics.
    expect(
      reportPackageContent.safeParse({ ...named, contentVersion: 3, notes, statistics: [] })
        .success,
    ).toBe(false);
    expect(reportPackageContent.safeParse({ ...recorded, contentVersion: 4 }).success).toBe(false);
    // Version 5 records what version 4 does: no line without its realization, and its files.
    expect(reportPackageContent.safeParse({ ...recorded, lines: named.lines }).success).toBe(false);
    const { files: _files, ...unlisted } = recorded;
    expect(reportPackageContent.safeParse(unlisted).success).toBe(false);
    // Version 5 notes name their library version, as version 3's do.
    expect(reportPackageContent.safeParse({ ...recorded, notes: named.notes }).success).toBe(false);
    for (const bad of [
      { ...statistic, value: 'twelve' },
      { ...statistic, asOf: 'March 31, 2025' },
      { ...statistic, id: 'not-an-id' },
    ])
      expect(reportPackageContent.safeParse({ ...recorded, statistics: [bad] }).success).toBe(
        false,
      );
    // The statistic is part of the canonical text the content hash is taken over.
    const text = (value: unknown): string => canonicalJson(reportPackageContent.parse(value));
    expect(text({ ...recorded, statistics: [{ ...statistic, value: '13' }] })).not.toBe(
      text(recorded),
    );
  });

  it('the canonical text, which the content hash is taken over, changes when a name or the sentence of a note changes', () => {
    const text = (value: unknown): string => canonicalJson(reportPackageContent.parse(value));
    const base = text(named);
    expect(text({ ...named })).toBe(base);
    expect(text({ ...named, names: { ...named.names, client: 'Client Alpha Trust' } })).not.toBe(
      base,
    );
    expect(
      text({
        ...named,
        names: {
          ...named.names,
          lines: { 'INV-0007': { ...named.names.lines['INV-0007'], company: 'Tidewater Data' } },
        },
      }),
    ).not.toBe(base);
    expect(
      text({ ...named, notes: [{ code: 'stale_valuation', text: 'Held at {markDate}.' }] }),
    ).not.toBe(base);
  });

  it('a line whose payments of the quarter are not known says so with null, which is not the zero of a line that says nothing moved', () => {
    const text = (value: unknown): string => canonicalJson(reportPackageContent.parse(value));
    const [line] = stored.lines;
    const unknown = {
      ...stored,
      lines: [{ ...line, contributions: null, distributions: null, gainLoss: null }],
    };
    expect(reportPackageContent.parse(unknown)).toEqual(unknown);
    expect(text(unknown)).not.toBe(text(stored));
    // Content kept before an amount could be null reads back as it was kept, to the last sign, so
    // the hash taken when it was made still holds.
    expect(text(stored)).toBe(canonicalJson(stored));
    expect(text(named)).toBe(canonicalJson(named));
    // A line without the amount at all is no line: the gap is said, never left out.
    const { contributions: _contributions, ...without } = line!;
    expect(reportPackageContent.safeParse({ ...stored, lines: [without] }).success).toBe(false);
  });
});

/*
 * The kept file of an approved package (docs/18 section 18, decision 0031 D10 and D11): the
 * detail lists the files served for it, or says by a reason code why it has none, and one route
 * answers a file's bytes.
 */
describe('the reporting package detail: its files', () => {
  const file = {
    code: 'client_quarterly_workbook',
    templateVersion: 1,
    format: 'xlsx',
    title: 'Quarterly report',
    fileName: '2025-q2-gross-v1.xlsx',
    mediaType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    bytes: 6412,
    sha256: 'a'.repeat(64),
    vehicleRef: null,
  };
  const DOCUMENT = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const DECK = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

  it('lists each file with its template, its name, its size and the SHA-256 of its bytes', () => {
    expect(reportPackageDetail.parse({ ...draft, files: [file] }).files).toEqual([file]);
    expect(
      reportPackageDetail.safeParse({ ...draft, files: [{ ...file, sha256: 'A1' }] }).success,
    ).toBe(false);
    // A workbook, a PDF or a Word document: the formats a writer exists for.
    for (const format of ['pdf', 'docx'])
      expect(
        reportPackageDetail.safeParse({ ...draft, files: [{ ...file, format }] }).success,
      ).toBe(true);
    expect(
      reportPackageDetail.safeParse({ ...draft, files: [{ ...file, format: 'odt' }] }).success,
    ).toBe(false);
    expect(
      reportPackageDetail.safeParse({ ...draft, files: [{ ...file, bytes: 0 }] }).success,
    ).toBe(false);
    const { files: _files, ...without } = draft;
    expect(reportPackageDetail.safeParse(without).success).toBe(false);
  });

  it('says which vehicle a file is for by its place among the vehicles, never by a name', () => {
    const document = { ...file, code: 'vehicle_quarterly_document', format: 'docx' };
    const parse = (vehicleRef: unknown) =>
      reportPackageDetail.safeParse({ ...draft, files: [{ ...document, vehicleRef }] }).success;
    expect([parse('1'), parse('12'), parse(null)]).toEqual([true, true, true]);
    expect([parse('0'), parse('01'), parse('Harbor Fund'), parse(1), parse('')]).toEqual(
      Array.from({ length: 5 }, () => false),
    );
    // Every file says whether it is of the whole package: the key is never left out.
    const { vehicleRef: _ref, ...unsaid } = file;
    expect(reportPackageDetail.safeParse({ ...draft, files: [unsaid] }).success).toBe(false);
    expect(reportPackageFileQuery.parse({})).toEqual({});
    expect(reportPackageFileQuery.parse({ vehicle: '2' })).toEqual({ vehicle: '2' });
    for (const bad of [{ vehicle: 'Harbor Fund' }, { vehicle: '0' }, { code: 'x' }])
      expect(reportPackageFileQuery.safeParse(bad).success).toBe(false);
  });

  it('says why a package has no file by one of four reason codes, and by nothing else', () => {
    for (const reason of ['net_basis', 'content_before_files', 'too_large', 'template_missing'])
      expect(reportPackageDetail.parse({ ...draft, fileRefusal: reason }).fileRefusal).toBe(reason);
    expect(reportPackageDetail.safeParse({ ...draft, fileRefusal: 'no_reason' }).success).toBe(
      false,
    );
  });

  it('the file route is read by the roles of the list route and answers a workbook or a document, not JSON', () => {
    const list = REPORTING_ROUTES.find(
      (r) => r.method === 'GET' && r.path.endsWith('/report-packages'),
    );
    const route = REPORTING_ROUTES.find((r) => r.path.endsWith('/files/{code}'));
    expect(route?.method).toBe('GET');
    expect(route?.path).toBe('/api/v1/report-packages/{id}/files/{code}');
    expect(route?.roles).toEqual(list?.roles);
    expect(route?.responseContentType).toEqual([file.mediaType, DOCUMENT, DECK]);
    expect(route?.query).toBe(reportPackageFileQuery);
    expect(route?.idempotent).toBeUndefined();
  });

  it('lists each file a package in review will have, named and typed, with no size and no hash: a review copy is never kept', () => {
    const { bytes: _bytes, sha256: _sha, ...copy } = file;
    const review = { ...copy, fileName: '2025-q2-gross-v1-review.xlsx' };
    expect(reportPackageDetail.parse({ ...draft, reviewCopies: [review] }).reviewCopies).toEqual([
      review,
    ]);
    // What only a kept file has is not carried, and nothing a file must say is left out.
    expect(
      reportPackageDetail.parse({ ...draft, reviewCopies: [{ ...review, sha256: 'a'.repeat(64) }] })
        .reviewCopies[0],
    ).not.toHaveProperty('sha256');
    const { vehicleRef: _ref, ...unsaid } = review;
    expect(reportPackageDetail.safeParse({ ...draft, reviewCopies: [unsaid] }).success).toBe(false);
    const { reviewCopies: _copies, ...without } = draft;
    expect(reportPackageDetail.safeParse(without).success).toBe(false);
  });

  it('names each file a package will become before its approval by its title, format and vehicle, with no name, size or hash (S25 decision 8)', () => {
    const { bytes: _bytes, sha256: _sha, fileName: _name, mediaType: _type, ...planned } = file;
    const deck = {
      ...planned,
      code: 'client_summary_deck',
      format: 'pptx',
      title: 'Quarterly summary',
    };
    expect(
      reportPackageDetail.parse({ ...draft, plannedFiles: [planned, deck] }).plannedFiles,
    ).toEqual([planned, deck]);
    // A name comes with a lock and a size with the bytes: neither is known before the approval.
    expect(
      reportPackageDetail.parse({ ...draft, plannedFiles: [{ ...planned, fileName: 'a.xlsx' }] })
        .plannedFiles[0],
    ).not.toHaveProperty('fileName');
    const { vehicleRef: _ref, ...unsaid } = planned;
    expect(reportPackageDetail.safeParse({ ...draft, plannedFiles: [unsaid] }).success).toBe(false);
    const { plannedFiles: _planned, ...without } = draft;
    expect(reportPackageDetail.safeParse(without).success).toBe(false);
  });

  it('the review route is read by the roles of the file route, takes its query and answers the same media types', () => {
    const kept = REPORTING_ROUTES.find((r) => r.path.endsWith('/files/{code}'));
    const route = REPORTING_ROUTES.find((r) => r.path.endsWith('/files/{code}/review'));
    expect(route?.method).toBe('GET');
    expect(route?.path).toBe('/api/v1/report-packages/{id}/files/{code}/review');
    expect(route?.roles).toEqual(kept?.roles);
    expect(route?.query).toBe(reportPackageFileQuery);
    expect(route?.response).toBe(kept?.response);
    expect(route?.responseContentType).toEqual([file.mediaType, DOCUMENT, DECK]);
    expect(route?.idempotent).toBeUndefined();
  });

  it('OpenAPI describes the file as a raw binary body: its media type and a schema with no type', () => {
    const doc = buildOpenApi('test') as unknown as {
      paths: Record<
        string,
        {
          get?: {
            responses: Record<
              string,
              { content?: Record<string, { schema: Record<string, unknown> }> }
            >;
          };
        }
      >;
    };
    const content =
      doc.paths['/api/v1/report-packages/{id}/files/{code}']?.get?.responses['200']?.content;
    expect(Object.keys(content ?? {})).toEqual([file.mediaType, DOCUMENT, DECK]);
    // A review copy is the same kind of body as the kept file.
    expect(
      doc.paths['/api/v1/report-packages/{id}/files/{code}/review']?.get?.responses['200']?.content,
    ).toEqual(content);
    // OpenAPI 3.1.1, section 4.4.2: raw binary has no `type`; the media type says what it is.
    for (const type of [file.mediaType, DOCUMENT, DECK]) {
      const schema = content?.[type]?.schema;
      expect(schema).toEqual({ contentMediaType: type });
      expect(schema).not.toHaveProperty('type');
      expect(schema).not.toHaveProperty('format');
    }
    // An issue keeps a workbook and a PDF: its file route answers either, each a raw binary body.
    const weekly =
      doc.paths['/api/v1/reports/weekly/issues/{id}/files/{format}']?.get?.responses['200']
        ?.content;
    expect(Object.keys(weekly ?? {})).toEqual([file.mediaType, 'application/pdf']);
    expect(weekly?.['application/pdf']?.schema).toEqual({ contentMediaType: 'application/pdf' });
    expect(weekly?.[file.mediaType]?.schema).toEqual({ contentMediaType: file.mediaType });
  });
});
