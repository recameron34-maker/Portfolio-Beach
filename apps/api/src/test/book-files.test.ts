import { randomUUID } from 'node:crypto';
import type { Test } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MAX_FILE_BYTES, base64Chars, bookReading } from '@pb/contracts';
import type { BookChoices, BookReading } from '@pb/contracts';
import { writePdf } from '@pb/pdf';
import { JSON_BODY_LIMIT_BYTES } from '../common/request-rules.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/* The book takes real files as they are sent: what they are and how large they may be (decision 0041, D7, D10). */

let h: Harness;
beforeAll(async () => {
  h = await startHarness({ emptyBook: true });
}, 60_000);
afterAll(() => h.close());

const send = (path: 'readings' | 'files', fileName: string, bytes: Uint8Array): Test =>
  h
    .http()
    .post(`/api/v1/book/${path}`)
    .set('authorization', h.as('operations'))
    .set('idempotency-key', randomUUID())
    .send({ fileName, contentBase64: Buffer.from(bytes).toString('base64') });

const LINES = [
  ['Example Growth Partners III, L.P.'],
  ['Capital Account Statement'],
  ['As of June 30, 2026'],
  ['Investor: Sample Beach Co-Invest I, L.P.'],
  ['Beginning balance', '$ 1,000,000'],
  ['Net gain', '75,000'],
  ['Ending balance', '$ 1,075,000'],
];
const statement = (): Uint8Array =>
  writePdf({
    pages: [
      {
        items: LINES.flatMap((columns, line) =>
          columns.map((text, column) => ({
            kind: 'text' as const,
            text,
            x: 72 + column * 300,
            y: 720 - line * 18,
            size: 10,
            font: 'Helvetica' as const,
          })),
        ),
      },
    ],
  });

describe('a file sent to the book', () => {
  it('is read as the paper it is when it is a PDF', async () => {
    const answer = await send('readings', 'Q2 statement.pdf', statement()).expect(200);
    const reading = bookReading.parse(answer.body);
    expect(reading.sheets).toMatchObject([{ name: 'Q2 statement', kind: 'statement', use: true }]);
    expect(reading.rows).toHaveLength(1);
    expect(reading.rows[0]).toMatchObject({
      kind: 'statement',
      values: { asOf: '2026-06-30', value: '1075000.00' },
    });
  });

  it('may be larger than any other request', async () => {
    const start = new TextEncoder().encode('%PDF-1.4\n');
    const large = new Uint8Array(JSON_BODY_LIMIT_BYTES).fill(0x20);
    large.set(start);
    // It is read, and is no whole PDF: it can be kept, and nothing is taken in from it. Never a 413.
    const words = expect.stringMatching(/^This PDF is damaged, or saved in a way/);
    const read = bookReading.parse((await send('readings', 'large.pdf', large).expect(200)).body);
    expect(read).toMatchObject({ rows: [], findings: [{ message: words }] });
    expect(read.keepAs).toBeDefined();
    const taken = await send('files', 'large.pdf', large).expect(422);
    expect(taken.body).toMatchObject({ detail: words });
  });

  it('has the limit of a document, and says it', async () => {
    const { maxFileBytes } = (h.runtime.definitions as { documents: { maxFileBytes: number } })
      .documents;
    expect(maxFileBytes).toBeLessThan(MAX_FILE_BYTES);
    const answer = await h
      .http()
      .post('/api/v1/book/readings')
      .set('authorization', h.as('operations'))
      .send({ fileName: 'large.pdf', contentBase64: 'A'.repeat(base64Chars(maxFileBytes) + 4) })
      .expect(400);
    expect(answer.body).toMatchObject({
      errors: [
        {
          path: 'contentBase64',
          message: 'This file is too large: up to 20 MB can be added',
        },
      ],
    });
  });
});

describe('a list with our position in a company and its own figures on one line', () => {
  const list = [
    'Company,Vehicle,Sponsor,As of,Cost ($),Fair value ($),LTM revenue ($),LTM EBITDA ($)',
    'Trial Cedar Labs,Sample Beach Co-Invest I,Example Growth Partners,2025-03-31,18000000,33300000,148900000,30100000',
    'Trial Oak Foods,Sample Beach Co-Invest I,Example Growth Partners,2025-03-31,24000000,40800000,88100000,14600000',
  ].join('\n');
  const read = async (choices?: BookChoices): Promise<BookReading> => {
    const answer = await h
      .http()
      .post('/api/v1/book/readings')
      .set('authorization', h.as('operations'))
      .send({
        fileName: 'monitoring.csv',
        contentBase64: Buffer.from(list).toString('base64'),
        ...(choices === undefined ? {} : { choices }),
      })
      .expect(200);
    return bookReading.parse(answer.body);
  };
  const recordsOf = ({ rows }: BookReading): string[] =>
    rows.map(
      ({ sheet, row, kind, effect, title }) => `${sheet}, ${row}: ${effect} ${kind} ${title}`,
    );

  it('is offered as both records of each company (decision 0041, D51)', async () => {
    const reading = await read();
    expect(recordsOf(reading)).toEqual([
      'monitoring, 2: new holding Trial Cedar Labs in Sample Beach Co-Invest I',
      'monitoring, 3: new holding Trial Oak Foods in Sample Beach Co-Invest I',
      'monitoring, company figures, 2: new quarter Trial Cedar Labs in Sample Beach Co-Invest I, Mar 31, 2025',
      'monitoring, company figures, 3: new quarter Trial Oak Foods in Sample Beach Co-Invest I, Mar 31, 2025',
    ]);
    const wrong = reading.rows.flatMap(({ findings }) =>
      findings.filter(({ severity }) => severity === 'error').map(({ message }) => message),
    );
    expect(wrong).toEqual([]);
  });

  it('gives the one alone when the other is left out', async () => {
    const reading = await read({ sheets: [{ sheet: 'monitoring, company figures', use: false }] });
    expect(recordsOf(reading)).toHaveLength(2);
    expect(reading.sheets.map(({ use }) => use)).toEqual([true, false]);
  });
});
