import { calendarDay } from './calendar.js';
import type { CalendarDay } from './calendar.js';
import type { IntakeSource } from './schemas.js';
import { API_PREFIX } from './route.js';
import type { RouteDefinition } from './route.js';
import { ROUTES } from './routes.js';
import { STATISTIC_READERS } from './statistics.js';
import { workKind } from './work.js';
import type { WorkKind, WorkStep } from './work.js';

/*
 * Who My work asks, and who My work and the calendar say nothing to, where the roles of a route
 * decide it and no transition table does. Read from the routes themselves, so what is listed and
 * the pages it leads to never disagree.
 */

/** The roles a route admits; empty for whoever is signed in. */
export function rolesOfRoute(method: RouteDefinition['method'], path: string): readonly string[] {
  const route = ROUTES.find((r) => r.method === method && r.path === `${API_PREFIX}${path}`);
  if (route === undefined) throw new Error(`No route ${method} ${path}`);
  return route.roles;
}

/** The list each kind of line is a part of. */
const LIST_OF: Readonly<Record<WorkKind, string>> = {
  notice: '/capital-notices',
  valuation: '/valuations',
  value_to_propose: '/valuations',
  suggestion: '/valuation-suggestions',
  file: '/intake/files',
  correction: '/book/take-backs',
  extraction: '/extraction/runs',
  document: '/documents/review-queue',
  late_documents: '/expected-documents/late',
  change_request: '/change-requests',
  deal: '/opportunities',
  closing: '/closings/{id}',
  diligence: '/opportunities',
  package: '/report-packages',
  base_case: '/investments/{id}/underwriting',
  disclosure: '/disclosures',
  statistic: '/approved-statistics',
  wire: '/wire-instructions',
  exception: '/data-exceptions',
  question: '/tasks',
  task: '/tasks',
  next_step: '/next-steps',
  mention: '/comments',
};

const admits = (admitted: readonly string[], roles: readonly string[]): boolean =>
  admitted.length === 0 || admitted.some((role) => roles.includes(role));

/** Whether a reader may open the list a kind of line belongs to: if not, My work holds none of it. */
export const readsWork = (kind: WorkKind, roles: readonly string[]): boolean =>
  admits(
    // The register of statistics answers 404 to anyone but its readers, which its route cannot say.
    kind === 'statistic' ? STATISTIC_READERS : rolesOfRoute('GET', LIST_OF[kind]),
    roles,
  );

/** The kinds the reader is told nothing of. */
export const hiddenWork = (roles: readonly string[]): WorkKind[] =>
  workKind.options.filter((kind) => !readsWork(kind, roles));

/**
 * The list each day of the calendar is read from. None for the end of a quarter and for what the
 * team wrote on its own schedule: whoever is signed in reads those, where their record is read.
 */
const LIST_OF_DAY: Readonly<Record<CalendarDay, string | null>> = {
  notice_due: '/capital-notices',
  answer_by: '/opportunities',
  expected_close: '/opportunities',
  look_again: '/opportunities',
  close: '/closings/{id}',
  papers_due: '/expected-documents',
  quarter_end: null,
  values_due: '/valuations',
  client_reports_due: '/report-packages',
  planned_exit: '/investments/{id}/underwriting',
  committed: '/commitments',
  investment_period_end: '/vehicles',
  term_end: '/vehicles',
  loan_matures: '/investments/{id}/performance',
  task_due: '/tasks',
  question_due: '/tasks',
  diligence_due: '/opportunities',
  step_due: '/next-steps',
  meeting: null,
  annual_meeting: null,
  travel: null,
  away: null,
  other: null,
};

/** The days the reader is told nothing of. */
export const hiddenDays = (roles: readonly string[]): CalendarDay[] =>
  calendarDay.options.filter((day) => {
    const list = LIST_OF_DAY[day];
    return list !== null && !admits(rolesOfRoute('GET', list), roles);
  });

/** The route of each step that is in no transition table. */
const STEP_ROUTES = {
  record_payment: ['POST', '/book/entries'],
  propose_value: ['POST', '/valuations'],
  review_figures: ['POST', '/extraction/runs/{id}/commands'],
  receive_paper: ['POST', '/closings/{id}/items/{itemCode}/commands'],
  settle_allocations: ['PUT', '/opportunities/{id}/allocations'],
  ask_manager: ['POST', '/expected-documents/reminders'],
} as const satisfies Partial<Record<WorkStep, readonly [RouteDefinition['method'], string]>>;

/** Who takes a step that is in no transition table. */
export function rolesOfStep(step: keyof typeof STEP_ROUTES): readonly string[] {
  const [method, path] = STEP_ROUTES[step];
  return rolesOfRoute(method, path);
}

/**
 * The page a file is decided on takes its own commands, so who may decide depends on where the file
 * came from. A look-through run takes none: what it found is decided on, each finding by itself.
 */
const FILE_COMMANDS: Readonly<Record<IntakeSource, string | null>> = {
  accounting: '/intake/files/{id}/commands',
  ops_drop: '/intake/files/{id}/commands',
  weekly: '/intake/weekly/files/{id}/commands',
  lookthrough: null,
  book: '/book/files/{id}/commands',
  entry: '/book/files/{id}/commands',
};
export function rolesOfFile(source: IntakeSource): readonly string[] | null {
  const path = FILE_COMMANDS[source];
  return path === null ? null : rolesOfRoute('POST', path);
}
