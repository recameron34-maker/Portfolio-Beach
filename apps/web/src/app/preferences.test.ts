import { beforeEach, describe, expect, it } from 'vitest';
import {
  FIRST_PAGES,
  forgetPreferences,
  lookChoice,
  opensOnChoice,
  spacingChoice,
  startPreferences,
  titlesChoice,
} from './preferences.js';
import { textSize, setTextSize } from './text-size.js';
import { LOOKS, STANDARD_LOOK, cssVariables, paletteOf } from './theme.js';

const root = document.documentElement;
const sheets = (): string[] =>
  [...document.head.querySelectorAll('style')].map((style) => style.textContent);

beforeEach(() => {
  localStorage.clear();
  document.head.innerHTML = '<meta name="theme-color" content="#000000">';
  startPreferences();
});

describe('what a person changes about the portal (decision 0046)', () => {
  it('starts as the portal comes: navy and ivory, classic titles, roomy', () => {
    expect(lookChoice.get()).toBe(STANDARD_LOOK);
    expect(sheets()).toEqual([cssVariables()]);
    expect(root.dataset).toMatchObject({ ground: 'light', titles: 'classic', spacing: 'roomy' });
    expect(opensOnChoice.get()).toBe('usual');
  });

  it('puts another look on the page at once, in the one sheet, and tells the browser', () => {
    for (const { key } of LOOKS) {
      lookChoice.set(key);
      expect(sheets()).toEqual([cssVariables(key)]);
      expect(root.dataset.ground).toBe(paletteOf(key).dark ? 'dark' : 'light');
      expect(document.querySelector('meta')?.getAttribute('content')).toBe(
        paletteOf(key).tokens.ui.bg,
      );
    }
  });

  it('finds each of them again the next time', () => {
    lookChoice.set('evening');
    titlesChoice.set('plain');
    spacingChoice.set('compact');
    opensOnChoice.set('/portfolio');
    startPreferences();
    expect([
      lookChoice.get(),
      titlesChoice.get(),
      spacingChoice.get(),
      opensOnChoice.get(),
    ]).toEqual(['evening', 'plain', 'compact', '/portfolio']);
    expect(root.dataset).toMatchObject({ ground: 'dark', titles: 'plain', spacing: 'compact' });
  });

  it('goes back to the standard in one step, the text size too, and keeps nothing', () => {
    lookChoice.set('linen');
    spacingChoice.set('compact');
    setTextSize('largest');
    forgetPreferences();
    expect(lookChoice.get()).toBe(STANDARD_LOOK);
    expect(root.dataset.spacing).toBe('roomy');
    expect(textSize()).toBe('standard');
    expect(localStorage.length).toBe(0);
  });

  it('names the pages the portal can open on as the menu does', () => {
    expect(FIRST_PAGES.map(({ name }) => name)).toEqual([
      'As usual: Home, on a phone My work',
      'Home',
      'My work',
      'Team schedule',
      'Pipeline',
      'Portfolio',
    ]);
  });
});
