import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, ok } from '../test/api-mock.js';
import {
  overriddenDetailFixture,
  packageFileFixture,
  PKG_ID,
  PKG_PERSON,
} from '../test/fixtures-packages.js';
import { rolePrincipal } from '../test/fixtures-valuations.js';
import { renderWithQuery } from '../test/render.js';
import { computerIn } from '../test/zone.js';
import { PackageDetailPage } from './reporting/packages/PackageDetail.js';

/*
 * The pages on a computer in Chicago (decision 0041, D47). A moment is kept in UTC and shown on
 * the day it fell on where the person is; a date of the business has no hour and is the same
 * everywhere. Every other test of a page opens it in UTC, where the two cannot be told apart.
 */

const params = vi.hoisted(() => ({ id: '' }));

vi.mock('@tanstack/react-router', async () => ({
  ...(await import('../test/router-mock.js')).routerMockWithSearch(),
  useParams: () => ({ id: params.id }),
}));

computerIn('America/Chicago');

/** Eight in the evening of August 19 in Chicago, one in the morning of the 20th in UTC. */
const EVENING = '2025-08-20T01:00:00.000Z';

describe('a page on a computer in Chicago', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('a file is recorded as sent from the evening its package was released', async () => {
    const detail = overriddenDetailFixture({
      id: PKG_ID.released,
      state: 'Released',
      reviewer: PKG_PERSON.approver,
      approvedAt: '2025-08-18T14:05:00.000Z',
      releasedBy: PKG_PERSON.operations,
      releasedAt: EVENING,
      contentHash: 'a1b2c3d4'.repeat(8),
      rowVersion: 7,
      files: [packageFileFixture()],
    });
    params.id = detail.id;
    mockApi({
      [`/api/v1/report-packages/${detail.id}`]: ok(detail),
      '/api/v1/auth/me': ok(rolePrincipal(['operations'])),
    });
    renderWithQuery(<PackageDetailPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Record a distribution' }));
    const form = await screen.findByTestId('package-distribution-form');
    expect(within(form).getByLabelText(/^Sent on/)).toHaveValue('2025-08-19');
  });
});
