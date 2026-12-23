import { beforeEach, describe, expect, it } from 'vitest';
import { capitalNoticeControlDetail } from '@pb/contracts';
import { computerIn } from '../test/zone.js';
import { createPreviewFetch } from './shim.js';
import {
  BANK_DETAILS,
  FUND_NAME,
  IDS,
  USERS,
  buildWorld,
  send,
  testBook,
} from './test-fixtures.js';

/*
 * The demo for a visitor in Chicago (decision 0041, D47). It writes its moments down as the API
 * does and tells their days as the pages do, by the visitor's own computer. Every other test of
 * the demo runs in UTC, where a moment and its day cannot be told apart.
 */

computerIn('America/Chicago');

const never: typeof fetch = () => Promise.reject(new Error('no network in the preview'));
let ids = 0;
/** Eight in the evening of June 30 in Chicago, one in the morning of July 1 in UTC. */
const env = {
  newId: (): string => `5a000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`,
  now: (): string => '2025-07-01T01:00:00.000Z',
};
const setup = (): typeof fetch =>
  createPreviewFetch(buildWorld().fixtures, never, { env, book: testBook() });

beforeEach(() => {
  window.__pbPreviewMisses = [];
});

describe('the demo for a visitor in Chicago', () => {
  it('says that wire instructions changed on the day it was there, and holds to the day the hold ends in UTC', async () => {
    const f = setup();
    const proposed = await send(f, USERS.ops.externalId, 'POST', '/api/v1/wire-instructions', {
      sponsorFundId: IDS.fund,
      counterpartyName: FUND_NAME,
      bankDetails: BANK_DETAILS.Verified,
    });
    expect(proposed.status, proposed.text).toBe(201);
    const path = `/api/v1/capital-notices/${IDS.notice.wireChange}`;
    const { notes } = capitalNoticeControlDetail.parse(
      (await send(f, USERS.head.externalId, 'GET', path)).json,
    );
    expect(notes).toContain(
      'Wire instructions changed on Jun 30, 2025; release is held until Jul 31, 2025 (SEC-12.3).',
    );
  });
});
