import { clearCredential } from '../app/session.js';
import { plural } from '../lib/format.js';
import type { BookDesk } from './desk.js';

/**
 * Signs out of the private area. What is not saved yet is saved first; when that does not work
 * the person decides whether to stay with their changes or leave without them.
 */
export async function leavePortal(
  desk: BookDesk,
  page: { ask: (question: string) => boolean; go: (address: string) => void } = {
    ask: (question) => window.confirm(question),
    go: (address) => {
      window.location.assign(address);
    },
  },
): Promise<void> {
  if (desk.waiting > 0) await desk.saveNow();
  if (
    desk.waiting > 0 &&
    !page.ask(`${plural(desk.waiting, 'change')} could not be saved. Sign out and lose them?`)
  )
    return;
  desk.close();
  clearCredential();
  await desk.server.signOut();
  // The same page without a record's address: with no session it asks to sign in.
  page.go(new URL('./', window.location.href).href);
}
