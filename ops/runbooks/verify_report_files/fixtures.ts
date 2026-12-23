import { createHash } from 'node:crypto';
import { expect } from 'vitest';
import { eq } from 'drizzle-orm';
import { canonicalJson, reportPackageContent, weeklyIssueContent } from '@pb/contracts';
import type { ReportPackageContent, WeeklyIssueContent } from '@pb/contracts';
import { SYSTEM_USER_ID, loadSyntheticDataset, schema, withUserContext } from '@pb/db';
import type { DbHandle } from '@pb/db';
import { fileLockOf, issueLockOf, weeklyTemplatesOf } from '@pb/report-engine';
import { generateDataset } from '@pb/synthetic';
import type { ReportFileRenderers } from './verify_report_files.js';

/*
 * Test fixtures of verify_report_files, imported by its tests and never by the runbook: the
 * seeded database of the tests (the small synthetic profile the API's tests load), with
 * approvals, send backs and a weekly issue added the way their system steps make them. Each file
 * is made by the one renderer from the stored content with the lock of its approval or issue,
 * and kept as the system actor through the table's guard. Names are fictional.
 */

export const WORKBOOK = 'client_quarterly_workbook';
export const DOCUMENT = 'vehicle_quarterly_document';
export const DECK = 'client_summary_deck';
export const FUND_ONE = 'Driftwood Co-Invest Fund I';
export const FUND_TWO = 'Driftwood Continuation Fund II';
export const CLIENT_NAME = 'Kestrel Harbour Pension Plan';
export const COMPANIES = ['Alderbank Foods', 'Brackenridge Tools'] as const;
/**
 * The as-of date of the weekly issue whose files were made from each version of the weekly
 * templates: one issue a date.
 */
const WEEKLY_AS_OF = {
  1: '2025-07-11',
  2: '2025-07-18',
  3: '2025-07-25',
  4: '2025-08-01',
} as const;
/**
 * The issue time of the weekly issue made from each version of the weekly templates. Versions 1
 * to 3 print the issue's version and name their files by it; version 4 prints the issue time to
 * the second and names its files by it, so its issue is made at a time with seconds in it.
 */
const WEEKLY_ISSUED_AT = {
  1: 'T16:00:00.000Z',
  2: 'T16:00:00.000Z',
  3: 'T16:00:00.000Z',
  4: 'T16:04:27.000Z',
} as const;
const WEEKLY_PERIOD_END = '2025-06-30';
/** The live stages of a deal, Sourced to Closing, in pipeline order. */
const LIVE_STAGES = [
  'Sourced',
  'Screening',
  'Prescreen',
  'Diligence',
  'IC',
  'Approved',
  'Closing',
] as const;
type LiveStage = (typeof LIVE_STAGES)[number];
const isLive = (stage: string): stage is LiveStage =>
  (LIVE_STAGES as readonly string[]).includes(stage);

const SYSTEM = { userId: SYSTEM_USER_ID, roles: ['service'] as const };
const file = schema.reportFile;
const pkg = schema.reportingPackage;
export const sha256 = (data: string | Uint8Array): string =>
  createHash('sha256').update(data).digest('hex');

/** A kept row as the tests name it. */
export interface Kept {
  id: string;
  code: string;
  vehicleRef: string | null;
  fileName: string;
}
type FileRow = typeof file.$inferInsert;
/** A file of an approval, by its template code and its vehicle. */
type Which = [code: string, vehicleRef: string | null];

/** A live deal of the seed behind no wall, with its sponsor's name: the pipeline of a version 2 issue. */
export interface OpenDeal {
  id: string;
  name: string;
  companyName: string;
  sponsorId: string;
  sponsorName: string;
  stage: LiveStage;
  targetCommitment: string | null;
}

export function idOf(
  kept: readonly Kept[],
  code: string,
  vehicleRef: string | null = null,
): string {
  const found = kept.find((k) => k.code === code && k.vehicleRef === vehicleRef);
  if (found === undefined) throw new Error(`no kept ${code} ${String(vehicleRef)}`);
  return found.id;
}

