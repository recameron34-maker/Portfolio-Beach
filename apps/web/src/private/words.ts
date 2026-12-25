import type { DeskView, News } from './desk.js';
import type { SeatRole } from './engine.js';
import type { LostChange } from './replay.js';
import { SignedOutError } from './server.js';
import type { SavedBook } from './server.js';
import { formatDate, plural } from '../lib/format.js';

/** What a seat may do, in one line (decision 0041, D5). */
export const SEAT_WORDS: Readonly<Record<SeatRole, { name: string; does: string }>> = {
  owner: { name: 'Owner', does: 'Everything, and who has access' },
  editor: { name: 'Editor', does: 'Adds files and records, prepares values and reports' },
  reviewer: { name: 'Reviewer', does: 'Reads everything and approves what others prepared' },
  reader: { name: 'Viewer', does: 'Reads only' },
};

/** What a failed action came to, in words. */
export function wordsOf(error: unknown): string {
  // Read after the next sign-in: until then the page is covered.
  if (error instanceof SignedOutError)
    return 'Your sign-in had ended, so this was not done. Try it again.';
  return error instanceof Error && error.message !== ''
    ? error.message
    : 'This did not work. Try again.';
}

/** "Robin Sample, viewer": who an entry of the activity is about, as this page names the roles. */
export const activityDetail = (detail: string): string =>
  detail.replace(
    / · (editor|reviewer|reader)$/,
    (_all, role: SeatRole) => `, ${SEAT_WORDS[role].name.toLowerCase()}`,
  );

const clock = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });
const two = (n: number): string => String(n).padStart(2, '0');

/** "Dec 21, 2026, 5:04 PM" by the reader's own clock. */
export function momentOf(at: number): string {
  const date = new Date(at);
  const day = `${String(date.getFullYear())}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
  return `${formatDate(day)}, ${clock.format(date)}`;
}
/** "2026-12-21", for a file name. */
export function dayOf(at: number): string {
  const date = new Date(at);
  return `${String(date.getFullYear())}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** "812 KB", "4.2 MB". */
export function sizeOf(bytes: number): string {
  if (bytes < 1024 * 1024)
    return `${String(bytes === 0 ? 0 : Math.max(1, Math.round(bytes / 1024)))} KB`;
  const isLarge = bytes >= 1024 ** 3;
  return `${(bytes / 1024 ** (isLarge ? 3 : 2)).toFixed(1)} ${isLarge ? 'GB' : 'MB'}`;
}

export function versionLine(book: SavedBook | null): string {
  return book === null
    ? 'Nothing saved yet'
    : `Version ${String(book.version)}, saved by ${book.by} on ${momentOf(book.at)}`;
}

export interface SaveSign {
  tone: 'good' | 'watch' | 'bad' | 'neutral';
  /** What the bar shows. */
  words: string;
  /** The same in full: the sign's title, and what a screen reader hears when something is wrong. */
  detail: string;
}

/** What the bar says about saving. */
export function saveSign(view: DeskView): SaveSign {
  const waiting = view.unsaved === 0 ? '' : ` ${plural(view.unsaved, 'change')} not saved yet.`;
  const { trouble } = view;
  if (trouble !== null)
    switch (trouble.kind) {
      case 'unreachable': {
        const words = trouble.isSave ? 'Not saved yet' : 'Not connected';
        return {
          tone: 'watch',
          words: view.unsaved === 0 ? words : `${words}, ${String(view.unsaved)} waiting`,
          detail: `${trouble.why} Keep this tab open: saving is tried again by itself.${waiting}`,
        };
      }
      case 'refused':
        return {
          tone: 'bad',
          words: 'Not saved',
          detail: `The private store did not take the last save: ${trouble.message}${waiting}`,
        };
      case 'stopped':
        return {
          tone: 'bad',
          words: 'Stopped',
          detail: `The portal has stopped in this tab. ${trouble.message}${waiting}`,
        };
      case 'signed-out':
      case 'someone-else':
        return { tone: 'watch', words: 'Signed out', detail: `Your sign-in has ended.${waiting}` };
    }
  if (view.seat.role === 'reader')
    return { tone: 'neutral', words: 'View only', detail: versionLine(view.book) };
  if (view.saving || view.unsaved > 0)
    return {
      tone: 'neutral',
      words: view.slow ? 'Still saving' : 'Saving',
      detail: `${plural(view.unsaved, 'change')} on the way to the private store.${view.slow ? ' It takes longer than usual. Keep this tab open.' : ''}`,
    };
  return {
    tone: view.book === null ? 'neutral' : 'good',
    words: view.book === null ? 'Nothing to save yet' : 'Saved',
    detail: versionLine(view.book),
  };
}

/**
 * The same under what was just added, where a person looks to know whether the tab can be closed;
 * null where there is nothing to say of it.
 */
export function savedLine(view: DeskView): { isSaved: boolean; words: string } | null {
  const { book, unsaved, saving, slow, trouble } = view;
  if (view.seat.role === 'reader') return null;
  if (unsaved > 0 && trouble !== null)
    return {
      isSaved: false,
      words: 'Not saved yet. Keep this tab open: the sign at the top says why.',
    };
  if (saving || unsaved > 0)
    return {
      isSaved: false,
      words: `${slow ? 'Still saving' : 'Saving'} to your private store. Keep this tab open until it says saved.`,
    };
  return book === null
    ? null
    : { isSaved: true, words: `Saved on ${momentOf(book.at)}. You can close this tab.` };
}

/** Why the page shows another version than a moment ago. `own` is the name of the reader. */
export function newsLine({ book }: News, own: string): string {
  if (book === null)
    return 'The portal stopped in this tab and was started again on the last saved version.';
  const who = book.by === own ? 'You saved changes elsewhere' : `${book.by} saved changes`;
  return `${who} on ${momentOf(book.at)}, and this page shows them now.`;
}

/** The same lost change once, with how often: "Valuations: someone changed it (2 changes)". */
export function lostLines(lost: readonly LostChange[]): string[] {
  const counts = new Map<string, number>();
  for (const { what, why } of lost) {
    const line = `${what}: ${why}`;
    counts.set(line, (counts.get(line) ?? 0) + 1);
  }
  return [...counts].map(([line, n]) => (n === 1 ? line : `${line} (${String(n)} changes)`));
}
