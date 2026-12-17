import { z } from 'zod';
import { WORKBOOK_MEDIA_TYPE } from './route.js';
import * as s from './schemas.js';

/*
 * Reporting packages (docs/04 M14, docs/18 section 5, docs/08 section 7): one client report for
 * a quarter and a basis, the snapshot it shows, the findings of the report QA rules and the
 * commands that move it from Draft to Released. Money travels as decimal strings; reasons and
 * explanations are bounded plain text, measured and kept without the spaces around them.
 */

export const REPORT_PACKAGE_STATES = [
  'Draft',
  'Generated',
  'QAFailed',
  'QAPassed',
  'InReview',
  'Approved',
  'Released',
] as const;
export const reportPackageState = z.enum(REPORT_PACKAGE_STATES);
export type ReportPackageState = z.infer<typeof reportPackageState>;

export const reportPackageBasis = z.enum(['gross', 'net']);
export const reportPackageLabel = z.enum(['preliminary', 'final']);

/**
 * What a person writes on a package, a reason or an explanation: 3 to 500 characters once the
 * spaces around it are dropped. Text of spaces is no reason: the record refuses a blank one
 * (migration 0019), so the boundary does first, and a blank explanation never replaces a real one.
 */
const written = s.trimmedText(500).min(3);
const reason = written;
/** A position's number, as it keys an explanation. */
const positionRef = z.string().min(1).max(64);

/** One position of a package for the quarter (QaLine of @pb/report-engine). */
export const reportPackageLine = z.object({
  ref: z.string(),
  enteredInPeriod: z.boolean(),
  beginNav: s.decimalString.nullable(),
  contributions: s.decimalString,
  distributions: s.decimalString,
  gainLoss: s.decimalString.nullable(),
  endNav: s.decimalString.nullable(),
  /**
   * The period the end NAV's mark is for: the quarter end it reports for (a mark dated within a
   * few days of a quarter end reports for it). Earlier than the package's period when it is stale.
   */
  endNavPeriodEnd: s.isoDate.nullable(),
  /** The date of that mark, the day the sponsor closed its books; null when no mark stands behind the end NAV. */
  endNavMarkDate: s.isoDate.nullable(),
  recordedQuarterStartNav: s.decimalString.nullable(),
  latestFigureDate: s.isoDate.nullable(),
  /**
   * From content version 4 (decision 0031, D23): the realization the line shows, the override
   * in force at generation or else the outlook on record then, by its value and where it came
   * from; null when neither was. Never an override's reason. A line of an earlier version has none.
   */
  realization: z
    .object({ value: s.realizationOutlookCode, source: z.enum(['record', 'override']) })
    .strict()
    .nullable()
    .optional(),
});
export type ReportPackageLine = z.infer<typeof reportPackageLine>;

/** The fields of a stored content, before the rule that ties a note's version to the content's. */
/** A template a content names, by its code and version (config/report_templates.json). */
const reportContentFile = z.object({ code: z.string(), version: z.number().int() });

/**
 * A total of a package (docs/08 section 17): a figure, or none and the position numbers of the
 * lines that lack it, in number order (rule 10: never a total over the lines that have it).
 */
export const reportPackageTotal = z
  .object({ value: s.decimalString.nullable(), missing: z.array(z.string()) })
  .strict();
export type ReportPackageTotal = z.infer<typeof reportPackageTotal>;

/** The five money columns of a package's line, each totalled (docs/08 17.1). */
export const reportPackageColumnTotals = z
  .object({
    beginNav: reportPackageTotal,
    contributions: reportPackageTotal,
    distributions: reportPackageTotal,
    gainLoss: reportPackageTotal,
    endNav: reportPackageTotal,
  })
  .strict();
export type ReportPackageColumnTotals = z.infer<typeof reportPackageColumnTotals>;

/** From content version 6 (S17): the column totals, overall and per vehicle, and the client's share (17.1, 17.3). */
export const reportPackageTotals = z
  .object({
    overall: reportPackageColumnTotals,
    /** One entry per vehicle of the lines, by its reference, with the lines it holds. */
    vehicles: z.array(
      z
        .object({
          vehicleRef: z.string(),
          refs: z.array(z.string()),
          totals: reportPackageColumnTotals,
        })
        .strict(),
    ),
    clientShare: reportPackageTotal.extend({ clientRef: z.string() }).strict(),
  })
  .strict();
