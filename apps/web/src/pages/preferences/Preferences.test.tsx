import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  lookChoice,
  opensOnChoice,
  spacingChoice,
  startPreferences,
  titlesChoice,
} from '../../app/preferences.js';
import { textSize } from '../../app/text-size.js';
import { LOOKS } from '../../app/theme.js';
import { homeChoice } from '../../lib/home-cards.js';
import { mockApi, ok } from '../../test/api-mock.js';
import { principalFixture } from '../../test/fixtures.js';
import { renderWithQuery } from '../../test/render.js';
import { PreferencesPage } from './Preferences.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);

beforeEach(() => {
  localStorage.clear();
  startPreferences();
  homeChoice.start();
  mockApi({ '/api/v1/auth/me': ok(principalFixture()) });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const group = (name: string): HTMLElement => screen.getByRole('group', { name });
const radio = (of: string, name: string): HTMLElement =>
  within(group(of)).getByRole('radio', { name });

/** The names of the cards in one of the two lists, in their order. */
const cardsIn = (list: string): string[] =>
  within(screen.getByRole('list', { name: list }))
    .getAllByRole('listitem')
    .map((row) => row.querySelector('.pb-pref-name')?.textContent ?? '');
const ON_HOME = 'On your Home page, in this order';
const OFF_HOME = 'Not on it now';

describe('Preferences (decision 0046)', () => {
  it('offers every look with a picture of it, and wears the chosen one at once', async () => {
    const user = userEvent.setup();
    renderWithQuery(<PreferencesPage />);
    const looks = within(group('Look')).getAllByRole('radio');
    expect(looks.map((look) => look.getAttribute('value'))).toEqual(LOOKS.map(({ key }) => key));
    expect(group('Look').querySelectorAll('svg')).toHaveLength(LOOKS.length);
    expect(radio('Look', 'Navy and ivory')).toBeChecked();
    expect(radio('Look', 'Evening')).toHaveAccessibleDescription(/for a dim room/);
    await user.click(radio('Look', 'Evening'));
    expect(radio('Look', 'Evening')).toBeChecked();
    expect(document.documentElement.dataset.ground).toBe('dark');
    // Remembered by this browser, and by nothing else.
    expect(localStorage.getItem('pb-look')).toBe('evening');
  });

  it('sets the size of the text, the letters of titles and the room between lines', async () => {
    const user = userEvent.setup();
    renderWithQuery(<PreferencesPage />);
    await user.click(radio('Text size', 'Large'));
    expect(textSize()).toBe('large');
    await user.click(radio('Titles', 'Plain'));
    expect(document.documentElement.dataset.titles).toBe('plain');
    await user.click(radio('Spacing', 'Compact'));
    expect(document.documentElement.dataset.spacing).toBe('compact');
  });

  it('is worked with the arrow keys, as any group of choices is', async () => {
    const user = userEvent.setup();
    renderWithQuery(<PreferencesPage />);
    radio('Spacing', 'Roomy').focus();
    await user.keyboard('{ArrowRight}');
    expect(spacingChoice.get()).toBe('compact');
    expect(radio('Spacing', 'Compact')).toHaveFocus();
  });

  it('says which page the portal opens on', async () => {
    const user = userEvent.setup();
    renderWithQuery(<PreferencesPage />);
    expect(radio('The portal opens on', 'As usual: Home, on a phone My work')).toBeChecked();
    await user.click(radio('The portal opens on', 'Pipeline'));
    expect(opensOnChoice.get()).toBe('/pipeline');
  });

  it('starts from the cards of the role, and moves one a place at a time', async () => {
    const user = userEvent.setup();
    renderWithQuery(<PreferencesPage />);
    await screen.findByRole('button', { name: 'Hide Your work' });
    const usual = [
      'Your work',
      'Key figures',
      'Attention',
      'Capital activity',
      'Exposure by vehicle',
      'NAV by quarter',
      'Data health',
    ];
    expect(cardsIn(ON_HOME)).toEqual(usual);
    const up = screen.getByRole('button', { name: 'Move Attention up' });
    await user.click(up);
    expect(cardsIn(ON_HOME).slice(0, 3)).toEqual(['Your work', 'Attention', 'Key figures']);
    expect(screen.getByRole('status')).toHaveTextContent('Attention is now 2 of 7.');
    // The button that was pressed keeps the keyboard, so it can be pressed again.
    expect(screen.getByRole('button', { name: 'Move Attention up' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(cardsIn(ON_HOME)[0]).toBe('Attention');
    // At the top it goes no further, and the button says so without losing the keyboard.
    expect(screen.getByRole('button', { name: 'Move Attention up' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Move Attention up' })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Move Attention down' }));
    expect(cardsIn(ON_HOME)[1]).toBe('Attention');
    expect(homeChoice.get()?.slice(0, 2)).toEqual(['work', 'attention']);
  });

  it('hides a card, shows another, and goes back to the usual ones', async () => {
    const user = userEvent.setup();
    renderWithQuery(<PreferencesPage />);
    await user.click(await screen.findByRole('button', { name: 'Hide Data health' }));
    expect(cardsIn(ON_HOME)).not.toContain('Data health');
    expect(cardsIn(OFF_HOME)).toContain('Data health');
    expect(screen.getByRole('status')).toHaveTextContent('Data health is off your Home page.');
    // The keyboard goes on with the card beside it.
    expect(screen.getByRole('button', { name: 'Hide NAV by quarter' })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Show Deals in progress' }));
    expect(cardsIn(ON_HOME).at(-1)).toBe('Deals in progress');
    expect(screen.getByRole('status')).toHaveTextContent(
      'Deals in progress is on your Home page, at the end.',
    );
    await user.click(screen.getByRole('button', { name: 'Back to the usual cards' }));
    expect(homeChoice.get()).toBeNull();
    expect(cardsIn(ON_HOME).at(-1)).toBe('Data health');
    expect(screen.queryByRole('button', { name: 'Back to the usual cards' })).toBeNull();
  });

  it('says so when every card is hidden', async () => {
    homeChoice.set([]);
    renderWithQuery(<PreferencesPage />);
    expect(await screen.findByText('No card is on your Home page')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: ON_HOME })).toBeNull();
  });

  it('puts everything back as the portal comes, and forgets what was kept', async () => {
    const user = userEvent.setup();
    renderWithQuery(<PreferencesPage />);
    expect(screen.queryByRole('button', { name: 'Back to the standard' })).toBeNull();
    await user.click(radio('Look', 'Light linen'));
    await user.click(radio('Titles', 'Plain'));
    await user.click(await screen.findByRole('button', { name: 'Hide Data health' }));
    await user.click(screen.getByRole('button', { name: 'Back to the standard' }));
    expect(lookChoice.get()).toBe(LOOKS[0]?.key);
    expect(titlesChoice.get()).toBe('classic');
    expect(homeChoice.get()).toBeNull();
    expect(localStorage).toHaveLength(0);
    expect(screen.getByRole('status')).toHaveTextContent('Everything is as the portal comes.');
  });
});
