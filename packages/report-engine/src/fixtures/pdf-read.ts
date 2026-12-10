import { readPdf } from '@pb/pdf';
import type { PdfDocument, PdfRun } from '@pb/pdf';
import { nodeInflate } from '@pb/pdf/node';
import { pdfSections } from '../pdf-geometry.js';
import type { ReportTemplate } from '../template.js';
import { FIXED_ISSUE, FIXED_ISSUE_V2 } from './weekly-content.js';
import type { FixtureContentV1, FixtureContentV2 } from './weekly-content.js';

/*
 * What the PDF tests read back from a produced file: its pages, and what stands in one column
 * of a section's table.
 */

export const readBack = (bytes: Uint8Array): Promise<PdfDocument> =>
  readPdf(bytes, { inflate: nodeInflate });

/** What stands in one column of a section's table, run by run, read back from the file. */
export async function columnOf(
  bytes: Uint8Array,
  template: ReportTemplate,
  name: string,
  column: number,
): Promise<string[]> {
  const section = pdfSections(await readBack(bytes), template).find((s) => s.name === name);
  const header = section?.header[column];
  if (section === undefined || header === undefined) throw new Error(`no column of ${name}`);
  const near = (a: number, b: number): boolean => Math.abs(a - b) < 0.01;
  // A cell starts where its column's header starts, or ends where it ends (a figure).
  const inColumn = (run: PdfRun): boolean =>
    near(run.x, header.x) || near(run.x + run.width, header.x + header.width);
  return section.body.filter(inColumn).map((run) => run.text);
}

/** A content with enough positions and movers to pass the foot of a page. */
export function longIssue(rows: number): FixtureContentV1 {
  const [line] = FIXED_ISSUE.lines;
  const [mover] = FIXED_ISSUE.report.movers;
  if (line === undefined || mover === undefined) throw new Error('the fixture has no row');
  const refs = Array.from({ length: rows }, (_, i) => `INV-${String(1000 + i)}`);
  return {
    ...FIXED_ISSUE,
    lines: refs.map((ref) => ({ ...line, ref })),
    report: {
      ...FIXED_ISSUE.report,
      movers: refs.map((ref, i) => ({
        ...mover,
        investmentNumber: ref,
        fairValue: `${String(1000000 + i)}.25`,
      })),
    },
  };
}

/** A content of version 2 whose live deals and schedule, too, pass the foot of a page. */
export function longIssueV2(rows: number): FixtureContentV2 {
  const long = longIssue(rows);
  const { pipeline, schedule } = FIXED_ISSUE_V2.report;
  const [deal] = pipeline.opportunities;
  const [vehicle] = schedule;
  const [line] = vehicle?.lines ?? [];
  if (deal === undefined || vehicle === undefined || line === undefined)
    throw new Error('the fixture has no row');
  return {
    ...FIXED_ISSUE_V2,
    lines: long.lines,
    report: {
      ...FIXED_ISSUE_V2.report,
      movers: long.report.movers,
      pipeline: {
        ...pipeline,
        opportunities: long.lines.map((_, i) => ({ ...deal, name: `Project ${String(i + 1)}` })),
      },
      schedule: [
        { ...vehicle, lines: long.lines.map((l) => ({ ...line, investmentNumber: l.ref })) },
      ],
    },
  };
}