export type ReportPackageTotals = z.infer<typeof reportPackageTotals>;

/** What a line or a package has made since the first dollar went in (docs/08 17.4, 17.5). */
const sinceInceptionFigures = {
  invested: s.decimalString,
  distributions: s.decimalString,
  totalValue: s.decimalString.nullable(),
  grossMoic: s.decimalString.nullable(),
  moicReason: z.enum(['no_end_nav', 'nothing_invested']).nullable(),
  grossIrr: s.decimalString.nullable(),
  irrFlag: s.irrFlag,
};

/** From content version 6 (S17): each line's since-inception figures, in the lines' order, and their total. */
export const reportPackageSinceInception = z
  .object({
    lines: z.array(z.object({ ref: z.string(), ...sinceInceptionFigures }).strict()),
    total: z.object({ ...sinceInceptionFigures, missing: z.array(z.string()) }).strict(),
  })
  .strict();
export type ReportPackageSinceInception = z.infer<typeof reportPackageSinceInception>;

const reportPackageContentFields = z.object({
  periodEnd: s.isoDate,
  asOf: s.isoDate,
  status: reportPackageLabel.nullable(),
  basis: reportPackageBasis.nullable(),
  lines: z.array(reportPackageLine),
  movers: z.array(z.string()),
  commentary: z.array(z.object({ ref: z.string(), moversKey: z.string() })),
  footnotes: z.array(z.object({ ref: z.string(), code: z.string() })),
  clientLines: z.array(
    z.object({
      clientRef: z.string(),
      ref: z.string(),
      ownershipPct: s.decimalString,
      nav: s.decimalString,
    }),
  ),
  priorRelease: z
    .object({
      endNav: z.record(z.string(), s.decimalString),
      explanations: z.record(z.string(), z.string()),
    })
    .nullable(),
  /**
   * From version 2 (decision 0031, D5) the content carries every word a file prints, written at
   * generation and never read from a live record after: the names below and the sentences of
   * the notes the package cites. Version 3 (Group E) adds to each note the version of the
   * disclosure library it was cited at, version 4 (S24, S25) to each line its realization and
   * to the content the files the package becomes, and version 5 (Group E, S29) the approved
   * statistics the package cites, and version 6 (Group C, S15 and S17) the version of the
   * calculations that made its figures, its totals and its since-inception figures. Content stored before version 2 has none of these and is version 1
   * (contentVersionOf); each is read as it is, never rewritten.
   */
  contentVersion: z
    .union([z.literal(2), z.literal(3), z.literal(4), z.literal(5), z.literal(6)])
    .optional(),
  /**
   * From version 6 (decision 0031, As built: Group C): the `CALC_VERSION` of the calculation
   * library that made the figures (SEC-9.6). Absent before version 6.
   */
  calcVersion: z.string().min(1).max(32).optional(),
  /** From version 6 (S17): the totals of the columns, overall, per vehicle and of the client's share. */
  totals: reportPackageTotals.optional(),
  /** From version 6 (S17): each line's since-inception figures and their total. */
  sinceInception: reportPackageSinceInception.optional(),
  names: z
    .object({
      client: z.string(),
      /** By position number: the company, the vehicle that holds the position and the sponsor. */
      lines: z.record(
        z.string(),
        z.object({ company: z.string(), vehicle: z.string(), sponsor: z.string() }),
      ),
    })
    .optional(),
  /**
   * One sentence per code; the stale footnote's keeps its mark date placeholder. From version 3
   * on each names the version of the library it was cited at; on version 2 none does.
   */
  notes: z
    .array(
      z.object({ code: z.string(), version: z.number().int().min(1).optional(), text: z.string() }),
    )
    .optional(),
  /**
   * The template the package's first file is made from, by code and version (decision 0031,
   * D6), chosen at generation. On versions 2 and 3 the one template the content names, the
   * highest version that serves the basis, beside which its other files were made; from
   * version 4 the first of `files`. Null when there is none (a net package); absent on content
   * generated before templates, which names none either.
   */
  template: reportContentFile.nullable().optional(),
  /**
   * From version 4 (S25 decision 7): the files the package becomes, each a template by code and
   * version, in the order they are made, chosen at generation by the client's spec
   * (config/client_reports.json); the approval makes exactly these, whatever versions the
   * templates hold later. Empty when the spec lists none for the basis, as for every net
   * package. An earlier version records none and becomes the files it became before.
   */
  files: z.array(reportContentFile).optional(),
  /**
   * From version 5 (decision 0031, As built: Group E, decision 4): each approved statistic the
   * package's files cite, as it was cited at generation, by id, name, value, unit, as-of date and
   * expiry; an empty list when they cite none. Absent before version 5.
   */
  statistics: z
    .array(
      z.object({
        id: s.uuid,
        name: z.string(),
        value: s.decimalString,
        unit: z.string(),
        asOf: s.isoDate,
        expiresAt: s.isoDate,
      }),
    )
    .optional(),
});

