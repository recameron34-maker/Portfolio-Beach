import {
  holdingsColumns,
  probeAddress,
  tableBase,
  tableQueryAddress,
  teamHoldingsIsSynthetic,
  workbookItemAddress,
} from '@pb/validation';
import type {
  TeamHoldingsConfig,
  TeamHoldingsTableSource,
  TeamHoldingsWorkbookSource,
} from '@pb/validation';
import { writeWorkbook } from '@pb/xlsx';
import type { HoldingsFetch } from '../../lib/holdings/request.js';

/*
 * The synthetic responder of the Team holdings page (decision 0034, slice A6): Microsoft's two
 * services as the page reads them, answered with made-up rows. The Web API answers the table's
 * query page by page; Graph answers the workbook's item with a download address on the file host,
 * which answers the bytes. Each scenario is one way a read goes: the rows, the rows over several
 * pages, a sign-in the service does not accept (401), a reader it refuses (403), a busy service
 * (429, every time), and a changed schema (a column the table no longer has, or a renamed header
 * cell). It answers the page's check of its connection too (slice A8): WhoAmI for the table, the
 * item's id for the workbook, refused as a read is in each scenario; and three more scenarios are
 * the ways a check goes wrong before any row: nothing where the page looks (404 everywhere), a
 * service that answers but never lets a page on another origin read its answer (a CORS failure:
 * the browser fails the request, and hands back an empty answer only in the mode whose answer a
 * page may not read), and a service the browser cannot reach at all (every request fails). The
 * portal's made-up source (synthetic.ts) answers the dev server and the preview with it,
 * and the end-to-end walk answers the stand-in build of the live page with it. It answers a made-up
 * configuration alone, and no live build holds it (CLAUDE.md rule 13). Every id, host, name and
 * figure is invented.
 */

/** The made-up token the stand-in sign-in hands a read: the one bearer the responder accepts. */
export const STAND_IN_TOKEN = 'synthetic-stand-in-token';

/** The ways a read can go, as the responder answers them. */
export const RESPONDER_SCENARIOS = [
  'rows',
  'paging',
  'sign_in',
  'denied',
  'busy',
  'changed_schema',
  'not_found',
  'cors',
  'unreachable',
] as const;
export type ResponderScenario = (typeof RESPONDER_SCENARIOS)[number];

/** The one date the made-up rows are as of: a read of any other date finds no row. */
export const SYNTHETIC_AS_OF = '2025-12-31';

/** The name the file host gives the made-up workbook. */
const FILE_NAME = 'synthetic-team-holdings.xlsx';

/** The made-up holdings: two currencies, one fair value blank. Number, company, vehicle, sector, currency, cost, fair value. */
const HOLDINGS = [
  'INV-0001|Meridian Data Partners|Synthetic Co-Invest Fund I|Software|USD|1000000.00|1250000.50',
  'INV-0002|Saltmarsh Analytics|Synthetic Co-Invest Fund I|Software|USD|2500000.00|3100000.00',
  'INV-0021|Harbor Logistics Group|Synthetic Continuation Fund A|Logistics|EUR|500000.00|640000.00',
  'INV-0022|Kelpwood Health|Synthetic Continuation Fund A|Healthcare|EUR|750000.00|',
].map((line) => line.split('|'));
/** The workbook's total rows, one per currency, as a team's own workbook keeps them. */
const TOTALS = ['|Total USD||||3500000.00|4350000.50|', '|Total EUR||||1250000.00|1390000.00|'].map(
  (line) => line.split('|'),
);
/** Every cell of the made-up rows and total rows, and their date: what the end-to-end walk looks for in each request to the page's host. */
export const SYNTHETIC_CELLS: readonly string[] = [
  ...[...HOLDINGS, ...TOTALS].flat().filter((cell) => cell !== ''),
  SYNTHETIC_AS_OF,
];

const json = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
  });

/** A service's error answer, in the shape Graph and the Web API both give one. */
const error = (
  status: number,
  code: string,
  message: string,
  headers: Record<string, string> = {},
): Response => json(status, { error: { code, message } }, headers);

