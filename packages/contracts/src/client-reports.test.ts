import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { clientReports, clientReportsOffRecord, readClientReports } from './client-reports.js';
import { reportTemplates } from './report-templates.js';

/*
 * config/client_reports.json (docs/04 M14, decision 0031 D24): which files a client's package
 * becomes, read against its contract and the templates of config/report_templates.json by the
 * one parser the API runs at start and the static preview at build. A problem names the code
 * and the place, and a client by its place in the file, never by its name.
 */

const config = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../config/${name}`, import.meta.url), 'utf8'));
const TEMPLATES = reportTemplates.parse(config('report_templates.json'));
const CLIENT = 'Client Gamma Insurance';

interface Shipped {
  default: Record<string, string[]>;
  clients: Record<string, Record<string, string[]>>;
}
/** The shipped file, changed. */
function changed(change: (file: Shipped) => void): unknown {
  const file = config('client_reports.json') as Shipped;
  change(file);
  return file;
}
function refusal(raw: unknown): string {
  try {
    readClientReports(raw, TEMPLATES);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return '';
}

describe('the client report specs', () => {
  it('reads the shipped file: the three files of a gross package by default, two for one client, none for a net one', () => {
    const spec = readClientReports(config('client_reports.json'), TEMPLATES);
    expect(spec.default).toEqual({
      gross: ['client_quarterly_workbook', 'vehicle_quarterly_document', 'client_summary_deck'],
      net: [],
    });
    expect(spec.clients).toEqual({
      [CLIENT]: { gross: ['client_quarterly_workbook', 'client_summary_deck'], net: [] },
    });
  });

  it('a spec naming a template that does not exist is refused, naming the code and the place', () => {
    const typo = refusal(changed((file) => (file.default.gross![1] = 'vehicle_quarterly_doc')));
    expect(typo).toBe(
      'config file is not valid (client_reports.json): default.gross.1: "vehicle_quarterly_doc" names no template of a package',
    );
    // A weekly issue's template is not one a package is made from.
    expect(refusal(changed((file) => file.clients[CLIENT]!.gross!.push('weekly_pdf')))).toContain(
      'clients.0.gross.2: "weekly_pdf" names no template of a package',
    );
  });

  it('a template that does not serve the basis it is listed under is refused, naming it', () => {
    const message = refusal(
      changed((file) => (file.clients[CLIENT]!.net = ['client_quarterly_workbook'])),
    );
    expect(message).toContain(
      'clients.0.net.0: no version of "client_quarterly_workbook" serves a net package',
    );
    // A client is named by its place in the file, never by its name.
    expect(message).not.toContain(CLIENT);
  });

  it('names each client of the file the record does not hold by its place, never by its name', () => {
    // A key that names no client would give the client it was meant for the default files unseen.
    const spec = readClientReports(
      changed((file) => {
        file.clients = { 'Client Gama Insurance': file.clients[CLIENT]!, [CLIENT]: file.default };
      }),
      TEMPLATES,
    );
    const onRecord = new Set([CLIENT, 'Client Alpha Pension']);
    const off = clientReportsOffRecord(spec, onRecord);
    expect(off).toEqual([{ path: 'clients.0', message: 'the client is not on record' }]);
    expect(JSON.stringify(off)).not.toContain('Gama');
    expect(
      clientReportsOffRecord(readClientReports(config('client_reports.json'), TEMPLATES), onRecord),
    ).toEqual([]);
  });

  it('refuses a file off its contract, naming the place and never a client', () => {
    expect(clientReports.safeParse({ default: { gross: [], net: [] } }).success).toBe(false);
    const missing = refusal(changed((file) => delete file.clients[CLIENT]!.net));
    expect(missing).toContain('config file is not valid (client_reports.json): clients.0.net');
    expect(missing).not.toContain(CLIENT);
    expect(
      refusal(changed((file) => file.default.gross!.push('client_quarterly_workbook'))),
    ).toContain('default.gross: each code once');
    for (const bad of [
      changed((file) => (file.default.blended = [])),
      changed((file) => ((file as unknown as Record<string, unknown>).files = [])),
      changed((file) => (file.default.gross = ['Client Quarterly Workbook'])),
    ])
      expect(refusal(bad)).toMatch(/^config file is not valid \(client_reports\.json\): /);
  });
});