/**
 * The snapshot a package shows (QaSnapshot of @pb/report-engine), stored on the package. A note
 * names the version of the library it was cited at from content version 3 on, a line its
 * realization and the content its files from version 4 on, the content the statistics it cites
 * from version 5 on, and the calculation version from version 6 on; content of an earlier
 * version carries none of them.
 */
export const reportPackageContent = reportPackageContentFields.superRefine((content, ctx) => {
  const version = content.contentVersion ?? 1;
  const cited = version >= 3;
  for (const [i, note] of (content.notes ?? []).entries())
    if ((note.version !== undefined) !== cited)
      ctx.addIssue({
        code: 'custom',
        path: ['notes', i, 'version'],
        message: cited
          ? 'A note of content version 3 or later names the version of the library it was cited at'
          : 'Only a note of content version 3 or later names a version of the library',
      });
  const realized = version >= 4;
  for (const [i, line] of content.lines.entries())
    if ((line.realization !== undefined) !== realized)
      ctx.addIssue({
        code: 'custom',
        path: ['lines', i, 'realization'],
        message: realized
          ? 'A line of content version 4 or later records its realization, or null for none'
          : 'Only a line of content version 4 or later records a realization',
      });
  if ((content.files !== undefined) !== realized)
    ctx.addIssue({
      code: 'custom',
      path: ['files'],
      message: realized
        ? 'Content of version 4 or later records the files the package becomes, or none'
        : 'Only content of version 4 or later records the files the package becomes',
    });
  if ((content.calcVersion !== undefined) !== version >= 6)
    ctx.addIssue({
      code: 'custom',
      path: ['calcVersion'],
      message:
        version >= 6
          ? 'Content of version 6 records the version of the calculations that made its figures'
          : 'Only content of version 6 or later records a calculation version',
    });
  for (const field of ['totals', 'sinceInception'] as const)
    if ((content[field] !== undefined) !== version >= 6)
      ctx.addIssue({
        code: 'custom',
        path: [field],
        message:
          version >= 6
            ? 'Content of version 6 records its totals and since-inception figures'
            : 'Only content of version 6 or later records totals and since-inception figures',
      });
  if ((content.statistics !== undefined) !== version >= 5)
    ctx.addIssue({
      code: 'custom',
      path: ['statistics'],
      message:
        version >= 5
          ? 'Content of version 5 or later records the statistics it cites, if only as an empty list'
          : 'Only content of version 5 or later records statistics',
    });
});
export type ReportPackageContent = z.infer<typeof reportPackageContent>;

/** The version of a stored content: 1 when it names none (content from before names and notes). */
export function contentVersionOf(
  content: Pick<ReportPackageContent, 'contentVersion'>,
): 1 | 2 | 3 | 4 | 5 | 6 {
  return content.contentVersion ?? 1;
}

/** One finding of one QA run; `override` is set when an approver overrode a finding that failed. */
export const qaFindingRow = z.object({
  id: s.uuid,
  runNo: z.number().int(),
  rule: z.string(),
  entityRef: z.string(),
  expected: z.string().nullable(),
  actual: z.string().nullable(),
  passed: z.boolean(),
  detail: z.string(),
  override: z.object({ reason: z.string(), approver: s.person, at: z.string() }).nullable(),
});
export type QaFindingRow = z.infer<typeof qaFindingRow>;

