import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { D, alignedQuarterEnd } from '@pb/calc';
import {
  REASON_NEEDED,
  bookReading,
  bookRecordList,
  clientList,
  commitmentList,
  dataDictionary,
  everything,
  investmentPage,
  sponsorDetail,
  vehicleDetail,
} from '@pb/contracts';
import type { BookKind, Everything, PooledMetrics } from '@pb/contracts';
import { aboutSheet, rowsSheet } from '@pb/report-engine';
import { BOOK_KIND_ORDER, BOOK_KIND_SPECS } from '@pb/validation';
import { sheetNameProblem, writeTableWorkbook } from '@pb/xlsx';
import { EVERYTHING_VERSION, SHEETS } from '../exports/everything.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * "Everything, for your own models" (decision 0041, D31): the names a team's models find their
 * figures by never change, and what stands under them is what the pages show the same person.
 */

let h: Harness;

/** One name on the register, which operations and the deal team do not read. */
const RESTRICTED = {
  name: 'Trial Juniper Works',
  reason: 'A family interest of ours',
  endsOn: '2030-12-31',
};

beforeAll(async () => {
  h = await startHarness();
  await h.runtime.db.query(
    'insert into core.restricted_name (name, reason, ends_on) values ($1, $2, $3)',
    [RESTRICTED.name, RESTRICTED.reason, RESTRICTED.endsOn],
  );
}, 120_000);
afterAll(async () => {
  await h.close();
});

const AS_OF = '2025-06-30';
const REASON = 'The model of the quarter';

const ask = (who: string, command: Record<string, unknown> = {}) =>
  h
    .http()
    .post('/api/v1/exports/everything')
    .set('authorization', h.as(who))
    .send({ asOf: AS_OF, reason: REASON, ...command });
const taken = new Map<string, Everything>();
/** The file of a person, asked for once. */
async function fileOf(who: string): Promise<Everything> {
  const kept = taken.get(who) ?? everything.parse((await ask(who).expect(201)).body);
  taken.set(who, kept);
  return kept;
}
const get = async (who: string, path: string): Promise<unknown> =>
  (await h.http().get(`/api/v1${path}`).set('authorization', h.as(who)).expect(200)).body;

type Row = Readonly<Record<string, string | null>>;
/** The rows of a sheet, each value under the name of its column. */
function rowsOf(file: Everything, name: string): Row[] {
  const sheet = file.sheets.find((s) => s.name === name);
  if (sheet === undefined) throw new Error(`no sheet ${name}`);
  return sheet.lines.map((line) => {
    expect(line).toHaveLength(sheet.columns.length);
    return Object.fromEntries(sheet.columns.map((column, i) => [column.name, line[i] ?? null]));
  });
}
const byKey = (rows: readonly Row[]): Map<string | null | undefined, Row> =>
  new Map(rows.map((row) => [row.Key, row]));
const text = (value: number | null): string | null => (value === null ? null : String(value));

const pooledCells = (metrics: PooledMetrics): Row => ({
  Positions: String(metrics.count),
  Invested: metrics.invested,
  Distributions: metrics.distributions,
  NAV: metrics.nav,
  DPI: metrics.dpi,
  RVPI: metrics.rvpi,
  TVPI: metrics.tvpi,
  'Gross IRR': metrics.irrFlag === null ? metrics.grossIrr : null,
});

/** Outside the first wall, outside it with other rights, and inside it. */
const READERS = ['viewer.one', 'deal.one', 'head.one'];

