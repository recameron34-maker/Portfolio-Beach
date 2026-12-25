import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { groundFirst } from './ground-first.js';
import { startPreferences } from './preferences.js';
import { LOOKS, paletteOf } from './theme.js';

const root = document.documentElement;
/** The lines as the browser runs them, in the head of the page. */
const run = (): void => {
  // eslint-disable-next-line @typescript-eslint/no-implied-eval, @typescript-eslint/no-unsafe-call -- they are a script of their own
  new Function(groundFirst())();
};

beforeEach(() => {
  localStorage.clear();
  root.removeAttribute('style');
});
afterEach(() => vi.restoreAllMocks());

it('puts the ground of a dark look under the page before the portal has loaded', () => {
  for (const { key } of LOOKS) {
    root.removeAttribute('style');
    localStorage.setItem('pb-look', key);
    run();
    const { dark, tokens } = paletteOf(key);
    const ground = document.createElement('i').style;
    if (dark) ground.background = tokens.ui.bg;
    expect(root.style.background, key).toBe(ground.background);
  }
});

it('leaves the page to the look once that is there', () => {
  localStorage.setItem('pb-look', 'evening');
  run();
  startPreferences();
  expect(root.style.background).toBe('');
});

it('stays quiet where nothing can be read, or what is kept is no look', () => {
  localStorage.setItem('pb-look', 'toString');
  run();
  expect(root.style.background).toBe('');
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  expect(() => run()).not.toThrow();
});
