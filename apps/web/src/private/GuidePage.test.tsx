import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BOOK_KIND_SPECS } from '@pb/validation';
import { reportingPackageMachine } from '@pb/workflows';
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
import { commandLabel } from '../lib/states.js';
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

/** What a step says. */
const says = (step: string): string =>
  screen
    .getByText(step, { selector: '.pb-start-name' })
    .parentElement?.querySelector('.pb-start-gives')?.textContent ?? '';

/** Whether a step names a button: its words alone, in bold. */
const isNamed = (words: string): boolean =>
  screen.queryAllByText(
    (_text, element) => element?.tagName === 'B' && element.textContent === words,
  ).length > 0;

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
      'Find it and take it with you',
      'Where a figure comes from',
      'Working together',
    ]);
    expect(steps('Fill the portal')).toEqual([
      'Say who you are',
      'Add what you have',
      'Settle what it asks',
      'A figure it did not find',
      'A paper for several accounts',
      'Add it to the book',
      'Close the gaps',
      'Compare the totals',
    ]);
    expect(steps('As things happen').slice(0, 2)).toEqual(['What waits for you', 'What is due']);
    expect(steps('Each quarter')).toEqual([
      'Statements and reports',
      'A figure you give by hand each time',
      'Each statement against your record',
      'What your funds hold',
      'What is late',
      'Values',
      'What changed',
      'Client packages',
    ]);
    expect(steps('Find it and take it with you')).toEqual([
      'Anything by its name',
      'The same rows again',
      'A list in Excel',
      'Your own models',
    ]);
    expect(steps('Working together')).toEqual([
      'Who does what',
      'Inviting somebody',
      'A second look',
      'Saving',
      'Going back',
    ]);
  });

  // Each of these was said wrongly once, and somebody would have acted on it.
  it.each([
    ['Compare the totals', 'Performance'],
    ['A figure it did not find', 'A scan is a picture, and no word on it can be read'],
    ['A paper for several accounts', 'what you ticked is added, and the rest waits'],
    ['A call or distribution', 'Whoever reviews it says why it is right'],
    ['Its payment', 'whole amount'],
    ['What is due', 'a date that moves later does not move there'],
    ['Statements and reports', 'you do not open it'],
    ['Statements and reports', 'then there is no document to open'],
    ['A figure you give by hand each time', 'where they would read one of them otherwise'],
    ['A figure you give by hand each time', 'An approver puts them in use'],
    ['Each statement against your record', 'nothing is corrected by itself'],
    ['What your funds hold', 'the figures of the whole fund, not your part of them'],
    ['What is late', 'the portal sends nothing'],
    ['Who is where', 'Time away needs no reason'],
    ['Values', 'Locked as soon as it is added'],
    ['Client packages', 'an approver accepts it with a reason'],
    ['Anything by its name', 'the beginning of its text'],
    ['The same rows again', 'A viewer opens the views the team shares and keeps none'],
    ['No guesses', 'the page of the investment says of which day'],
    ['Its source', 'has no source there'],
    ['Who does what', 'is not shown Records, the clients, their packages or the audit trail'],
    ['A second look', 'a reviewer or the owner does'],
    ['Going back', 'The documents are not in it'],
  ])('under "%s" keeps the word that matters', (step, words) => {
    expect(says(step)).toContain(words);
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
    ['Taken in before', 'pages/book/AddFiles.tsx'],
    ['Read it here next time', 'pages/book/ReadNextTime.tsx'],
    ['Switch it off', 'pages/book/labels.ts'],
    ['Record the payment', 'pages/capital/NoticePayment.tsx'],
    ['New opportunity', 'pages/pipeline/Pipeline.tsx'],
    ['Edit', 'pages/book/RecordButton.tsx'],
    ['Add quarter', 'pages/book/InvestmentActions.tsx'],
    ['Add a document', 'pages/documents/AddDocument.tsx'],
    ['Write a reminder', 'pages/documents/LateByManager.tsx'],
    ['Record that you sent it', 'pages/documents/LateByManager.tsx'],
    ['Add a task', 'pages/work/Tasks.tsx'],
    ["Nobody's", 'pages/work/WorkPage.tsx'],
    ['Calendar file', 'pages/calendar/SchedulePage.tsx'],
    ['Add to the schedule', 'pages/calendar/SchedulePage.tsx'],
    ['Paste from Excel', 'pages/calendar/SchedulePage.tsx'],
    ['Start package', 'pages/reporting/packages/Packages.tsx'],
    ['Search', 'components/SearchBox.tsx'],
    ['Keep this view', 'components/KeptViews.tsx'],
    ['Download', 'components/DownloadTable.tsx'],
    ['Invite', 'private/TeamPage.tsx'],
    ['Take a second look', 'private/PrivateBar.tsx'],
    ['Download a copy', 'private/TeamPage.tsx'],
  ])('names the button "%s" as its page does', (words, page) => {
    expect(readFileSync(join(src, page), 'utf8')).toContain(words);
    expect(isNamed(words)).toBe(true);
  });

  // These two take their names from the kind of record, and those of a package from its commands.
  it('names the buttons that no page spells out', () => {
    const addOf = (kind: 'mark' | 'cash_flow'): string =>
      `Add ${BOOK_KIND_SPECS[kind].label.toLowerCase()}`;
    expect([addOf('mark'), addOf('cash_flow')].filter((words) => !isNamed(words))).toEqual([]);
    const steps = (['generate', 'submit', 'release'] as const).filter((command) =>
      reportingPackageMachine.commands.includes(command),
    );
    expect(steps).toHaveLength(3);
    expect(steps.map(commandLabel).filter((words) => !isNamed(words))).toEqual([]);
  });
});
