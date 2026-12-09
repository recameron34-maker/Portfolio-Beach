import { readPdf } from '@pb/pdf';
import type { PdfDocument, PdfRun } from '@pb/pdf';
import { nodeInflate } from '@pb/pdf/node';
import { pdfSections } from '../pdf-geometry.js';
import type { ReportTemplate } from '../template.js';
import { FIXED_ISSUE } from './weekly-content.js';
import type { FixtureContent } from './weekly-content.js';

/*
 * What the PDF tests read back from a produced file, and how they undo what a PDF prints of a
 * stored figure (separators, a rate as a percentage), so a figure on the page is compared with
 * the content's own decimal string and no digit is added, dropped or rounded on the way.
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

/** A decimal string without the zeros that end its fraction. */
export function canonical(decimal: string): string {
  if (!decimal.includes('.')) return decimal;
  let end = decimal.length;
  while (decimal[end - 1] === '0') end -= 1;
  return decimal.slice(0, decimal[end - 1] === '.' ? end - 1 : end);
}

/** Dollars as printed, back to the stored figure: the separators out. */
export const moneyOf = (shown: string, missing: string): string =>
  shown === missing ? missing : canonical(shown.replaceAll(',', ''));

/** A rate printed as a percentage, back to the rate: the point two places to the left. */
export function rateOf(shown: string, missing: string): string {
  if (shown === missing) return missing;
  const match = /^(-?)(\d+)(?:\.(\d+))?%$/.exec(shown);
  if (match === null) throw new Error(`"${shown}" is not a percentage`);
  const whole = (match[2] ?? '').padStart(3, '0');
  return canonical(`${match[1]}${whole.slice(0, -2)}.${whole.slice(-2)}${match[3] ?? ''}`).replace(
    /^(-?)0+(?=\d)/,
    '$1',
  );
}

/** A content with enough positions and movers to pass the foot of a page. */
export function longIssue(rows: number): FixtureContent {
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
