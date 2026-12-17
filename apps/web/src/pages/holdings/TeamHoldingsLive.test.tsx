import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import tableConfig from '../../../../../config/team_holdings_table.json';
import workbookConfig from '../../../../../config/team_holdings_workbook.json';
import { teamHoldingsConfig } from '@pb/validation';
import type { TeamHoldingsConfig } from '@pb/validation';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HoldingsFetch } from '../../lib/holdings/request.js';
import { FocusManagerHost } from '../../test/focus-manager.js';
import { LIVE_PAGE_WORDS, startLivePage } from './live.js';
import type { LivePageStart, StartedSignIn } from './live.js';
import { holdingsResponder } from './responder.js';
import { STAND_IN_PAGE, standInSignIn } from './synthetic.js';
import { TeamHoldingsLivePage } from './TeamHoldingsLive.js';

/*
 * The live Team holdings page's start (decision 0034, slice A6): its configuration first, then the
 * one sign-in of its build, which never starts on a configuration that is missing, malformed or of
 * the other kind. Nothing here reaches a network: the site's answer and Microsoft's are fakes.
 */

/** A configuration with a real-shaped address: never fetched, only refused. */
const REAL_SHAPED = {
  ...tableConfig,
  source: { ...tableConfig.source, organization: 'https://synthetic-team.crm.dynamics.com' },
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** The page's start with the site answering `config`, and counters on every other call it makes. */
function starting(
  config: unknown,
  { standIn = true, fetch }: { standIn?: boolean; fetch?: HoldingsFetch } = {},
) {
  const order: string[] = [];
  const readConfiguration = vi.fn(() => {
    order.push('configuration');
    return Promise.resolve(
      config instanceof Response ? config : new Response(JSON.stringify(config), { status: 200 }),
    );
  });
  const startSignIn = vi.fn((given: TeamHoldingsConfig): Promise<StartedSignIn> => {
    order.push(`sign-in for ${given.source.connection}`);
    return Promise.resolve({ signIn: standInSignIn(), notice: STAND_IN_PAGE });
  });
  const data = vi.fn<HoldingsFetch>(fetch ?? (() => Promise.reject(new TypeError('no network'))));
  const start: LivePageStart = {
    standIn,
    readConfiguration,
    startSignIn,
    platform: {
      fetch: data,
      wait: () => Promise.resolve(),
      inflateRaw: nodeInflateRaw,
      sha256Hex: null,
      now: () => '2026-01-06T09:00:00Z',
    },
  };
  return { start, order, readConfiguration, startSignIn, data };
}

describe('the live Team holdings page', () => {
  it('reads its configuration, then starts the sign-in once, and reads the made-up table over its pages', async () => {
    const run = starting(tableConfig, {
      fetch: holdingsResponder(teamHoldingsConfig.parse(tableConfig), 'paging'),
    });
    const page = startLivePage(run.start);
    await act(async () => {
      render(
        <FocusManagerHost>
          <TeamHoldingsLivePage start={page} />
        </FocusManagerHost>,
      );
      await page;
    });
    expect(screen.getByTestId('team-holdings-made-up')).toHaveTextContent(STAND_IN_PAGE);
    expect(run.order).toEqual(['configuration', 'sign-in for team_tables']);
    expect(run.data).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Sign in with Microsoft' }));
    fireEvent.change(screen.getByLabelText('As of'), { target: { value: '2025-12-31' } });
    await userEvent.click(screen.getByRole('button', { name: 'Read' }));
    await screen.findByTestId('team-holdings-rows');
    expect(screen.getByTestId('team-holdings-status')).toHaveTextContent(
      'from the table in 2 pages',
    );
    expect(screen.getByTestId('team-holdings-rows')).toHaveTextContent('Kelpwood Health');
    expect(run.data).toHaveBeenCalledTimes(2);
    expect(run.readConfiguration).toHaveBeenCalledTimes(1);
    expect(run.startSignIn).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['the live build, a made-up configuration', workbookConfig, false, LIVE_PAGE_WORDS.madeUp],
    ['the stand-in build, a real-shaped one', REAL_SHAPED, true, LIVE_PAGE_WORDS.real],
    ['no configuration', new Response('', { status: 404 }), true, LIVE_PAGE_WORDS.unread],
    [
      'an answer that is not JSON',
      new Response('<html>', { status: 200 }),
      true,
      LIVE_PAGE_WORDS.invalid,
    ],
    [
      'a configuration the contract refuses',
      { ...tableConfig, signIn: {} },
      true,
      LIVE_PAGE_WORDS.invalid,
    ],
  ] as const)(
    'stops before any sign-in or read on %s',
    async (_case, config, standIn, sentence) => {
      const run = starting(config, { standIn });
      expect(await startLivePage(run.start)).toEqual({ status: 'stopped', sentence });
      expect(run.startSignIn).not.toHaveBeenCalled();
      expect(run.data).not.toHaveBeenCalled();
    },
  );

  it('stops when the site cannot be reached or the sign-in cannot start, and says so on the page', async () => {
    const unreachable = starting(tableConfig);
    unreachable.readConfiguration.mockImplementation(() =>
      Promise.reject(new TypeError('offline')),
    );
    expect(await startLivePage(unreachable.start)).toEqual({
      status: 'stopped',
      sentence: LIVE_PAGE_WORDS.unread,
    });

    const failing = starting(tableConfig);
    failing.startSignIn.mockImplementation(() => Promise.reject(new Error('library')));
    const page = startLivePage(failing.start);
    await act(async () => {
      render(<TeamHoldingsLivePage start={page} />);
      await page;
    });
    expect(screen.getByTestId('team-holdings-stopped')).toHaveTextContent(LIVE_PAGE_WORDS.signIn);
    expect(screen.queryByRole('button', { name: 'Sign in with Microsoft' })).toBeNull();
    expect(failing.data).not.toHaveBeenCalled();
  });
});
