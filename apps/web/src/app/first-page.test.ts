import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({ previewMode: false }));
vi.mock('./env.js', () => env);

/** The module as a page that was just loaded has it: nothing opened yet. */
async function loaded(narrow: boolean) {
  vi.resetModules();
  vi.stubGlobal('matchMedia', () => ({ matches: narrow }));
  return import('./first-page.js');
}

beforeEach(() => {
  env.previewMode = false;
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('what the portal opens on', () => {
  it('is what waits for the person on a phone, and Home on a desk', async () => {
    expect((await loaded(true)).firstPage()).toBe('/work');
    expect((await loaded(false)).firstPage()).toBe('/');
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

  it('never moves somebody away from a page they were sent to', async () => {
    const { opensElsewhere } = await loaded(true);
    expect(opensElsewhere('/portfolio')).toBe(false);
    // And Home, tapped from there, is Home.
    expect(opensElsewhere('/')).toBe(false);
  });
});
