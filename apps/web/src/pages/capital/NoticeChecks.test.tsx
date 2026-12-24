import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CapitalNoticeDetail } from '@pb/contracts';
import { mockApi, ok } from '../../test/api-mock.js';
import { NOTICE_ID, noticeDetailFixture } from '../../test/fixtures-capital.js';
import { rolePrincipal } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { CapitalNoticePage } from './NoticeDetail.js';

vi.mock('@tanstack/react-router', async () => ({
  ...(await import('../../test/router-mock.js')).routerMock(),
  useParams: () => ({ id: NOTICE_ID.extracted }),
}));

const DETAIL = `/api/v1/capital-notices/${NOTICE_ID.extracted}`;
const COMMANDS = `${DETAIL}/commands`;
const SHARE =
  'It is 10% of the commitment. Example Co-Invest II was asked for 8%. At 8% it would be 2,000,000.';
const CHECKS: CapitalNoticeDetail['checks'] = [
  { rule: 'same_share', answer: 'stands_out', says: SHARE },
  {
    rule: 'time_to_pay',
    answer: 'not_known',
    says: 'It gives 2 weekdays from the notice to the due date.',
  },
  { rule: 'on_record_once', answer: 'fits', says: 'No other notice of this amount is on record.' },
];

async function open(over: Partial<CapitalNoticeDetail>): Promise<void> {
  const detail = noticeDetailFixture(over);
  mockApi({
    '/api/v1/auth/me': ok(rolePrincipal(['operations'])),
    [DETAIL]: ok(detail),
    [COMMANDS]: ok({ ...detail, state: 'Reviewed', rowVersion: detail.rowVersion + 1 }),
  });
  renderWithQuery(<CapitalNoticePage />);
  await screen.findByTestId('notice-banner');
}
const sent = (): unknown[] =>
  vi
    .mocked(globalThis.fetch)
    .mock.calls.filter(([url]) => url === COMMANDS)
    .map(([, init]): unknown => JSON.parse(init?.body as string));

describe('a notice checked before it is paid', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('says what our record says of it, a word and a sentence a line, in the order it was given', async () => {
    await open({ checks: CHECKS });
    const section = screen.getByRole('region', { name: 'Checked before it is paid' });
    const lines = within(section).getAllByRole('listitem');
    expect(lines.map((line) => line.textContent)).toEqual([
      `Stands out${SHARE}`,
      'Not knownIt gives 2 weekdays from the notice to the due date.',
      'FitsNo other notice of this amount is on record.',
    ]);
    // Never colour alone, and never red: what stands out is a question, not a mistake.
    expect(within(section).getByText('Stands out')).toHaveClass('pb-badge-watch');
    expect(within(section).getByText('Fits')).toHaveClass('pb-badge-good');
    expect(within(section).queryByTestId('notice-review')).not.toBeInTheDocument();
  });

  it('asks whoever reviews one that something stands out about why it is right, with what stands out', async () => {
    await open({ checks: CHECKS });
    await userEvent.click(screen.getByRole('button', { name: 'Review' }));
    const dialog = await screen.findByRole('dialog', { name: 'Review' });
    expect(dialog).toHaveTextContent(`. ${SHARE} Say why it is right as it is.`);
    // Nothing is sent before the reason is there.
    expect(sent()).toEqual([]);
    await userEvent.type(
      within(dialog).getByLabelText(/Reason/),
      'The other vehicle joined at the second closing.',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Review' }));
    expect(await screen.findByTestId('notice-action-status')).toHaveTextContent(/is now Reviewed/);
    expect(sent()).toEqual([
      { command: 'review', reason: 'The other vehicle joined at the second closing.' },
    ]);
  });

  it('asks for no reason where nothing stands out', async () => {
    await open({ checks: CHECKS.slice(1) });
    await userEvent.click(screen.getByRole('button', { name: 'Review' }));
    expect(await screen.findByTestId('notice-action-status')).toHaveTextContent(/is now Reviewed/);
    expect(sent()).toEqual([{ command: 'review' }]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('says who reviewed it, when and why, also once it is paid and nothing is checked any more', async () => {
    const by = { id: '00000000-0000-4000-8000-0000000000e1', name: 'Example Reviewer' };
    const at = '2025-07-11T14:05:00.000Z';
    await open({ state: 'Reviewed', review: { by, at, reason: 'It joined later.' } });
    const line = screen.getByTestId('notice-review');
    expect(line).toHaveTextContent(
      /^Reviewed by Example Reviewer on Jul 11, 2025: It joined later\.$/,
    );
    expect(screen.queryByText('Checked before it is paid')).not.toBeInTheDocument();
    cleanup();
    await open({ state: 'Reviewed', review: { by, at, reason: null } });
    expect(screen.getByTestId('notice-review')).toHaveTextContent(
      /^Reviewed by Example Reviewer on Jul 11, 2025\.$/,
    );
  });

  it('says nothing where there is nothing to say', async () => {
    await open({});
    expect(screen.queryByTestId('notice-checks')).not.toBeInTheDocument();
  });
});
