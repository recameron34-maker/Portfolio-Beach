import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ANALYTICS_TABS,
  ADMIN_TABS,
  BOOK_LINKS,
  CAPITAL_TABS,
  DATA_LINKS,
  DOCUMENTS_TABS,
  NAV_GROUPS,
  NOT_IN_PRIVATE,
  PORTFOLIO_TABS,
  REPORTING_TABS,
  VALUATION_TABS,
} from '../app/nav.js';
import GuidePage from './GuidePage.js';
import { TEAM_LINK } from './nav.js';

vi.mock('../app/env.js', () => ({ previewMode: false, privateMode: true }));
vi.mock('@tanstack/react-router', async () =>
  (await import('../test/router-mock.js')).routerMock(),
);

const src = [resolve('apps/web/src'), resolve('src')].find((dir) => existsSync(dir)) ?? '';

/** The parts of the guide, each by its title, with the names of its steps in order. */
const steps = (part: string): string[] =>
  within(screen.getByRole('list', { name: part }))
    .getAllByRole('listitem')
    .map((step) => step.querySelector('.pb-start-name')?.textContent ?? '');

describe('the guide of the private portal', () => {
  beforeEach(() => {
    render(<GuidePage />);
  });
  afterEach(cleanup);

  it('says what is done once, as things happen and each quarter, in the order it is done', () => {
    expect(screen.getByRole('heading', { level: 1, name: 'Guide' })).toBeInTheDocument();
    // Beside a title stands when it is done.
    expect(
      screen
        .getAllByRole('heading', { level: 2 })
        .map((title) => title.firstElementChild?.textContent),
    ).toEqual([
      'Fill the portal',
      'As things happen',
      'Each quarter',
      'Where a figure comes from',
      'Working together',
    ]);
    expect(steps('Fill the portal')).toEqual([
      'Add what you have',
      'Settle what it asks',
      'Add it to the book',
      'Close the gaps',
      'Compare the totals',
    ]);
    expect(steps('Each quarter')).toEqual([
      'Statements and reports',
      'Values',
      'What changed',
      'Client packages',
    ]);
  });

  it('leads only to pages this portal has', () => {
    const pages = new Set<string>(
      [
        NAV_GROUPS,
        PORTFOLIO_TABS,
        DOCUMENTS_TABS,
        VALUATION_TABS,
        CAPITAL_TABS,
        REPORTING_TABS,
        ANALYTICS_TABS,
        ADMIN_TABS,
        BOOK_LINKS,
        DATA_LINKS,
        [TEAM_LINK],
      ]
        .flat()
        .map(({ to }) => to)
        .filter((to) => !NOT_IN_PRIVATE.has(to)),
    );
    const links = screen.getAllByRole('link').map((link) => link.getAttribute('href') ?? '');
    expect(links.length).toBeGreaterThan(12);
    expect(links.filter((href) => !pages.has(href))).toEqual([]);
  });

  // A button that gets another name has to get it here too.
  it.each([
    ['Add to the book', 'pages/book/Reading.tsx'],
    ['Send for review', 'pages/book/Reading.tsx'],
    ['Record the payment', 'pages/capital/NoticePayment.tsx'],
    ['Generate expected documents', 'pages/documents/ExpectedDocuments.tsx'],
    ['Start package', 'pages/reporting/packages/Packages.tsx'],
    ['Take a second look', 'private/PrivateBar.tsx'],
    ['Download a copy', 'private/TeamPage.tsx'],
  ])('names the button "%s" as its page does', (words, page) => {
    expect(readFileSync(join(src, page), 'utf8')).toContain(words);
    expect(
      screen.getAllByText(
        (_text, element) => element?.tagName === 'B' && element.textContent === words,
      ),
    ).not.toHaveLength(0);
  });
});
