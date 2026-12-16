import { createHash } from 'node:crypto';
import definitions from '../../../../../config/definitions.json';
import workbookConfig from '../../../../../config/team_holdings_workbook.json';
import { holdingsLimitsFrom, teamHoldingsConfig } from '@pb/validation';
import type { TeamHoldingsWorkbookSource } from '@pb/validation';
import { writeWorkbook } from '@pb/xlsx';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { describe, expect, it } from 'vitest';
import type { HoldingsFetch } from './request.js';
import { readTeamWorkbook } from './workbook.js';

/*
 * The workbook reader's fetch loop (decision 0034, slice A3x) against a fake Graph and a fake
 * file host: nothing here reaches a network. Every id, host, company and figure is invented.
 */

const SOURCE = teamHoldingsConfig.parse(workbookConfig).source as TeamHoldingsWorkbookSource;
const LIMITS = holdingsLimitsFrom(definitions);
const TEMPLATE = SOURCE.template!;
const DOWNLOAD = `https://${SOURCE.fileHost}/download/synthetic-holdings`;

const sha256Hex = (text: string): Promise<string> =>
  Promise.resolve(createHash('sha256').update(text).digest('hex'));

const BOOK = writeWorkbook([
  {
    name: 'Holdings',
    rows: [
      TEMPLATE.header,
      [
        'INV-0001',
        'Meridian Data Partners',
        'Synthetic Co-Invest Fund I',
        'Software',
        'USD',
        '1000000.00',
        '1250000.50',
        '2025-12-31',
      ],
      [
        'INV-0021',
        'Harbor Logistics Group',
        'Synthetic Continuation Fund A',
        'Logistics',
        'EUR',
        '500000.00',
        '640000.00',
        '2025-12-31',
      ],
      ['', 'Total USD', '', '', '', '1000000.00', '1250000.50', ''],
      ['', 'Total EUR', '', '', '', '500000.00', '640000.00', ''],
    ],
  },
  { name: 'Notes', rows: [['Made up for a test']] },
]);

interface Call {
  address: string;
  init: RequestInit;
}

function fakeFetch(answers: Record<string, () => Response>): {
  fetch: HoldingsFetch;
  calls: Call[];
} {
  const calls: Call[] = [];
  return {
    calls,
    fetch: (address, init) => {
      calls.push({ address, init });
      const key = address.startsWith('https://graph.microsoft.com/') ? 'graph' : address;
      const answer = answers[key];
      return answer === undefined
        ? Promise.reject(new TypeError('no such host'))
        : Promise.resolve(answer());
    },
  };
}

const itemAnswer = (address = DOWNLOAD, size: number = BOOK.length): Response =>
  new Response(
    JSON.stringify({
      '@microsoft.graph.downloadUrl': address,
      size,
      name: 'synthetic-holdings.xlsx',
      lastModifiedDateTime: '2026-01-05T10:00:00Z',
    }),
    { status: 200 },
  );

function deps(
  fetch: HoldingsFetch,
  overrides: Partial<Parameters<typeof readTeamWorkbook>[3]> = {},
) {
  return {
    fetch,
    wait: () => Promise.resolve(),
    graphToken: () => Promise.resolve('made-up-token'),
    inflateRaw: nodeInflateRaw,
    sha256Hex,
    now: () => '2026-01-06T09:00:00Z',
    ...overrides,
  };
}