export const reportPackageRow = z.object({
  id: s.uuid,
  client: z.object({ id: s.uuid, name: z.string() }),
  periodEnd: s.isoDate,
  asOf: s.isoDate,
  basis: reportPackageBasis,
  label: reportPackageLabel,
  version: z.number().int(),
  state: reportPackageState,
  preparedBy: s.person,
  reviewer: s.person.nullable(),
  approvedAt: z.string().nullable(),
  releasedAt: z.string().nullable(),
  /** The latest QA run: how many findings it has, how many failed and how many of those are overridden. */
  qa: z.object({
    runNo: z.number().int().nullable(),
    findings: z.number().int(),
    failed: z.number().int(),
    overridden: z.number().int(),
  }),
  rowVersion: z.number().int(),
});
export type ReportPackageRow = z.infer<typeof reportPackageRow>;

export const reportPackageList = z.object({ items: z.array(reportPackageRow) });
export type ReportPackageList = z.infer<typeof reportPackageList>;

/**
 * One generation run of a package, as its change log lists it (rpt.package.change_log): when it
 * ran, who ran it and what it counted. A generate and every regenerate is a run; the override of
 * failed checks, the submission, the approval and the release are in the audit trail, not here.
 */
export const reportPackageRun = z.object({
  at: z.string(),
  by: s.person,
  runNo: z.number().int(),
  /** How many positions the run's snapshot has. */
  lines: z.number().int(),
  /** How many findings the run's QA wrote, and how many of them failed. */
  findings: z.number().int(),
  failed: z.number().int(),
});
export type ReportPackageRun = z.infer<typeof reportPackageRun>;

/**
 * An element of a package a person may override (decision 0031 D23): the kind a template of the
 * package's files marks and the position it names by number, as the content keys its lines
 * ("realization:INV-0001"). The same shape as rpt.override.element_id.
 */
export const reportOverrideElement = z.string().regex(/^[a-z][a-z_]*:[^\s/]{1,64}$/);

/**
 * The element of an override route's path: the shape above, and no control character, which the
 * database refuses in text (review of merged work, issue 67, finding 11). Checked at the boundary,
 * so a path the contract does not take is a 400 on its path, never an internal error.
 */
export const reportOverridePath = z
  .object({
    // eslint-disable-next-line no-control-regex -- the rule is exactly "no control character"
    elementId: reportOverrideElement.regex(/^[^\x00-\x1f\x7f]*$/, 'A control character'),
  })
  .strict();

/** A value of an element's closed list as config names it: a word, such as an outlook. */
export const reportOverrideValue = z.string().regex(/^[a-z][a-z_]{0,31}$/);

/**
 * An override set or withdrawn, as the package's change log lists it beside its runs (docs/18
 * section 19, decision 0031 D23): when, who by name, the element and the value. Whoever set or
 * withdrew one prepared the package (SEC-5.6), and one newer than the latest run takes effect
 * at the next. Its reason is on the override itself.
 */
export const reportPackageOverrideEntry = z.object({
  at: z.string(),
  by: s.person,
  override: z.enum(['set', 'withdraw']),
  elementId: reportOverrideElement,
  value: reportOverrideValue,
});
export type ReportPackageOverrideEntry = z.infer<typeof reportPackageOverrideEntry>;

/** One entry of a package's change log: a generation run, or an override set or withdrawn. */
export const reportPackageLogEntry = z.union([reportPackageRun, reportPackageOverrideEntry]);
export type ReportPackageLogEntry = z.infer<typeof reportPackageLogEntry>;

/** Whether an entry of a package's change log is a generation run. */
export function isPackageRun(entry: ReportPackageLogEntry): entry is ReportPackageRun {
  return 'runNo' in entry;
}

/**
 * An override of one element of a package (rpt.override, docs/18 section 19): its value and its
 * reason, who set it and when, and its withdrawal with a reason of its own. Everyone who reads
 * the package reads the reasons, as a send back's; no file ever shows one.
 */
export const reportPackageOverride = z.object({
  elementId: reportOverrideElement,
  value: reportOverrideValue,
  reason: z.string(),
  setBy: s.person,
  setAt: z.string(),
  withdrawn: z.object({ by: s.person, at: z.string(), reason: z.string() }).nullable(),
});
export type ReportPackageOverride = z.infer<typeof reportPackageOverride>;

/**
 * One send back of a package to Draft (docs/18 section 5, decision 0031 D18), as its detail
 * lists it (rpt.package.send_backs): when, who by name, the state it left and the reason. The
 * page shows the reason to everyone who reads the package; the audit trail keeps it as well.
 */
