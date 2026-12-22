import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AssistantsPage } from './Assistants.js';
import {
  analyticsFixture,
  capitalNoticesFixture,
  flagsFixture,
  mockApi,
  wallListFixture,
  watchlistFixture,
  weeklyReportFixture,
  withQueries,
} from './test-support.js';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children: unknown; to: string }) => (
    <a href={to}>{children as never}</a>
  ),
}));
vi.mock('../../app/env.js', () => ({ previewMode: false, privateMode: true }));

/**
 * The switch of the assistant is there for a model. The private portal calls none: its questions
 * are answered from the book in the page, so there is nothing to switch off and nobody who could.
 */
describe('Ask Portfolio Beach in the private portal', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });
  const open = async (): Promise<HTMLElement> => {
    mockApi({
      '/api/v1/flags': { body: flagsFixture(false) },
      '/api/v1/analytics/summary': { body: analyticsFixture() },
      '/api/v1/monitoring/watchlist': { body: watchlistFixture() },
      '/api/v1/capital-notices': { body: capitalNoticesFixture() },
      '/api/v1/reports/weekly': { body: weeklyReportFixture() },
      '/api/v1/walls': { body: wallListFixture() },
    });
    render(withQueries(<AssistantsPage />));
    return screen.findByTestId('assistant-questions');
  };

  it('answers from the book, with no switch, no badge of a model and no wall to ask about', async () => {
    const questions = await open();
    expect(screen.queryByTestId('assistant-disabled')).toBeNull();
    expect(screen.queryByText(/^(On|Off)$/)).toBeNull();
    expect(within(questions).getAllByRole('button')).toHaveLength(7);
    expect(screen.queryByRole('button', { name: /walled/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Which valuations are stale?' }));
    const answer = await screen.findByTestId('assistant-answer');
    expect(await within(answer).findByTestId('assistant-paragraphs')).toHaveTextContent(
      'PB-0015 Tidewater Foods',
    );
    expect(within(answer).queryByText('AI draft')).toBeNull();
  });

  it('does not answer a typed question with one that is not listed', async () => {
    await open();
    await userEvent.type(screen.getByLabelText('Or type a question'), 'who is behind the wall');
    await userEvent.click(screen.getByRole('button', { name: 'Ask' }));
    expect(screen.getByTestId('assistant-unmatched')).toHaveTextContent('Only the questions');
  });
});