/** What a service answers before any row when the scenario says so, or for a bearer it does not know. */
function refusedFirst(
  headers: Headers,
  scenario: ResponderScenario,
  codes: { denied: string; busy: string },
): Response | null {
  const accepted = headers.get('Authorization') === `Bearer ${STAND_IN_TOKEN}`;
  if (!accepted || scenario === 'sign_in')
    return error(401, 'InvalidAuthenticationToken', 'Made up: the token is not accepted.', {
      'WWW-Authenticate': 'Bearer',
    });
  if (scenario === 'denied')
    return error(403, codes.denied, 'Made up: the reader may not read this source.');
  if (scenario === 'busy')
    return error(429, codes.busy, 'Made up: too many requests.', { 'Retry-After': '1' });
  return null;
}

/** A record of the table as the Web API writes it: the layout's columns, numbers as numbers, an etag. */
function recordText(source: TeamHoldingsTableSource, holding: string[], at: number): string {
  const columns = holdingsColumns(source.layout);
  const [number, company, vehicle, , currency, cost, fairValue] = holding;
  const cells: [string, string | null, boolean][] = [
    [columns.investmentNumber, number ?? null, false],
    [columns.companyName, company ?? null, false],
    [columns.vehicle, vehicle ?? null, false],
    [columns.currency, currency ?? null, false],
    [columns.cost, cost === '' ? null : (cost ?? null), true],
    [columns.fairValue, fairValue === '' ? null : (fairValue ?? null), true],
    [columns.periodEnd, SYNTHETIC_AS_OF, false],
  ];
  const fields = cells.map(
    ([name, value, figure]) =>
      `${JSON.stringify(name)}:${value === null ? 'null' : figure ? value : JSON.stringify(value)}`,
  );
  return `{${[`"@odata.etag":${JSON.stringify(`W/"${100001 + at}"`)}`, ...fields].join(',')}}`;
}

/** WhoAmI's answer for the made-up reader, in the shape Microsoft's page gives it, with made-up ids. */
function whoAmI(source: TeamHoldingsTableSource): Response {
  return json(200, {
    '@odata.context': `${source.organization}/api/data/v9.2/$metadata#Microsoft.Dynamics.CRM.WhoAmIResponse`,
    BusinessUnitId: '44444444-4444-4444-8444-444444444444',
    UserId: '55555555-5555-4555-8555-555555555555',
    OrganizationId: '66666666-6666-4666-8666-666666666666',
  });
}

/** The Web API for the made-up table: WhoAmI, then the one query of a date and each next page it names. */
function tableAnswer(source: TeamHoldingsTableSource, scenario: ResponderScenario) {
  const base = tableBase(source);
  const check = probeAddress(source);
  return (address: string, headers: Headers): Response => {
    const known = address === check || address.startsWith(`${base}?`);
    if (!known || scenario === 'not_found')
      return error(404, '0x8006088a', 'Made up: no such entity set.');
    const refused = refusedFirst(headers, scenario, { denied: '0x80040220', busy: '0x80072322' });
    if (refused !== null) return refused;
    if (address === check) return whoAmI(source);
    const [first = '', skip] = address.split('&$skiptoken=');
    const date = /eq%20(\d{4}-\d{2}-\d{2})&/.exec(first)?.[1];
    if (date === undefined || first !== tableQueryAddress(source, date))
      return error(400, '0x0', 'Made up: the query is not one this table answers.');
    // A column the table no longer has: Microsoft's own answer to a $select that names one.
    if (scenario === 'changed_schema')
      return error(
        400,
        '0x0',
        `Could not find a property named '${holdingsColumns(source.layout).cost}' on type 'Microsoft.Dynamics.CRM.${source.entitySet.replace(/s$/, '')}'.`,
      );
    const rows = date === SYNTHETIC_AS_OF ? HOLDINGS : [];
    const asked = Number(/odata\.maxpagesize=(\d+)/.exec(headers.get('Prefer') ?? '')?.[1] ?? 5000);
    // Pages of two rows in the paging scenario: a page holds at most the size asked for.
    const size = Math.min(asked, scenario === 'paging' ? 2 : 5000);
    const page = skip === undefined ? 1 : Number(/pagenumber%3D%22(\d+)%22/.exec(skip)?.[1] ?? 0);
    if (page < 1) return error(400, '0x0', 'Made up: the next page is not one this table gave.');
    const records = rows.slice((page - 1) * size, page * size);
    const more = page * size < rows.length;
    const next = `${first}&$skiptoken=${encodeURIComponent(`<cookie pagenumber="${page + 1}" />`)}`;
    const columns = source.layout.export.columns.map((column) => column.name).join(',');
    const text =
      `{"@odata.context":${JSON.stringify(`${source.organization}/api/data/v9.2/$metadata#${source.entitySet}(${columns})`)},` +
      `"@odata.count":${rows.length},"value":[${records.map((r, i) => recordText(source, r, (page - 1) * size + i)).join(',')}]` +
      `${more ? `,"@odata.nextLink":${JSON.stringify(next)}` : ''}}`;
    return new Response(text, {
      status: 200,
      headers: {
        'Content-Type': 'application/json; odata.metadata=minimal',
        'OData-Version': '4.0',
      },
    });
  };
}