export const reportPackageSendBack = z.object({
  at: z.string(),
  by: s.person,
  from: z.enum(['QAPassed', 'InReview', 'Approved']),
  reason: z.string(),
});
export type ReportPackageSendBack = z.infer<typeof reportPackageSendBack>;

/**
 * Why a package has no file (docs/18 section 18): its basis is one no template serves, its
 * content was stored before names and notes, the file is over the size limit of config, or the
 * content names no template the templates file holds. The codes are the renderer's own.
 */
export const reportFileRefusal = z.enum([
  'net_basis',
  'content_before_files',
  'too_large',
  'template_missing',
]);
export type ReportFileRefusal = z.infer<typeof reportFileRefusal>;

/**
 * The vehicle a file of one vehicle is for: its place among the vehicles of the package's
 * content, from 1 in the order the content's lines first name each, as digits. A place and
 * never a name: a vehicle held for one client alone may be named after that client.
 */
export const reportFileVehicleRef = z.string().regex(/^[1-9][0-9]*$/);

/**
 * One kept file of a package (rpt.report_file, decision 0031 D10): made at the approval, from
 * one template version, and never changed. The bytes come from the file route; the template's
 * code is the last part of that route's path, and a file of one vehicle is asked for with its
 * `vehicleRef` in the query. A file of the whole package (the workbook) has no vehicle.
 */
export const reportPackageFile = s.reportFile.extend({
  vehicleRef: reportFileVehicleRef.nullable(),
});
export type ReportPackageFile = z.infer<typeof reportPackageFile>;

/**
 * A file a package in review will have at its approval (decision 0031, D19), named before any
 * bytes are made. Its review copy comes from the review route, rendered on request from the
 * package's stored content by the renderer of the kept file; it is never kept, so it has no size
 * and no hash on record.
 */
export const reportPackageReviewCopy = reportPackageFile.omit({ bytes: true, sha256: true });
export type ReportPackageReviewCopy = z.infer<typeof reportPackageReviewCopy>;

/**
 * A file a package will become at its approval, as its page names it before then (decision 0031,
 * S25 decision 8): the template, its version and format, its title and the vehicle of a file
 * made for one, from the package's latest content. A name comes with the approval's lock and a
 * size with the bytes, so neither is told.
 */
export const reportPackagePlannedFile = reportPackageFile.pick({
  code: true,
  templateVersion: true,
  format: true,
  title: true,
  vehicleRef: true,
});
export type ReportPackagePlannedFile = z.infer<typeof reportPackagePlannedFile>;

/** The query of a package's file route: the vehicle of a file made for one, and nothing for a file of the whole package. */
export const reportPackageFileQuery = z
  .object({ vehicle: reportFileVehicleRef.optional() })
  .strict();
export type ReportPackageFileQuery = z.infer<typeof reportPackageFileQuery>;

/**
 * The body of a file route: the kept bytes, as they were made. A workbook or a Word document on
 * a package's route, a workbook or a PDF on a weekly issue's: each route names its media types.
 */
export const reportFileBytes = z
  .instanceof(Uint8Array)
  .meta({ contentMediaType: WORKBOOK_MEDIA_TYPE });

/**
 * A person's record that a kept file of a Released package was sent to someone on a day
 * (rpt.distribution_log, decision 0031 D27): the file by its template code and vehicle, its
 * format and name, the package's version and the file's SHA-256 as the record keeps them, who it
 * was sent to as the recorder wrote it (personal data, never in an event or a log line), the day,
 * a note, and who recorded it and when. The product sends nothing.
 */
export const reportPackageDistribution = z
  .object({
    id: s.uuid,
    code: z.string(),
    vehicleRef: reportFileVehicleRef.nullable(),
    format: s.reportFile.shape.format,
    fileName: z.string(),
    version: z.number().int(),
    sha256: s.reportFile.shape.sha256,
    recipient: z.string(),
    sentOn: s.isoDate,
    note: z.string().nullable(),
    recordedBy: s.person,
    recordedAt: z.string(),
  })
  .strict();
export type ReportPackageDistribution = z.infer<typeof reportPackageDistribution>;

/**
 * Recording a distribution: the file sent, named as its file route names it (the template's code
 * and, for a file of one vehicle, the vehicle's place), who it was sent to, the day and a note.
 * The server takes the package's version and the file's hash from the records, never from here.
 */