describe('the names of the data workbook', () => {
  const released = JSON.parse(
    readFileSync(new URL('./everything.released.json', import.meta.url), 'utf8'),
  ) as { version: number; sheets: Record<string, string[]> };

  it('keeps every sheet and every column that was released, under its name and in its place', () => {
    const now = new Map(SHEETS.map(({ name, columns }) => [name, columns.map((c) => c.name)]));
    expect([...now.keys()].slice(0, Object.keys(released.sheets).length)).toEqual(
      Object.keys(released.sheets),
    );
    for (const [name, columns] of Object.entries(released.sheets))
      expect(
        now.get(name)?.slice(0, columns.length),
        `A model finds its figures by the names of "${name}". Give the column its old name and its old place back.`,
      ).toEqual(columns);
    expect(released.version).toBe(EVERYTHING_VERSION);
  });

  it('has every new sheet and column written down, so that it is released on purpose', () => {
    const now = Object.fromEntries(
      SHEETS.map(({ name, columns }) => [name, columns.map((c) => c.name)]),
    );
    expect(
      now,
      'Something new stands in the file. Name it as it is to stay, in exports/everything.ts, after what was there, and write it down in test/everything.released.json.',
    ).toEqual(released.sheets);
  });

  it('gives every sheet a name a workbook can have, and every column a name of its own and a word on what it holds', () => {
    for (const { name, says, columns } of SHEETS) {
      expect(sheetNameProblem(name), name).toBeNull();
      expect(says, name).not.toBe('');
      const names = columns.map((c) => c.name);
      expect(new Set(names.map((n) => n.toLowerCase())).size, name).toBe(names.length);
      expect(names[0], name).toBe('Key');
      for (const column of columns) expect(column.says, `${name}: ${column.name}`).toMatch(/\.$/);
    }
  });

  it('has a sheet for each kind of record, with each of its fields that a record keeps', () => {
    /** What a row of a file or a form may say and no record keeps: a payment under its type. */
    const notKept: Partial<Record<BookKind, number>> = { cash_flow: 5 };
    const kinds = SHEETS.slice(-BOOK_KIND_ORDER.length);
    BOOK_KIND_ORDER.forEach((kind, i) => {
      // The key, where it came from and when it last changed stand beside the fields.
      expect(kinds[i]?.columns, kind).toHaveLength(
        BOOK_KIND_SPECS[kind].fields.length - (notKept[kind] ?? 0) + 3,
      );
    });
  });

  it('says in the data dictionary what each of them holds', async () => {
    const said = dataDictionary.parse(await get('viewer.one', '/data-dictionary'));
    expect(said.everything).toEqual({
      version: EVERYTHING_VERSION,
      sheets: SHEETS.map(({ name, says, columns }) => ({ name, says, columns })),
    });
    const file = await fileOf('viewer.one');
    expect(file.version).toBe(EVERYTHING_VERSION);
    expect(file.sheets.map(({ name, says, columns }) => ({ name, says, columns }))).toEqual(
      said.everything.sheets,
    );
  });
});