describe('readTeamWorkbook', () => {
  it('reads the workbook, ties it to its totals, and sends the token to Graph only', async () => {
    const { fetch, calls } = fakeFetch({
      graph: () => itemAnswer(),
      [DOWNLOAD]: () => new Response(new Uint8Array(BOOK), { status: 200 }),
    });
    const outcome = await readTeamWorkbook(SOURCE, '2025-12-31', LIMITS, deps(fetch));
    if (!outcome.ok) throw new Error(outcome.refusal.reason);
    expect(outcome.read.source).toEqual({
      connection: 'team_workbooks',
      name: 'synthetic-holdings.xlsx',
      modifiedAt: '2026-01-05T10:00:00Z',
      bytes: BOOK.length,
    });
    expect(outcome.read.check.rows.map((r) => r.row.companyName)).toEqual([
      'Meridian Data Partners',
      'Harbor Logistics Group',
    ]);
    expect(outcome.read.check.rows.every((r) => r.findings.length === 0)).toBe(true);
    expect(outcome.read.check.fileFindings).toEqual([]);
    expect(calls).toHaveLength(2);
    expect(new Headers(calls[0]!.init.headers).get('Authorization')).toBe('Bearer made-up-token');
    expect(new Headers(calls[1]!.init.headers).has('Authorization')).toBe(false);
    for (const call of calls) {
      expect(call.init.redirect).toBe('manual');
      expect(call.init.credentials).toBe('omit');
    }
  });

  it('fetches nothing from a download address on another host', async () => {
    const { fetch, calls } = fakeFetch({ graph: () => itemAnswer('https://other.example/x') });
    const outcome = await readTeamWorkbook(SOURCE, '2025-12-31', LIMITS, deps(fetch));
    expect(outcome).toMatchObject({ ok: false, refusal: { reason: 'wrong_address' } });
    expect(calls).toHaveLength(1);
  });

  it.each([
    [401, 'sign_in'],
    [403, 'denied'],
    [404, 'not_found'],
    [302, 'redirected'],
    [500, 'unexpected'],
  ])('refuses a Graph answer of %i as %s', async (status, reason) => {
    const { fetch } = fakeFetch({ graph: () => new Response(null, { status }) });
    const outcome = await readTeamWorkbook(SOURCE, '2025-12-31', LIMITS, deps(fetch));
    expect(outcome).toMatchObject({ ok: false, refusal: { reason } });
  });

  it('refuses an impossible date, and a Graph answer that never comes, before reading a file', async () => {
    const none = fakeFetch({});
    expect(await readTeamWorkbook(SOURCE, '2025-02-30', LIMITS, deps(none.fetch))).toMatchObject({
      ok: false,
      refusal: { reason: 'bad_date' },
    });
    expect(none.calls).toHaveLength(0);
    const stalled: HoldingsFetch = (_address, init) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () =>
          reject(new DOMException('aborted', 'AbortError')),
        );
      });
    const quick = { ...LIMITS, requestTimeoutMs: 20 };
    expect(await readTeamWorkbook(SOURCE, '2025-12-31', quick, deps(stalled))).toMatchObject({
      ok: false,
      refusal: { reason: 'timeout' },
    });
  });

  it('asks a busy service again, then gives up after the limit', async () => {
    let asked = 0;
    const waits: number[] = [];
    const { fetch } = fakeFetch({
      graph: () => {
        asked += 1;
        return new Response(null, { status: 429, headers: { 'Retry-After': '2' } });
      },
    });
    const outcome = await readTeamWorkbook(
      SOURCE,
      '2025-12-31',
      LIMITS,
      deps(fetch, { wait: (ms) => (waits.push(ms), Promise.resolve()) }),
    );
    expect(outcome).toMatchObject({ ok: false, refusal: { reason: 'busy' } });
    expect(asked).toBe(LIMITS.maxRetries + 1);
    expect(waits).toEqual(Array(LIMITS.maxRetries).fill(2000));
  });

  it('refuses a file larger than the cap while it arrives', async () => {
    const { fetch } = fakeFetch({
      graph: () => itemAnswer(DOWNLOAD, 10),
      [DOWNLOAD]: () => new Response(new Uint8Array(LIMITS.maxWorkbookBytes + 1)),
    });
    const outcome = await readTeamWorkbook(SOURCE, '2025-12-31', LIMITS, deps(fetch));
    expect(outcome).toMatchObject({ ok: false, refusal: { reason: 'too_large' } });
  });

  it('refuses bytes that are no workbook, and a workbook whose header changed', async () => {
    const notBook = fakeFetch({
      graph: () => itemAnswer(),
      [DOWNLOAD]: () => new Response(new Uint8Array([1, 2, 3])),
    });
    expect(await readTeamWorkbook(SOURCE, '2025-12-31', LIMITS, deps(notBook.fetch))).toMatchObject(
      { ok: false, refusal: { reason: 'not_a_workbook' } },
    );
    const renamed = writeWorkbook([
      { name: 'Holdings', rows: [[...TEMPLATE.header.slice(0, -1), 'Date']] },
      { name: 'Notes', rows: [] },
    ]);
    const changed = fakeFetch({
      graph: () => itemAnswer(),
      [DOWNLOAD]: () => new Response(new Uint8Array(renamed)),
    });
    expect(await readTeamWorkbook(SOURCE, '2025-12-31', LIMITS, deps(changed.fetch))).toMatchObject(
      { ok: false, refusal: { reason: 'header_changed' } },
    );
    const oneSheet = fakeFetch({
      graph: () => itemAnswer(),
      [DOWNLOAD]: () =>
        new Response(new Uint8Array(writeWorkbook([{ name: 'Holdings', rows: [] }]))),
    });
    expect(
      await readTeamWorkbook(SOURCE, '2025-12-31', LIMITS, deps(oneSheet.fetch)),
    ).toMatchObject({ ok: false, refusal: { reason: 'sheets_changed' } });
  });

  it('asks for nothing without a date, a template, a hash or a sign-in', async () => {
    const { fetch, calls } = fakeFetch({});
    const refusedFor = async (
      source: TeamHoldingsWorkbookSource,
      asOf: string,
      overrides: Partial<Parameters<typeof readTeamWorkbook>[3]> = {},
    ) =>
      (await readTeamWorkbook(source, asOf, LIMITS, deps(fetch, overrides))) as {
        refusal: { reason: string };
      };
    expect((await refusedFor(SOURCE, '2025-13-45')).refusal.reason).toBe('bad_date');
    expect((await refusedFor({ ...SOURCE, template: null }, '2025-12-31')).refusal.reason).toBe(
      'no_template',
    );
    expect((await refusedFor(SOURCE, '2025-12-31', { sha256Hex: null })).refusal.reason).toBe(
      'cannot_check',
    );
    expect(
      (await refusedFor(SOURCE, '2025-12-31', { graphToken: () => Promise.resolve(null) })).refusal
        .reason,
    ).toBe('sign_in');
    expect(calls).toHaveLength(0);
  });

  it('says a host it could not reach, and a read the reader stopped', async () => {
    const { fetch } = fakeFetch({});
    expect(await readTeamWorkbook(SOURCE, '2025-12-31', LIMITS, deps(fetch))).toMatchObject({
      ok: false,
      refusal: { reason: 'unreachable' },
    });
    const stopped = new AbortController();
    stopped.abort();
    expect(
      await readTeamWorkbook(SOURCE, '2025-12-31', LIMITS, deps(fetch, { signal: stopped.signal })),
    ).toMatchObject({ ok: false, refusal: { reason: 'stopped' } });
  });
});
