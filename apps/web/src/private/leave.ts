import { clearCredential } from '../app/session.js';
import { plural } from '../lib/format.js';
import type { BookDesk } from './desk.js';
import { SignedOutError } from './server.js';
import type { PrivateServer } from './server.js';

/** Ends the sign-in. True only when the private area says that nobody is signed in any more. */
async function signedOut(server: PrivateServer): Promise<boolean> {
  await server.signOut();
  return server.state().then(
    () => false,
    (error: unknown) => error instanceof SignedOutError,
  );
}

/**
 * Signs out of the private area. What is not saved yet is saved first; when that does not work
 * the person decides whether to stay with their changes or leave without them. The page goes only
 * once the sign-in has ended: whoever uses this computer next could open the portal otherwise.
 */
export async function leavePortal(
  desk: BookDesk,
  page: {
    ask: (question: string) => boolean;
    tell: (words: string) => void;
    go: (address: string) => void;
  } = {
    ask: (question) => window.confirm(question),
    tell: (words) => {
      window.alert(words);
    },
    go: (address) => {
      window.location.assign(address);
    },
  },
): Promise<void> {
  if (desk.waiting > 0) await desk.saveNow();
  const { waiting } = desk;
  if (
    waiting > 0 &&
    !page.ask(
      `${plural(waiting, 'change')} could not be saved. Sign out and lose ${waiting === 1 ? 'it' : 'them'}?`,
    )
  )
    return;
  if (!(await signedOut(desk.server))) {
    page.tell(
      'The private area did not answer, so this browser is still signed in. Check your connection, then sign out again.',
    );
    return;
  }
  desk.close();
  clearCredential();
  // The same page without a record's address: with no session it asks to sign in.
  page.go(new URL('./', window.location.href).href);
}