/** One line of a quarter that rolls forward: begin NAV plus the gain or loss is the end NAV. */
const line = (
  ref: string,
  periodEnd: string,
  beginNav: string,
  gainLoss: string,
  endNav: string,
) => ({
  ref,
  enteredInPeriod: false,
  beginNav,
  contributions: '0',
  distributions: '0',
  gainLoss,
  endNav,
  endNavPeriodEnd: periodEnd,
  endNavMarkDate: periodEnd,
  recordedQuarterStartNav: beginNav,
  latestFigureDate: periodEnd,
});

/** The messages of a refused operation and of their causes: the database's own is wrapped. */
async function refusal(operation: Promise<unknown>): Promise<string> {
  try {
    await operation;
  } catch (error) {
    const messages: string[] = [];
    for (let at: unknown = error; at instanceof Error; at = at.cause) messages.push(at.message);
    return messages.join(' / ');
  }
  return 'not refused';
}

export class KeptFilesFixture {
  private constructor(
    readonly handle: DbHandle,
    readonly renderers: ReportFileRenderers,
    readonly people: { preparer: string; approver: string; operations: string },
    readonly clientId: string,
    /** Two positions behind no wall, so the approver reads the package of a standing approval. */
    readonly refs: readonly [string, string],
    readonly vehicleId: string,
    /** The first position's id, which the schedule of a version 2 issue names. */
    readonly investmentId: string,
    readonly deal: OpenDeal,
  ) {}

  /** Loads the seeded dataset of the tests into a migrated database. */
  static async seed(handle: DbHandle, renderers: ReportFileRenderers): Promise<KeptFilesFixture> {
    await loadSyntheticDataset(handle, generateDataset({ profile: 'small', seed: 42 }));
    return KeptFilesFixture.of(handle, renderers);
  }

  /** The fixture on a database the seeded dataset of the tests was loaded into before. */
  static of(handle: DbHandle, renderers: ReportFileRenderers): KeptFilesFixture {
    const dataset = generateDataset({ profile: 'small', seed: 42 });
    const first = (role: string): string => {
      const user = dataset.users.find((u) => (u.roles as readonly string[]).includes(role));
      if (user === undefined) throw new Error(`the seed has no ${role}`);
      return user.id;
    };
    const walled = new Set(
      dataset.walls
        .flatMap((w) => w.records.filter((r) => r.entity === 'investment'))
        .map((r) => r.entityId),
    );
    const [one, two] = dataset.investments.filter((i) => !walled.has(i.id));
    const client = dataset.clients[0];
    if (one === undefined || two === undefined || client === undefined)
      throw new Error('the seed has no client or no two open positions');
    const people = {
      preparer: first('investor_relations'),
      approver: first('approver'),
      operations: first('operations'),
    };
    const refs = [one.investmentNumber, two.investmentNumber] as const;
    const walledAny = new Set(dataset.walls.flatMap((w) => w.records.map((r) => r.entityId)));
    const open = (dataset.opportunities ?? []).find(
      (o) => isLive(o.stage) && !walledAny.has(o.id) && !walledAny.has(o.sponsorId),
    );
    const sponsor = dataset.sponsors.find((s) => s.id === open?.sponsorId);
    if (open === undefined || sponsor === undefined || !isLive(open.stage))
      throw new Error('the seed has no live deal behind no wall');
    const deal: OpenDeal = {
      id: open.id,
      name: open.name,
      companyName: open.companyName,
      sponsorId: sponsor.id,
      sponsorName: sponsor.name,
      stage: open.stage,
      targetCommitment: open.targetCommitment ?? null,
    };
    return new KeptFilesFixture(
      handle,
      renderers,
      people,
      client.id,
      refs,
      one.vehicleId,
      one.id,
      deal,
    );
  }

