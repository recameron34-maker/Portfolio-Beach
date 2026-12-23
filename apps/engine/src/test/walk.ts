import { createHash } from 'node:crypto';
import { addMonths, containingQuarterEnd, latestQuarterEndOnOrBefore } from '@pb/calc';
import { ROUTES } from '@pb/contracts';
import { readDocumentLayout } from '@pb/docx';
import { readPdf } from '@pb/pdf';
import { nodeInflate } from '@pb/pdf/node';
import { readDeckLayout } from '@pb/pptx';
import { readWorkbook } from '@pb/xlsx';
import { nodeInflateRaw } from '@pb/xlsx/node';
import type { SyntheticDataset } from '@pb/db';
import { jsonOf, textOf } from './over-http.js';
import type { Send } from './over-http.js';

/*
 * What a team does in the portal, by requests alone: the same steps for the engine in Node
 * (engine.test.ts) and for the built one in a browser (scripts/check-browser.mjs).
 */

export type Who = 'seat' | 'second-look';

let keys = 0;

/** Sends a request as one of the engine's seats; the answer has to have the status expected. */
export async function ask(
  send: Send,
  who: Who,
  method: string,
  path: string,
  expected: number,
  body?: unknown,
): Promise<{ headers: Record<string, string>; bytes: Uint8Array; json: () => unknown }> {
  const answer = await send({
    method,
    path,
    headers: {
      authorization: `Bearer ${who}`,
      ...(body === undefined
        ? {}
        : { 'content-type': 'application/json', 'idempotency-key': `walk-${++keys}-${path}` }),
    },
    body: body === undefined ? null : JSON.stringify(body),
  });
  if (answer.status !== expected)
    throw new Error(`${method} ${path} answered ${answer.status}: ${textOf(answer).slice(0, 600)}`);
  return { headers: answer.headers, bytes: answer.body, json: () => jsonOf(answer) };
}

/**
 * The lists of the route table: every GET without a parameter in its path that a page can ask
 * for as it stands. What has to be told of which record (the comments on one) is no list.
 */
export const LISTS: readonly string[] = ROUTES.filter(
  ({ method, path, query }) =>
    method === 'GET' && !path.includes('{') && query?.safeParse({}).success !== false,
).map((route) => route.path);

/** The first request for a list: the one search of the portal is asked for a word, the rest for all. */
export const firstRequest = (path: string): string =>
  path === '/api/v1/search' ? `${path}?q=example` : path;

/** What every list answers the seat, by its path: the status and the body. */
export async function readLists(send: Send, who: Who = 'seat'): Promise<Map<string, string>> {
  const answers = new Map<string, string>();
  for (const path of LISTS) {
    const headers = { authorization: `Bearer ${who}`, 'x-request-id': 'walk-the-lists' };
    const answer = await send({ method: 'GET', path: firstRequest(path), headers, body: null });
    answers.set(path, `${answer.status} ${textOf(answer)}`);
  }
  return answers;
}

export interface MadeFile {
  name: string;
  /** The hash the record holds of it. */
  sha256: string;
  bytes: Uint8Array;
}

interface Kept {
  id: string;
  state?: string;
  files: {
    code: string;
    /** The vehicle a file is made for; null for a file of the whole package. */
    vehicleRef: string | null;
    format: string;
    fileName: string;
    sha256: string;
  }[];
}

/**
 * One of each report file: a client's package (workbook, documents, deck), prepared by the seat
 * and approved by the second look, and a weekly issue (workbook, PDF).
 */
export async function makeReports(send: Send, dataset: SyntheticDataset): Promise<MadeFile[]> {
  const { asOf } = dataset;
  const periodEnd = latestQuarterEndOnOrBefore(asOf);
  const clientId = dataset.users.find((user) => user.clientIds.length > 0)?.clientIds[0];
  const post = async (who: Who, path: string, status: number, body: unknown): Promise<Kept> =>
    (await ask(send, who, 'POST', path, status, body)).json() as Kept;

  // A package cites an approved statistic, which one person proposes and another approves.
  const statistics = '/api/v1/approved-statistics';
  const statistic = await post('seat', statistics, 201, {
    name: 'co_investments_completed',
    asOf: containingQuarterEnd(addMonths(periodEnd, -9)),
    expiresAt: '2030-06-30',
  });
  await post('second-look', `${statistics}/${statistic.id}/commands`, 200, { command: 'approve' });

  const packages = '/api/v1/report-packages';
  const start = { clientId, periodEnd, asOf, basis: 'gross', label: 'preliminary' };
  const { id } = await post('seat', packages, 201, start);
  const commands = `${packages}/${id}/commands`;
  const generated = await post('seat', commands, 200, { command: 'generate' });
  if (generated.state === 'QAFailed')
    await post('second-look', commands, 200, {
      command: 'overrideQa',
      reason: 'The differences were gone through and are understood',
    });
  await post('seat', commands, 200, { command: 'submit' });
  const approved = await post('second-look', commands, 200, { command: 'approve' });

  const issues = '/api/v1/reports/weekly/issues';
  const issue = await post('seat', issues, 201, { asOf });

  const kept = [
    ...approved.files.map((file) => ({
      ...file,
      at: `${packages}/${id}/files/${file.code}${file.vehicleRef === null ? '' : `?vehicle=${encodeURIComponent(file.vehicleRef)}`}`,
    })),
    ...issue.files.map((file) => ({ ...file, at: `${issues}/${issue.id}/files/${file.format}` })),
  ];
  const made: MadeFile[] = [];
  for (const { at, fileName, sha256 } of kept) {
    const { bytes, headers } = await ask(send, 'seat', 'GET', at, 200);
    if (!(headers['content-disposition'] ?? '').includes(fileName))
      throw new Error(`${at} did not come as the file ${fileName}`);
    made.push({ name: fileName, sha256, bytes });
  }
  return made;
}

/** Opens a made file with the reader of its kind, and says how much is in it. */
export async function openFile({ name, sha256, bytes }: MadeFile): Promise<string> {
  const hash = createHash('sha256').update(bytes).digest('hex');
  if (hash !== sha256) throw new Error(`${name} is not the file the record holds`);
  const inflateRaw = nodeInflateRaw;
  switch (name.slice(name.lastIndexOf('.') + 1)) {
    case 'xlsx': {
      const { sheets } = await readWorkbook(bytes, { inflateRaw });
      return `${sheets.length} sheets, ${sheets.reduce((n, s) => n + s.rows.length, 0)} rows`;
    }
    case 'docx': {
      const { blocks } = await readDocumentLayout(bytes, { inflateRaw });
      return `${blocks.length} blocks`;
    }
    case 'pptx': {
      const { slides } = await readDeckLayout(bytes, { inflateRaw });
      return `${slides.length} slides, ${slides.reduce((n, s) => n + s.shapes.length, 0)} shapes`;
    }
    case 'pdf': {
      const { pages } = await readPdf(bytes, { inflate: nodeInflate });
      return `${pages.length} pages, ${pages.reduce((n, p) => n + p.text.length, 0)} letters`;
    }
    default:
      throw new Error(`${name} is of no kind a report is made in`);
  }
}
