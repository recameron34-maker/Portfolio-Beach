import { z } from 'zod';
import type { ReportTemplate } from './report-templates.js';

/*
 * config/client_reports.json (docs/04 M14, decision 0031 D24, rule 9): which files a client's
 * package becomes. By default, and by client under its name as the record holds it, each basis
 * lists the codes of the package templates of config/report_templates.json it gets, in the order
 * the files are made; an empty list gets no file. At generation the highest version of each code
 * that serves the basis is recorded in the package's content, and the approval makes exactly
 * those (packageFilesFor of @pb/report-engine). The file is read once, by `readClientReports`
 * below, which the API runs at start and the static preview at build.
 */

const FILE_NAME = 'client_reports.json';

/** The codes of one basis, each once, in the order the files are made. */
const codes = z
  .array(z.string().regex(/^[a-z][a-z0-9_]*$/))
  .refine((list) => new Set(list).size === list.length, 'each code once');

/** The codes of each basis a package may have: a list for each, and none left to a default in code. */
export const clientReportBases = z.object({ gross: codes, net: codes }).strict();
export type ClientReportBases = z.infer<typeof clientReportBases>;

export const clientReports = z
  .object({
    _note: z.string().optional(),
    /** What a client the file does not name gets. */
    default: clientReportBases,
    /** By the client's name as core.client holds it (names are unique; a client has no code). */
    clients: z.record(z.string().min(1), clientReportBases),
  })
  .strict();
export type ClientReports = z.infer<typeof clientReports>;

/**
 * Where a problem is, with a client told by its place among the file's clients and never by its
 * name: a client's name is client data (docs/05), and a message at start reaches a log.
 */
function placeOf(raw: unknown, path: readonly PropertyKey[]): string {
  const clients =
    typeof raw === 'object' && raw !== null && 'clients' in raw ? raw.clients : undefined;
  const names = typeof clients === 'object' && clients !== null ? Object.keys(clients) : [];
  return path
    .map((part, i) =>
      i === 1 && path[0] === 'clients' ? String(names.indexOf(String(part))) : String(part),
    )
    .join('.');
}

/**
 * What of config/report_templates.json the specs are read against: each template's code, the
 * content it is made of and the bases it serves, as the API and the static preview hold it.
 */
export interface TemplatesServing {
  readonly templates: readonly (Pick<ReportTemplate, 'code' | 'content'> & {
    readonly bases: readonly string[];
  })[];
}

/** What a parsed file lists that config/report_templates.json cannot give, each naming its code. */
function templateProblems(spec: ClientReports, templates: TemplatesServing): string[] {
  const lists: [string, ClientReportBases][] = [
    ['default', spec.default],
    ...Object.values(spec.clients).map((bases, i): [string, ClientReportBases] => [
      `clients.${i}`,
      bases,
    ]),
  ];
  const problems: string[] = [];
  for (const [place, bases] of lists)
    for (const basis of ['gross', 'net'] as const)
      for (const [i, code] of bases[basis].entries()) {
        // A template of a weekly issue is no file of a package (decision 0031 D29).
        const versions = templates.templates.filter(
          (t) => t.code === code && (t.content ?? 'package') === 'package',
        );
        if (versions.length === 0)
          problems.push(`${place}.${basis}.${i}: "${code}" names no template of a package`);
        else if (!versions.some((t) => t.bases.includes(basis)))
          problems.push(
            `${place}.${basis}.${i}: no version of "${code}" serves a ${basis} package`,
          );
      }
  return problems;
}

/**
 * The clients of the file that the record does not hold, each by its place among the file's
 * clients and never by its name. A key that names no client would leave the client it was meant
 * for on the default files with nothing said, so the API reports each where a reader entitled to
 * every client reads them, the preview's build stops on one, and a test holds the shipped file to
 * the clients the generator makes (decision 0031, "As built: Group D close, S24 and S25").
 */
export function clientReportsOffRecord(
  spec: ClientReports,
  clientNames: ReadonlySet<string>,
): { path: string; message: string }[] {
  return Object.keys(spec.clients).flatMap((name, index) =>
    clientNames.has(name)
      ? []
      : [{ path: `clients.${index}`, message: 'the client is not on record' }],
  );
}

/**
 * config/client_reports.json as parsed JSON, read against its contract and against the templates
 * of config/report_templates.json: every code names a template of a package, and a version of it
 * serves the basis it is listed under. Throws naming the file and each problem by its place, so
 * the API does not start and the preview's build stops (rule 9); nothing is left out instead.
 */
export function readClientReports(raw: unknown, templates: TemplatesServing): ClientReports {
  const parsed = clientReports.safeParse(raw);
  const problems = parsed.success
    ? templateProblems(parsed.data, templates)
    : parsed.error.issues.map((issue) => `${placeOf(raw, issue.path)}: ${issue.message}`);
  if (!parsed.success || problems.length > 0)
    throw new Error(`config file is not valid (${FILE_NAME}): ${problems.join('; ')}`);
  return parsed.data;
}