  /** A gross package's content of version 2: two positions in two vehicles, the first moved by its gain. */
  packageContent(periodEnd: string, gainLoss: string, endNav: string): ReportPackageContent {
    const [one, two] = this.refs;
    return {
      periodEnd,
      asOf: '2025-08-08',
      status: 'final',
      basis: 'gross',
      lines: [
        line(one, periodEnd, '4000000.00', gainLoss, endNav),
        line(two, periodEnd, '2500000.00', '100000.00', '2600000.00'),
      ],
      movers: [one],
      commentary: [],
      footnotes: [],
      clientLines: [],
      priorRelease: null,
      contentVersion: 2,
      names: {
        client: CLIENT_NAME,
        lines: {
          [one]: { company: COMPANIES[0], vehicle: FUND_ONE, sponsor: 'Seawall Capital' },
          [two]: { company: COMPANIES[1], vehicle: FUND_TWO, sponsor: 'Seawall Capital' },
        },
      },
      notes: [
        {
          code: 'classification',
          text: 'Highly Confidential: client data, prepared for the client named in this package.',
        },
        { code: 'basis_gross', text: 'These figures are gross of fees and carry.' },
      ],
      template: { code: WORKBOOK, version: 1 },
    };
  }

  /**
   * A weekly issue's content: one position held, one vehicle, no notice. Version 2 adds the
   * pipeline (one open deal, listed with its sponsor) and the schedule (the one position).
   */
  private weeklyContent(contentVersion: 1 | 2, asOf: string): WeeklyIssueContent {
    const first: Extract<WeeklyIssueContent, { contentVersion: 1 }> = {
      contentVersion: 1,
      lines: [{ ref: this.refs[0], companyName: COMPANIES[0], vehicleName: FUND_ONE, held: true }],
      commitments: [],
      notes: [
        {
          code: 'classification',
          text: 'Highly Confidential: internal report, prepared for the investment team.',
        },
      ],
      words: { irrNotMeaningful: 'NM' },
      report: {
        asOf,
        periodEnd: WEEKLY_PERIOD_END,
        preparedFor: 'Wren Calloway',
        calcVersion: 'calc-test-1',
        summary: {
          count: 1,
          activeInvestments: 1,
          invested: '4000000.00',
          distributions: null,
          nav: '4400000.00',
          dpi: null,
          rvpi: '1.1',
          tvpi: '1.1',
          grossMoic: '1.1',
          grossIrr: null,
          irrFlag: null,
        },
        byVehicle: [
          {
            vehicleId: this.vehicleId,
            vehicleName: FUND_ONE,
            vehicleType: 'co_invest_fund',
            count: 1,
            invested: '4000000.00',
            distributions: null,
            nav: '4400000.00',
            grossMoic: '1.1',
          },
        ],
        movers: [],
        staleValuations: [],
        capitalActivity: [],
        commentary: {
          paragraphs: ['The portfolio holds one active investment.'],
          source: 'template',
          aiDraft: false,
        },
        footnotes: [],
      },
    };
    if (contentVersion === 1) return first;
    const { deal } = this;
    return {
      ...first,
      contentVersion: 2,
      opportunities: [deal.id],
      sponsors: [deal.sponsorId],
      report: {
        ...first.report,
        pipeline: {
          activityDays: 7,
          stages: LIVE_STAGES.map((stage) => ({
            stage,
            count: stage === deal.stage ? 1 : 0,
            totals:
              stage === deal.stage && deal.targetCommitment !== null
                ? [{ currency: 'USD', total: deal.targetCommitment }]
                : [],
            unrecorded: stage === deal.stage && deal.targetCommitment === null ? 1 : 0,
          })),
          opportunities: [
            {
              opportunityId: deal.id,
              name: deal.name,
              companyName: deal.companyName,
              sponsorName: deal.sponsorName,
              sponsorId: deal.sponsorId,
              dealTypeLabel: 'Co-investment',
              stage: deal.stage,
              targetCommitment: deal.targetCommitment,
              currency: 'USD',
              stageEnteredOn: '2025-06-02',
              daysInStage: 46,
              agingDays: 30,
              aging: true,
            },
          ],
          moves: [],
        },
        schedule: [
          {
            vehicleId: this.vehicleId,
            vehicleName: FUND_ONE,
            lines: [
              {
                investmentId: this.investmentId,
                investmentNumber: this.refs[0],
                companyName: COMPANIES[0],
                invested: '4000000.00',
                distributions: null,
                nav: '4400000.00',
                grossMoic: '1.1',
                grossIrr: null,
                irrFlag: null,
              },
            ],
          },
        ],
      },
    };
  }