export const reportDistributionBody = z
  .object({
    code: s.filterText,
    vehicle: reportFileVehicleRef.optional(),
    recipient: s.trimmedText(120).min(1),
    sentOn: s.isoDate,
    note: s.trimmedText(500).min(1).optional(),
  })
  .strict();
export type ReportDistributionBody = z.infer<typeof reportDistributionBody>;

export const reportPackageDetail = reportPackageRow.extend({
  correctionReason: z.string().nullable(),
  /** SHA-256 of the approved content, hex. */
  contentHash: z.string().nullable(),
  releasedBy: s.person.nullable(),
  content: reportPackageContent.nullable(),
  /** The findings of the latest run, failed first. */
  findings: z.array(qaFindingRow),
  tieOutExplanations: z.record(z.string(), z.string()),
  /** The generation runs and the overrides set or withdrawn, in the order they happened. */
  changeLog: z.array(reportPackageLogEntry),
  /** The send backs to Draft, in the order they happened. */
  sendBacks: z.array(reportPackageSendBack),
  /** The overrides of the package's elements, live and withdrawn, in the order they were set. */
  overrides: z.array(reportPackageOverride),
  /** The files of the package's approval, by code and then by vehicle; none before it is Approved. */
  files: z.array(reportPackageFile),
  /** Who was sent which file of a Released package and when, in the order they were sent; none before it is Released. */
  distributions: z.array(reportPackageDistribution),
  /** Why the package has no file and can have none as it stands; null when it has or may have one. */
  fileRefusal: reportFileRefusal.nullable(),
  /** The files the package will have at approval, each with a review copy: at QA passed and In review only, by code and then by vehicle. */
  reviewCopies: z.array(reportPackageReviewCopy),
  /**
   * The files the package will become at its approval, from Generated to In review, by code and
   * then by vehicle: none in Draft, none from Approved on and none for a content that can have no
   * file (S25 decision 8).
   */
  plannedFiles: z.array(reportPackagePlannedFile),
});
export type ReportPackageDetail = z.infer<typeof reportPackageDetail>;

export const reportPackageCreateBody = z
  .object({
    clientId: s.uuid,
    /** A calendar quarter end. */
    periodEnd: s.isoDate,
    /** The date the figures are read as of; the API's own date when left out. */
    asOf: s.isoDate.optional(),
    basis: reportPackageBasis,
    label: reportPackageLabel,
    /** Required when a Released package exists for the client, period and basis: this one corrects it. */
    correctionReason: reason.optional(),
  })
  .strict();
export type ReportPackageCreateBody = z.infer<typeof reportPackageCreateBody>;

/** Why a begin NAV differs from the last released package, by position number. */
const explanations = z.record(positionRef, written);

/**
 * The commands of docs/18 section 5. generate and regenerate build the snapshot and run the QA
 * rules in one step (the QA outcome is the system's, never the caller's to state); overrideQa is
 * the approver's, with a reason; approve is refused to the preparer (SEC-5.6); sendBack returns
 * the package to Draft, with a reason under the override's rule.
 */
export const reportPackageCommandBody = z.discriminatedUnion('command', [
  z.object({ command: z.literal('generate'), explanations: explanations.optional() }).strict(),
  z.object({ command: z.literal('regenerate'), explanations: explanations.optional() }).strict(),
  z.object({ command: z.literal('overrideQa'), reason }).strict(),
  z.object({ command: z.literal('submit') }).strict(),
  z.object({ command: z.literal('approve') }).strict(),
  z.object({ command: z.literal('release') }).strict(),
  z.object({ command: z.literal('sendBack'), reason }).strict(),
]);
export type ReportPackageCommandBody = z.infer<typeof reportPackageCommandBody>;

/**
 * Setting an override of an element of a package (docs/18 section 19): a value of the closed
 * list a template of the package's files gives the element's kind, and the reason. It shows in
 * the files from the next generation on.
 */
export const reportOverrideSetBody = z.object({ value: reportOverrideValue, reason }).strict();
export type ReportOverrideSetBody = z.infer<typeof reportOverrideSetBody>;

/** Withdrawing the live override of an element: the reason. */
export const reportOverrideWithdrawBody = z.object({ reason }).strict();
export type ReportOverrideWithdrawBody = z.infer<typeof reportOverrideWithdrawBody>;