describe('what stands in the data workbook', () => {
  it.each(READERS)('has the positions of the page for %s, each figure to the cent', async (who) => {
    const page = investmentPage.parse(await get(who, `/investments?limit=200&asOf=${AS_OF}`));
    expect(page.nextCursor).toBeNull();
    const rows = byKey(rowsOf(await fileOf(who), 'Positions'));
    expect(rows.size).toBe(page.items.length);
    for (const p of page.items)
      expect(rows.get(p.id)).toMatchObject({
        'As of': AS_OF,
        'Investment number': p.investmentNumber,
        Company: p.companyName,
        Vehicle: p.vehicleName,
        Sponsor: p.sponsorName,
        Vintage: p.entryDateKnown ? text(p.vintage) : null,
        'Investment date': p.entryDateKnown ? p.entryDate : null,
        Status: p.isActive ? 'Active' : 'Realized',
        Invested: p.invested,
        Distributions: p.distributions,
        NAV: p.nav,
        'Value reported': p.reported?.amount ?? null,
        'Gross MOIC': p.grossMoic,
        'Gross IRR': p.irrFlag === null ? p.grossIrr : null,
      });
  });

  it('leaves no return open without saying why', async () => {
    const file = await fileOf('head.one');
    for (const [sheet, irr] of [
      ['Positions', 'Gross IRR'],
      ['Vehicle figures', 'Gross IRR'],
      ['Sponsor figures', 'Gross IRR'],
      ['Commitment figures', 'IRR'],
    ] as const)
      for (const row of rowsOf(file, sheet))
        expect(row[irr] === null, `${sheet} ${row.Key ?? ''}`).toBe(
          row['Why there is no IRR'] !== null,
        );
  });

  it.each(READERS)('has the figures of the vehicle and sponsor pages for %s', async (who) => {
    const file = await fileOf(who);
    const vehicles = rowsOf(file, 'Vehicle figures');
    expect(vehicles.length).toBeGreaterThan(1);
    for (const row of vehicles) {
      const page = vehicleDetail.parse(await get(who, `/vehicles/${row.Key ?? ''}?asOf=${AS_OF}`));
      expect(row).toMatchObject({
        Vehicle: page.name,
        'Committed by clients': page.lpCommitmentsTotal,
        ...pooledCells(page.metrics),
      });
    }
    const sponsors = rowsOf(file, 'Sponsor figures');
    for (const row of sponsors.slice(0, 6)) {
      const page = sponsorDetail.parse(await get(who, `/sponsors/${row.Key ?? ''}?asOf=${AS_OF}`));
      expect(row).toMatchObject({
        Sponsor: page.name,
        'Committed to its funds': page.totalCommitted,
        ...pooledCells(page.metrics),
      });
    }
  });

  it.each(['ir.one', 'head.one'])('has the shares of the clients page for %s', async (who) => {
    const page = clientList.parse(await get(who, `/clients?asOf=${AS_OF}`));
    const shares = page.items.flatMap(({ name, vehicles }) =>
      vehicles.map((v) => ({
        Client: name,
        Vehicle: v.vehicleName,
        Closing: String(v.closingNumber),
        Commitment: v.commitment,
        'Share of the vehicle': v.ownershipPct,
        Invested: v.invested,
        Distributions: v.distributions,
        NAV: v.nav,
        'Gross MOIC': v.grossMoic,
      })),
    );
    expect(shares.length).toBeGreaterThan(0);
    const rows = rowsOf(await fileOf(who), 'Client figures');
    expect(rows).toHaveLength(shares.length);
    for (const share of shares) expect(rows).toContainEqual(expect.objectContaining(share));
  });

  it('has the commitments of their page', async () => {
    const page = commitmentList.parse(await get('head.one', `/commitments?asOf=${AS_OF}`));
    const rows = byKey(rowsOf(await fileOf('head.one'), 'Commitment figures'));
    expect(rows.size).toBe(page.items.length);
    for (const c of page.items)
      expect(rows.get(c.id)).toMatchObject({
        Commitment: c.amount,
        Called: c.called,
        Distributed: c.distributed,
        Unfunded: c.unfunded,
        NAV: c.nav,
        TVPI: c.tvpi,
      });
  });

  it("adds up to a vehicle's own values by quarter, and says where one of them is open", async () => {
    const file = await fileOf('head.one');
    const quarters = rowsOf(file, 'NAV by quarter');
    let compared = 0;
    for (const vehicle of rowsOf(file, 'Vehicle figures')) {
      const { navSeries } = vehicleDetail.parse(
        await get('head.one', `/vehicles/${vehicle.Key ?? ''}?asOf=${AS_OF}`),
      );
      const own = quarters.filter((row) => row['Vehicle key'] === vehicle.Key);
      for (const { periodEnd, value } of navSeries) {
        const parts = own.filter((row) => row['Quarter end'] === periodEnd).map((row) => row.NAV);
        const isOpen = parts.includes(null);
        expect(isOpen, `${vehicle.Vehicle ?? ''} ${periodEnd}`).toBe(value === null);
        if (value === null) continue;
        const sum = parts.reduce((total, nav) => total.plus(nav ?? '0'), D('0'));
        expect(sum.eq(value), `${vehicle.Vehicle ?? ''} ${periodEnd}`).toBe(true);
        compared += 1;
      }
    }
    expect(compared).toBeGreaterThan(4);
    expect(new Set(quarters.map((row) => row.Key)).size).toBe(quarters.length);
  });

  it('has no quarter that has not come, however far off the day that is asked for', async () => {
    const quartersOf = (file: Everything) => rowsOf(file, 'NAV by quarter').map((row) => row.Key);
    // One slip in the year would be hundreds of quarters nobody has held anything in.
    const far = everything.parse((await ask('head.one', { asOf: '2205-06-30' }).expect(201)).body);
    expect(quartersOf(far)).toEqual(quartersOf(await fileOf('head.one')));
  });

  it('runs the payments of a position up to what its page says was paid in and received', async () => {
    const file = await fileOf('head.one');
    const last = new Map(
      rowsOf(file, 'Flows with totals').map((row) => [row['Position key'], row]),
    );
    let compared = 0;
    for (const position of rowsOf(file, 'Positions')) {
      const end = last.get(position.Key ?? '');
      // Only where every payment is on record do they come to the figures of the page.
      if (position.Payments !== 'Each one on record' || end === undefined) continue;
      expect(D(end['Paid in to date'] ?? '').eq(position.Invested ?? '')).toBe(true);
      expect(D(end['Received to date'] ?? '').eq(position.Distributions ?? '')).toBe(true);
      compared += 1;
    }
    expect(compared).toBeGreaterThan(5);
  });

  it('has every record with every value it keeps, the words of the taxonomy in the place of its codes', async () => {
    const file = await fileOf('head.one');
    const sheets = file.sheets.slice(-BOOK_KIND_ORDER.length);
    let records = 0;
    for (const [i, kind] of BOOK_KIND_ORDER.entries()) {
      const page = bookRecordList.parse(await get('head.one', `/book/records/${kind}?limit=2000`));
      expect(page.nextCursor, kind).toBeNull();
      const rows = byKey(rowsOf(file, sheets[i]?.name ?? ''));
      expect(rows.size, kind).toBe(page.items.length);
      records += rows.size;
      for (const { id, values, source, updatedAt } of page.items) {
        const kept = [id, ...Object.values(values), source, updatedAt].filter((v) => v !== null);
        const cells = Object.values(rows.get(id) ?? {}).filter((cell) => cell !== null);
        expect(cells, `${kind} ${id}`).toHaveLength(kept.length);
      }
    }
    expect(records).toBeGreaterThan(100);
    const vehicle = h.dataset.vehicles[0];
    expect(byKey(rowsOf(file, 'Vehicles')).get(vehicle?.id)).toMatchObject({
      Vehicle: vehicle?.name,
    });
    // A code never stands where a person reads.
    const domains = new Set(
      BOOK_KIND_ORDER.flatMap((kind) => BOOK_KIND_SPECS[kind].fields).flatMap(
        ({ domain }) => domain ?? [],
      ),
    );
    expect(domains.size).toBeGreaterThan(7);
    expect(JSON.stringify(file.sheets.map(({ lines }) => lines))).not.toMatch(
      new RegExp(`"(?:${[...domains].join('|')})\\.[a-z0-9_]+"`),
    );
  });
});

