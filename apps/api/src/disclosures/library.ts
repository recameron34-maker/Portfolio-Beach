import { asc, inArray } from 'drizzle-orm';
import { disclosureScope } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { NoteRefusedError, confirmPackageNotes, weeklyNotesOf } from '@pb/report-engine';
import type { CitedNotes, LibraryCiter, ReportTemplateFile, WeeklyNotes } from '@pb/report-engine';
import { disclosureCiter } from '@pb/workflows';
import { ProblemError } from '../common/problem.js';

const { disclosure } = schema;

/**
 * The disclosure library as a report cites it (decision 0031, Group E): every version that
 * counts for its days, Approved or Retired, read in the caller's own transaction (every
 * signed-in role reads them, migration 0034), and the one rule of which is in effect on a day
 * and covers a use (citeDisclosure of @pb/workflows), which the static preview runs too.
 */
export async function libraryCiter(tx: Tx): Promise<LibraryCiter> {
  const rows = await tx
    .select({
      id: disclosure.id,
      code: disclosure.code,
      version: disclosure.version,
      state: disclosure.state,
      text: disclosure.text,
      effectiveFrom: disclosure.effectiveFrom,
      effectiveTo: disclosure.effectiveTo,
      appliesTo: disclosure.appliesTo,
    })
    .from(disclosure)
    .where(inArray(disclosure.state, ['Approved', 'Retired']))
    .orderBy(asc(disclosure.code), asc(disclosure.version));
  return disclosureCiter(
    rows.map((r) => ({ ...r, appliesTo: disclosureScope.parse(r.appliesTo) })),
  );
}

/**
 * A report the library cannot cite every note of is refused with the library's sentences, each
 * naming its code (decision 5 of S28): a 422, never a fallback sentence. Anything else is
 * thrown on as it is.
 */
export function noteRefusalProblem(error: unknown): unknown {
  return error instanceof NoteRefusedError
    ? new ProblemError(422, 'workflow-precondition', error.message)
    : error;
}

/**
 * A package's notes judged again at its approval (decision 0031 D25), as the approver reads the
 * library in the approval's own transaction: a note that is no longer the version in effect at
 * the period end, or one the library cannot cite, refuses the approval by name (422), and nothing
 * of the approval is written.
 */
export async function confirmCitedNotes(
  tx: Tx,
  content: CitedNotes,
  templates: ReportTemplateFile,
  basis: 'gross' | 'net' | null,
): Promise<void> {
  const cite = await libraryCiter(tx);
  try {
    confirmPackageNotes(content, cite, templates, basis);
  } catch (error) {
    throw noteRefusalProblem(error);
  }
}

/**
 * The sentence of each note a weekly issue's files print, as the library cites it on the issue's
 * as-of date for the weekly report in the formats of its files; refused by name when it cannot.
 */
export async function weeklyIssueNotes(
  tx: Tx,
  asOf: string,
  templates: ReportTemplateFile,
): Promise<WeeklyNotes> {
  try {
    return weeklyNotesOf(await libraryCiter(tx), asOf, templates);
  } catch (error) {
    throw noteRefusalProblem(error);
  }
}
