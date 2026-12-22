import { describe, expect, it, vi } from 'vitest';
import { BOOK_LINKS, DATA_LINKS, NAV_GROUPS } from '../app/nav.js';
import { focusOf, navFor, ROLE_FOCUS } from './role-focus.js';

vi.mock('../app/env.js', () => ({ previewMode: true, privateMode: false }));

/** The demo has no book of a team's own, so no link in it leads to one. */
describe('the navigation of the demo', () => {
  const own = BOOK_LINKS.map(({ to }) => to);
  const paths = (links: readonly { to: string }[]): string[] => links.map(({ to }) => to);

  it('keeps the usual order without the files and the records', () => {
    expect(paths(navFor(null).data)).toEqual(paths(DATA_LINKS));
  });

  it.each(Object.keys(ROLE_FOCUS.roles))(
    'leads %s to neither, in the navigation or the work',
    (role) => {
      const focus = focusOf([role]);
      const nav = navFor(focus);
      const all = paths([...nav.focus, ...nav.more, ...nav.data]);
      expect([...all].sort()).toEqual(paths([...NAV_GROUPS, ...DATA_LINKS]).sort());
      for (const to of own) {
        expect(all).not.toContain(to);
        expect(paths(focus?.work ?? [])).not.toContain(to);
      }
      // What is left of the role's work is still worth a list.
      expect(focus?.work.length).toBeGreaterThan(0);
    },
  );
});