describe('the data workbook as a file to take in', () => {
  /** As the page writes it (apps/web/src/lib/everything-file.ts). */
  const workbookOf = ({ made, sheets }: Everything): Uint8Array =>
    writeTableWorkbook({
      sheets: [
        aboutSheet({ title: 'Everything', what: 'A test.', rows: 0, made }),
        ...sheets.map(({ name, columns, lines }) =>
          rowsSheet(name, {
            columns: columns.map((column) => [column.name, column.kind]),
            lines: lines.map((line) =>
              columns.map(({ kind }, i) => ({ kind, value: line[i] ?? null })),
            ),
          }),
        ),
      ],
    });

  it('gives back every record as it is, and nothing that is worked out unless somebody says what it is', async () => {
    const file = await fileOf('ops.one');
    const { sheets, rows } = bookReading.parse(
      (
        await h
          .http()
          .post('/api/v1/book/readings')
          .set('authorization', h.as('ops.one'))
          .send({
            fileName: 'portfolio-beach-data.xlsx',
            contentBase64: Buffer.from(workbookOf(file)).toString('base64'),
          })
          .expect(200)
      ).body,
    );
    // Positions, flows with totals and the like would count twice beside the records themselves.
    expect(sheets.filter(({ use }) => use).map(({ name }) => name)).toEqual(
      file.sheets
        .slice(-BOOK_KIND_ORDER.length)
        .filter(({ lines }) => lines.length > 0)
        .map(({ name }) => name),
    );
    // The restricted names are not theirs to read, so their file has none to give back.
    for (const kind of BOOK_KIND_ORDER.filter((k) => BOOK_KIND_SPECS[k].readBy === undefined)) {
      const { items } = bookRecordList.parse(
        await get('ops.one', `/book/records/${kind}?limit=2000`),
      );
      expect(
        rows.filter((row) => row.kind === kind).map(({ values }) => values),
        kind,
      ).toEqual(
        items.map(({ values }) =>
          // A company may close its books some days beside the quarter's end: the quarter is read.
          kind === 'quarter' && typeof values.periodEnd === 'string'
            ? { ...values, periodEnd: alignedQuarterEnd(values.periodEnd, 7) }
            : values,
        ),
      );
    }
    // Over the book it was made of it changes nothing, and nothing goes in twice.
    expect(rows.filter(({ effect }) => effect !== 'unchanged')).toEqual([]);
  });
});