  /** Keeps rows as the system steps do: as the system actor, through the insert guard. */
  private keep(rows: FileRow[]): Promise<Kept[]> {
    return withUserContext(this.handle.db, SYSTEM, (tx) =>
      tx.insert(file).values(rows).returning(),
    );
  }

  /**
   * Keeps one row whose SHA-256 is not that of its bytes. The table's insert guard refuses such
   * a row (migration 0028), as the first lines show for the system actor, its one writer, so the
   * test plants it the one way left: as the database's owner, with that trigger switched off for
   * this insert and on again after. No application role can do this; it stands for a fault
   * below the application, such as bytes damaged in storage.
   */
  private async keepWithWrongHash(row: FileRow): Promise<Kept> {
    const wrong = { ...row, sha256: sha256('bytes that are not these') };
    expect(await refusal(this.keep([wrong]))).toMatch(/the hash given is not theirs/);
    await this.handle.exec('alter table rpt.report_file disable trigger guard_file');
    try {
      const [kept] = await this.handle.db.insert(file).values(wrong).returning();
      if (kept === undefined) throw new Error('the row was not kept');
      return kept;
    } finally {
      await this.handle.exec('alter table rpt.report_file enable trigger guard_file');
    }
  }

  /** A Draft package of the seeded client for a quarter, of a version (a second one says why). */
  async draftPackage(periodEnd: string, version = 1): Promise<string> {
    const [row] = await this.handle.db
      .insert(pkg)
      .values({
        clientId: this.clientId,
        periodEnd,
        asOf: '2025-08-08',
        basis: 'gross',
        label: 'final',
        version,
        correctionReason: version === 1 ? null : 'A mark was corrected after release',
        preparedBy: this.people.preparer,
      })
      .returning();
    if (row === undefined) throw new Error('the package was not made');
    return row.id;
  }

  /**
   * An approval as the package's system step makes it (approve in apps/api packages.service):
   * the package Approved with the SHA-256 of its content's canonical JSON and the approval
   * time, then every file the one renderer makes from the content as the contract reads it,
   * with the lock of that approval, kept. `alter` keeps one file's bytes changed by one byte,
   * with the hash of what is kept, so the guard takes it; `wrongHash` keeps one file under a
   * hash not its own. `lock` is what the files are made with in place of the approval's own time
   * or of UTC.
   */
  async approve(
    id: string,
    content: ReportPackageContent,
    approvedAt: string,
    {
      lock = {},
      ...faults
    }: { alter?: Which; wrongHash?: Which; lock?: { zone?: string; approvedAt?: string } } = {},
  ): Promise<Kept[]> {
    const contentHash = sha256(canonicalJson(content));
    const [record] = await this.handle.db
      .update(pkg)
      .set({
        state: 'Approved',
        content,
        contentHash,
        approvedAt: new Date(approvedAt),
        reviewerId: this.people.approver,
        submittedBy: this.people.preparer,
      })
      .where(eq(pkg.id, id))
      .returning();
    if (record === undefined) throw new Error('no such package');
    const made = this.renderers.packageFiles(
      reportPackageContent.parse(content),
      this.renderers.templates,
      fileLockOf({ version: record.version, contentHash, approvedAt, zone: 'UTC', ...lock }),
    );
    if ('refused' in made) throw new Error(`refused: ${made.refused}`);
    const is = (which: Which | undefined, f: { code: string; vehicleRef: string | null }) =>
      which?.[0] === f.code && which[1] === f.vehicleRef;
    const rows = made.map((f): [FileRow, boolean] => {
      const bytes = is(faults.alter, f)
        ? f.bytes.map((b, i) => (i === 200 ? b ^ 0xff : b))
        : f.bytes;
      const row: FileRow = {
        packageId: id,
        code: f.code,
        templateVersion: f.templateVersion,
        format: f.format,
        vehicleRef: f.vehicleRef,
        fileName: f.fileName,
        mediaType: f.mediaType,
        byteSize: bytes.length,
        sha256: sha256(bytes),
        contentHash,
        bytes,
        lockedAt: new Date(approvedAt),
      };
      return [row, is(faults.wrongHash, f)];
    });
    const kept = await this.keep(rows.filter(([, wrong]) => !wrong).map(([row]) => row));
    for (const [row] of rows.filter(([, wrong]) => wrong))
      kept.push(await this.keepWithWrongHash(row));
    return kept;
  }