/** The made-up workbook: its template's header (one cell renamed for a changed schema), the rows and the total rows. */
function workbookBytes(source: TeamHoldingsWorkbookSource, changed: boolean): Uint8Array {
  const header = (source.template?.header ?? []).map((cell) =>
    changed && cell === 'Cost' ? 'Book cost' : cell,
  );
  return writeWorkbook([
    {
      name: 'Holdings',
      rows: [header, ...HOLDINGS.map((holding) => [...holding, SYNTHETIC_AS_OF]), ...TOTALS],
    },
    { name: 'Notes', rows: [['Made up for the portal: every name and figure here is invented.']] },
  ]);
}

/** Graph for the made-up item, then the file host for its bytes, which take no bearer. */
function workbookAnswer(source: TeamHoldingsWorkbookSource, scenario: ResponderScenario) {
  const book = workbookBytes(source, scenario === 'changed_schema');
  const item = workbookItemAddress(source);
  const check = probeAddress(source);
  const download = `https://${source.fileHost}/download/${FILE_NAME}`;
  return (address: string, headers: Headers): Response => {
    if (scenario === 'not_found') return error(404, 'itemNotFound', 'Made up: no such item.');
    if (address === check) {
      const refused = refusedFirst(headers, scenario, {
        denied: 'accessDenied',
        busy: 'TooManyRequests',
      });
      return refused ?? json(200, { id: source.itemId });
    }
    if (address === item) {
      const refused = refusedFirst(headers, scenario, {
        denied: 'accessDenied',
        busy: 'TooManyRequests',
      });
      if (refused !== null) return refused;
      return json(200, {
        '@microsoft.graph.downloadUrl': download,
        size: book.length,
        name: FILE_NAME,
        lastModifiedDateTime: '2026-01-05T10:00:00Z',
      });
    }
    if (address === download) {
      // The download address is its own credential: a bearer sent with it is refused.
      if (headers.has('Authorization'))
        return error(401, 'InvalidAuthenticationToken', 'Made up: no bearer is taken here.');
      return new Response(new Uint8Array(book), {
        status: 200,
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        },
      });
    }
    return error(404, 'itemNotFound', 'Made up: no such item.');
  };
}

/** How the browser fails a request: a TypeError, with nothing of why, as a page sees it. */
const failed = (): Promise<Response> => Promise.reject(new TypeError('Failed to fetch'));

/**
 * The responder for a made-up configuration and a scenario: a fetch the readers take as they take
 * the browser's. It answers GET alone, a read that was stopped as the browser does, and a host it
 * stands in for as unreachable, or as reached but closed to a page on another origin, as the
 * browser shows each (the answer in the mode a page may not read is empty, as the browser's is).
 */
export function holdingsResponder(
  configuration: TeamHoldingsConfig,
  scenario: ResponderScenario = 'rows',
): HoldingsFetch {
  if (!teamHoldingsIsSynthetic(configuration))
    throw new Error('The synthetic responder answers a made-up source alone');
  const answer =
    configuration.source.connection === 'team_tables'
      ? tableAnswer(configuration.source, scenario)
      : workbookAnswer(configuration.source, scenario);
  return (address, init) => {
    if (init.signal?.aborted === true)
      return Promise.reject(new DOMException('The read was stopped', 'AbortError'));
    if (scenario === 'unreachable') return failed();
    if ((init.method ?? 'GET') !== 'GET')
      return Promise.resolve(error(405, 'MethodNotAllowed', 'Made up: only GET is answered.'));
    if (scenario === 'cors')
      return init.mode === 'no-cors' ? Promise.resolve(new Response(null)) : failed();
    return Promise.resolve(answer(address, new Headers(init.headers)));
  };
}
