import { randomUUID } from 'node:crypto';
import type { Test } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MAX_FILE_BYTES, base64Chars, bookReading } from '@pb/contracts';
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