  /**
   * A send back as the package's machine records it: Draft, with the submitter, the reviewer,
   * the approval time and the content hash cleared, and the content kept to generate from.
   */
  async sendBack(id: string): Promise<void> {
    await this.handle.db
      .update(pkg)
      .set({
        state: 'Draft',
        submittedBy: null,
        reviewerId: null,
        approvedAt: null,
        contentHash: null,
      })
      .where(eq(pkg.id, id));
  }

  /**
   * An issue of the weekly report as its system step makes it: the issue, then one file of each
   * weekly template, kept. An issue of content version 1 was made before version 2 of the
   * templates existed, from version 1 of each; one of content version 2 from version 2 before
   * the amendment of D29 (decision 0031), from version 3 after it, and from version 4, the
   * latest, since an issue is named by its issue time and no number (issue 68). An issue made
   * before the amendment kept the count of the positions on record; one made since keeps none
   * (migration 0039), as the system step makes it now. The rows of versions 1 and 2 stand for
   * issues made before that migration: they are written here as the owner of the database, which
   * alone may write a count (the role every request runs as is refused one).
   */
  async issueWeekly(templateVersion: 1 | 2 | 3 | 4): Promise<Kept[]> {
    const asOf = WEEKLY_AS_OF[templateVersion];
    const content = this.weeklyContent(templateVersion === 1 ? 1 : 2, asOf);
    const contentHash = sha256(canonicalJson(content));
    const issuedAt = `${asOf}${WEEKLY_ISSUED_AT[templateVersion]}`;
    const positionsOnRecord = templateVersion <= 2 ? 2 : null;
    const latest = weeklyTemplatesOf(this.renderers.templates);
    expect(latest.map((t) => t.version)).toEqual([4, 4]);
    const templates = latest.map((t) => {
      const kept = this.renderers.templates.templates.find(
        (o) => o.code === t.code && o.version === templateVersion,
      );
      if (kept === undefined)
        throw new Error(`config holds no version ${templateVersion} of ${t.code}`);
      return kept;
    });
    const [issue] = await this.handle.db
      .insert(schema.weeklyIssue)
      .values({
        asOf,
        periodEnd: WEEKLY_PERIOD_END,
        version: 1,
        content,
        contentHash,
        positionsHeld: 1,
        positionsOnRecord,
        issuedBy: this.people.operations,
        issuedAt: new Date(issuedAt),
      })
      .returning();
    if (issue === undefined) throw new Error('the issue was not kept');
    const lock = issueLockOf({ version: 1, contentHash, issuedAt, positionsOnRecord });
    const parsed = weeklyIssueContent.parse(content);
    return this.keep(
      templates.map((template): FileRow => {
        const made = this.renderers.weeklyFile(parsed, template, lock);
        if ('refused' in made) throw new Error(`refused: ${made.refused}`);
        return {
          weeklyIssueId: issue.id,
          code: template.code,
          templateVersion: template.version,
          format: template.format,
          fileName: made.fileName,
          mediaType: made.mediaType,
          byteSize: made.bytes.length,
          sha256: sha256(made.bytes),
          contentHash,
          bytes: made.bytes,
          lockedAt: new Date(issuedAt),
        };
      }),
    );
  }
}
