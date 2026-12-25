import { homeChoice } from '../lib/home-cards.js';
import { previewMode } from './env.js';
import { keptChoice, oneOf } from './kept-choice.js';
import type { KeptChoice } from './kept-choice.js';
import { NAV_GROUPS } from './nav.js';
import { textSizeChoice } from './text-size.js';
import { LOOKS, STANDARD_LOOK, cssVariables, paletteOf } from './theme.js';

/*
 * What a person changes about the portal under Preferences (decision 0046): its look, the letters
 * of its titles, the room on its pages and the page it opens on. The text size is beside this
 * file, the cards of Home are in lib/home-cards.ts. Each is kept in this browser.
 */

let sheet: HTMLStyleElement | null = null;

/** The colours, by a key of config/brand.json > looks. The styles read them as CSS variables. */
export const lookChoice = keptChoice<string>({
  key: 'pb-look',
  standard: STANDARD_LOOK,
  read: oneOf(LOOKS),
  show: (look) => {
    if (sheet?.isConnected !== true)
      sheet = document.head.appendChild(document.createElement('style'));
    sheet.textContent = cssVariables(look);
    const { dark, tokens } = paletteOf(look);
    document.documentElement.dataset.ground = dark ? 'dark' : 'light';
    // The look has its ground now; the one that stood in for it goes (app/ground-first.ts).
    document.documentElement.style.removeProperty('background');
    // The bar of a phone's browser, and the portal's own on a home screen.
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', tokens.ui.bg.toUpperCase());
  },
});

/** The letters of titles and key figures. */
export const TITLES = [
  { key: 'classic', name: 'Classic', about: 'With serifs, as in a printed report' },
  { key: 'plain', name: 'Plain', about: 'The letters of everything else on the page' },
] as const;
type Titles = (typeof TITLES)[number]['key'];

export const titlesChoice = keptChoice<Titles>({
  key: 'pb-titles',
  standard: 'classic',
  read: oneOf(TITLES),
  show: (titles) => {
    document.documentElement.dataset.titles = titles;
  },
});

/** The room around words, rows and cards. */
export const SPACINGS = [
  { key: 'roomy', name: 'Roomy', about: 'Easy on the eye' },
  { key: 'compact', name: 'Compact', about: 'More on a screen' },
] as const;
type Spacing = (typeof SPACINGS)[number]['key'];

export const spacingChoice = keptChoice<Spacing>({
  key: 'pb-spacing',
  standard: 'roomy',
  read: oneOf(SPACINGS),
  show: (spacing) => {
    document.documentElement.dataset.spacing = spacing;
  },
});

const OPENS_ON = ['/', '/work', '/schedule', '/pipeline', '/portfolio'] as const;
/** The page the portal opens on; `usual` leaves it to the screen (app/first-page.ts). */
export type OpensOn = 'usual' | (typeof OPENS_ON)[number];

export const FIRST_PAGES: readonly { key: OpensOn; name: string }[] = [
  { key: 'usual', name: previewMode ? 'As usual: Home' : 'As usual: Home, on a phone My work' },
  ...OPENS_ON.map((key) => ({
    key,
    name: NAV_GROUPS.find(({ to }) => to === key)?.label ?? key,
  })),
];

export const opensOnChoice = keptChoice<OpensOn>({
  key: 'pb-opens-on',
  standard: 'usual',
  read: oneOf(FIRST_PAGES),
});

const CHOICES: readonly Omit<KeptChoice<never>, 'get' | 'set'>[] = [
  lookChoice,
  titlesChoice,
  spacingChoice,
  opensOnChoice,
  textSizeChoice,
  homeChoice,
];

/** Before the first page is drawn: everything as this person left it. */
export function startPreferences(): void {
  for (const choice of CHOICES) choice.start();
}

/** Everything back as the portal comes. */
export function forgetPreferences(): void {
  for (const choice of CHOICES) choice.forget();
}

/** Whether everything is as the portal comes. */
export const isAllStandard = (): boolean => CHOICES.every((choice) => choice.isStandard());

/** Tells whoever draws by any of it, until the returned function is called. */
export function onPreferences(heard: () => void): () => void {
  const ends = CHOICES.map((choice) => choice.on(heard));
  return () => {
    for (const end of ends) end();
  };
}