describe('who takes it', () => {
  it('holds nothing of what stands behind a wall, and does not say that something does', async () => {
    const walled = h.dataset.scenarios.walled_deal?.[0] ?? '';
    const inside = await fileOf('head.one');
    const position = byKey(rowsOf(inside, 'Positions')).get(walled);
    expect(position?.Company).toEqual(expect.any(String));
    for (const who of ['viewer.one', 'deal.one', 'ops.one']) {
      const outside = await fileOf(who);
      const said = JSON.stringify(outside);
      expect(said).not.toContain(walled);
      expect(said).not.toContain(position?.['Investment number'] ?? 'missing');
      expect(outside.sheets.map(({ name }) => name)).toEqual(inside.sheets.map(({ name }) => name));
    }
  });

  it('has the headings of the records and no row of them for a role that does not read them', async () => {
    const file = await fileOf('viewer.one');
    const records = file.sheets.slice(-BOOK_KIND_ORDER.length);
    for (const { isRead, lines, columns } of records) {
      expect(isRead).toBe(false);
      expect(lines).toEqual([]);
      expect(columns.length).toBeGreaterThan(3);
    }
    expect(file.sheets.filter(({ isRead }) => isRead).map(({ name }) => name)).toEqual(
      SHEETS.slice(0, -BOOK_KIND_ORDER.length).map(({ name }) => name),
    );
  });

  it('has the restricted names for whoever reads them, and tells anybody else that they do not', async () => {
    for (const who of ['ops.one', 'deal.one']) {
      const file = await fileOf(who);
      expect(file.sheets.find(({ name }) => name === 'Restricted names')).toMatchObject({
        isRead: false,
        lines: [],
      });
      expect(JSON.stringify(file)).not.toContain(RESTRICTED.name);
      // The other sheets of records are theirs.
      expect(file.sheets.filter(({ isRead }) => !isRead)).toHaveLength(1);
    }
    expect(rowsOf(await fileOf('head.one'), 'Restricted names')).toEqual([
      expect.objectContaining({
        Name: RESTRICTED.name,
        Reason: RESTRICTED.reason,
        From: null,
        To: RESTRICTED.endsOn,
      }),
    ]);
  });

  it('is on the trail once, with how many rows of each sheet and with no word of them', async () => {
    const file = everything.parse(
      (await ask('ops.one', { format: 'csv', reason: 'Year end review' }).expect(201)).body,
    );
    const [event] = await h.runtime.db.query<{
      entity: string;
      reason: string;
      details: Record<string, unknown>;
    }>(
      `select entity, reason, details from audit.event
        where action = 'list.export' order by at desc, id desc limit 1`,
    );
    const rows = file.sheets.reduce((sum, { lines }) => sum + lines.length, 0);
    expect(event).toEqual({
      entity: 'list',
      reason: 'Year end review',
      details: {
        list: 'everything',
        filters: {},
        rows,
        bulk: rows > 2000,
        asOf: AS_OF,
        format: 'csv',
        sheets: Object.fromEntries(file.sheets.map(({ name, lines }) => [name, lines.length])),
      },
    });
    expect(file.made).toMatchObject({
      by: h.dataset.users.find((u) => u.externalId === 'ops.one')?.displayName,
      currency: 'USD',
    });
  });

  it('refuses a day that is none and a format there is not', async () => {
    for (const wrong of [{ asOf: '2025-02-30' }, { format: 'parquet' }, { sheets: ['Positions'] }])
      expect((await ask('viewer.one', wrong)).status).toBe(400);
  });

  // The last of all: it puts more on record than the other tests look for.
  it('asks what a large file is for, and keeps nothing of a refusal', async () => {
    const kept = async (): Promise<number> =>
      (
        await h.runtime.db.query<{ n: number }>(
          `select count(*)::int as n from audit.event where action = 'list.export'`,
        )
      )[0]?.n ?? 0;
    // Every record is counted before the work, so what is only worked out needs no counting.
    await h.runtime.db.query(
      `insert into rel.contact (sponsor_id, full_name, email)
       select $1, 'Sample Person ' || n, 'person' || n || '@sample.example'
         from generate_series(1, 2001) n`,
      [h.dataset.sponsors[0]?.id],
    );
    const before = await kept();
    const refused = await ask('ops.one', { reason: undefined });
    expect(refused.status).toBe(422);
    expect(refused.body).toMatchObject({
      type: `https://portfolio-beach.example/problems/${REASON_NEEDED}`,
      detail: expect.stringMatching(
        /^This file has at least \d,\d{3} rows\. Above 2,000, say what it is for/,
      ) as string,
    });
    expect(await kept()).toBe(before);
    // Someone whose file has none of it is asked for nothing.
    await ask('viewer.one', { reason: undefined }).expect(201);
    expect(await kept()).toBe(before + 1);
  });
});
