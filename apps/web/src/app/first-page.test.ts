import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({ previewMode: false }));
vi.mock('./env.js', () => env);

/** The module as a page that was just loaded has it: nothing opened yet. */
async function loaded(narrow: boolean) {
  vi.resetModules();
  vi.stubGlobal('matchMedia', () => ({ matches: narrow }));
  (await import('./preferences.js')).startPreferences();
  return import('./first-page.js');
}

beforeEach(() => {
  env.previewMode = false;
  localStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('what the portal opens on', () => {
  it('is what waits for the person on a phone, and Home on a desk', async () => {
    expect((await loaded(true)).firstPage()).toBe('/work');
    expect((await loaded(false)).firstPage()).toBe('/');
  });

  it('is the page a person chose, on any screen (decision 0046)', async () => {
    localStorage.setItem('pb-opens-on', '/portfolio');
    for (const narrow of [true, false]) {
      const { firstPage, opensElsewhere } = await loaded(narrow);
      expect(firstPage()).toBe('/portfolio');
      expect(opensElsewhere('/')).toBe(true);
      expect(opensElsewhere('/')).toBe(false);
    }
    localStorage.setItem('pb-opens-on', '/');
    expect((await loaded(true)).firstPage()).toBe('/');
  });

  it('is Home in the demo, on any screen', async () => {
    env.previewMode = true;
    const { firstPage, opensElsewhere } = await loaded(true);
    expect(firstPage()).toBe('/');
    expect(opensElsewhere('/')).toBe(false);
  });

  it('leaves Home where its link says it is once the portal is open', async () => {
    const { opensElsewhere } = await loaded(true);
    expect(opensElsewhere('/')).toBe(true);
    expect(opensElsewhere('/')).toBe(false);
  });

  it('leaves a person on Home who loads Home again', async () => {
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue([
      { type: 'reload' } as PerformanceNavigationTiming,
    ]);
    expect((await loaded(true)).opensElsewhere('/')).toBe(false);
  });

  it('never moves somebody away from a page they were sent to', async () => {
    const { opensElsewhere } = await loaded(true);
    expect(opensElsewhere('/portfolio')).toBe(false);
    // And Home, tapped from there, is Home.
    expect(opensElsewhere('/')).toBe(false);
  });
});
