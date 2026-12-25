import brand from '../../../../config/brand.json' with { type: 'json' };

/**
 * A page is white until its program has loaded: a flash of light, each time, for a person who chose
 * a dark look (decision 0046). So these few lines run before anything is drawn and put the ground
 * of that look under the page; app/preferences.ts takes it away once the look itself is there. The
 * build writes them to a file of their own (vite.config.ts), since no script may stand in a page.
 */
export function groundFirst(): string {
  const grounds = Object.fromEntries(
    brand.looks.filter(({ dark }) => dark).map(({ key, colors }) => [key, colors.ui.bg]),
  );
  return [
    'try {',
    `  const ground = ${JSON.stringify(grounds)}[localStorage.getItem('pb-look')];`,
    '  if (ground) document.documentElement.style.background = ground;',
    '} catch {',
    '  // A browser that keeps nothing opens in the standard look, which is light.',
    '}',
    '',
  ].join('\n');
}
