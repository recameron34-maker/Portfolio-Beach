import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, normalize, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

/** What the entry of the private portal loads before anything is opened. */
const PARTS = [
  'private/PrivatePortal',
  'private/start',
  'private/engine',
  'private/PrivateBar',
  'private/SavedLine',
  'private/GuidePage',
  'private/InvestorRelationsPage',
  'private/RelationsPage',
  'private/LogosPage',
  'private/TeamPage',
  'private/leave',
  'private/EarlierPortal',
  'pages/analytics/value-creation-tabs',
  'pages/analytics/map/MapTab',
  'pages/book/workbook',
  'components/WorkflowActions',
  'lib/table-workbook',
  'lib/everything-file',
  'pages/book/entry-workbook',
  'pages/book/entry-words',
  'pages/book/totals-workbook',
] as const;

const src = [resolve('apps/web/src'), resolve('src')].find((dir) => existsSync(dir)) ?? '';

/** Every file the app asks for only when it is used, by its place under src; not the demo's own. */
function loadedLate(): string[] {
  const found = new Set<string>();
  for (const file of readdirSync(src, { recursive: true, encoding: 'utf8' })) {
    if (!/\.tsx?$/.test(file) || /\.test\.tsx?$/.test(file) || file.startsWith('test')) continue;
    for (const [, name = ''] of readFileSync(join(src, file), 'utf8').matchAll(
      /\bimport\(\s*'(\.[^']+)\.js'\s*\)/g,
    ))
      found.add(normalize(join(file, '..', name)));
  }
  found.delete('preview/shim');
  return [...found];
}

vi.mock('./app/router.js', () => ({ router: { history: {} } }));
vi.mock('./app/env.js', () => ({ previewMode: false, privateMode: true }));

/** Loads the entry; `missing` is a part whose file does not come. */
async function enter(missing?: (typeof PARTS)[number]): Promise<string[]> {
  const loaded: string[] = [];
  for (const part of PARTS)
    vi.doMock(`./${part}.js`, () => {
      if (part === missing) throw new TypeError('Failed to fetch dynamically imported module');
      loaded.push(part);
      return {
        PrivatePortal: () => 'The portal',
        PortalStart: class {},
        createEngine: () => undefined,
      };
    });
  await import('./main.js');
  await vi.waitFor(() => {
    expect(document.getElementById('root')).not.toBeEmptyDOMElement();
  });
  return loaded;
}

beforeEach(() => {
  document.body.innerHTML = '<div id="root"></div>';
});
afterEach(() => {
  vi.resetModules();
  document.body.innerHTML = '';
});

describe('the entry of the app', () => {
  it('never tries to make a program of a text, which the policy of a page forbids', async () => {
    await enter();
    expect(z.config().jitless).toBe(true);
    // Said before anything is checked: zod tries it once, as the first object is described.
    const [first] = /^import .*$/m.exec(readFileSync(join(src, 'main.tsx'), 'utf8')) ?? [];
    expect(first).toBe("import './app/no-eval.js';");
  });
});

describe('the entry of the private portal', () => {
  it('has every part of the page before it opens, also those that are used later', async () => {
    // Later the sign-in may have ended, the connection may be gone, or a new release of the site
    // may have other names for its files.
    expect((await enter()).sort()).toEqual([...PARTS].sort());
    expect(loadedLate().sort()).toEqual([...PARTS].sort());
    expect(document.getElementById('root')).toHaveTextContent('The portal');
  });

  it.each(['private/PrivatePortal', 'private/PrivateBar'] as const)(
    'says what to do when a part does not come (%s)',
    async (missing) => {
      await enter(missing);
      expect(document.getElementById('root')).toHaveTextContent(
        'The portal could not be loaded. Check your connection, then reload this page.',
      );
    },
  );
});
