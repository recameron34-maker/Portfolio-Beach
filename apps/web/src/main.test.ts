import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** What the entry of the private portal loads before anything is opened. */
const PARTS = ['PrivatePortal', 'start', 'engine', 'PrivateBar', 'TeamPage', 'leave'] as const;

vi.mock('./app/router.js', () => ({ router: { history: {} } }));
vi.mock('./app/env.js', () => ({ previewMode: false, privateMode: true }));

/** Loads the entry; `missing` is a part whose file does not come. */
async function enter(missing?: (typeof PARTS)[number]): Promise<string[]> {
  const loaded: string[] = [];
  for (const part of PARTS)
    vi.doMock(`./private/${part}.js`, () => {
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

describe('the entry of the private portal', () => {
  it('has every part of the page before it opens, also those that are used later', async () => {
    // Later the sign-in may have ended, and the private area gives its files to nobody else.
    expect((await enter()).sort()).toEqual([...PARTS].sort());
    expect(document.getElementById('root')).toHaveTextContent('The portal');
  });

  it.each(['PrivatePortal', 'PrivateBar'] as const)(
    'says what to do when a part does not come (%s)',
    async (missing) => {
      await enter(missing);
      expect(document.getElementById('root')).toHaveTextContent(
        'The portal could not be loaded. Check your connection, then reload this page.',
      );
    },
  );
});
