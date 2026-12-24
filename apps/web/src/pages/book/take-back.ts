import type {
  BookFile,
  BookOrigin,
  TakeBack,
  TakeBackCommandBody,
  TakeBackGroup,
  TakeBackRequest,
} from '@pb/contracts';
import { joinList } from '../../lib/format.js';
import { dayOf } from '../intake/intake.js';
import { count, rowsText } from './book.js';

/*
 * What the pages say of taking back what a file or a form wrote (decision 0041 D39). Pure: the API
 * works out what would happen, and these are its words around it.
 */

type Source = BookFile['source'];

const byWords = (by: string | null): string => (by === null ? '' : ` by ${by}`);

/** What the section and its button are called: a file, the record of a form, or what stayed of it. */
export const takeBackTitle = ({
  source,
  takenBack,
}: Pick<BookFile, 'source' | 'takenBack'>): string => {
  if (takenBack?.isPart === true) return 'Take back what stayed';
  return source === 'entry' ? 'Take it back' : 'Take this file back';
};

/** "Trial Cedar Holdings, Sample Palm Group and 4 more", or nothing where none has a name. */
export function titlesWords({ titles, count: n }: TakeBackGroup): string {
  if (titles.length === 0) return '';
  const more = n - titles.length;
  return joinList(more > 0 ? [...titles, `${count(more)} more`] : titles);
}

/** "3 investments". */
export const groupWords = ({ called, count: n }: { called: string; count: number }): string =>
  `${count(n)} ${called}`;

const total = (groups: readonly { count: number }[]): number =>
  groups.reduce((n, one) => n + one.count, 0);

const recordsText = (n: number): string => `${count(n)} ${n === 1 ? 'record' : 'records'}`;

/** What came of a request that was carried out: "316 records left the book. 5 went back to ..." */
export function resultWords(result: NonNullable<TakeBackRequest['result']>): string {
  const [left, stayed] = [total(result.left), total(result.stayed)];
  const { wentBack } = result;
  return [
    left === 0 ? '' : `${recordsText(left)} left the book.`,
    wentBack === 0
      ? ''
      : `${recordsText(wentBack)} went back to what ${wentBack === 1 ? 'it' : 'they'} said before.`,
    stayed === 0
      ? ''
      : `${recordsText(stayed)} stayed, because later work rests on ${stayed === 1 ? 'it' : 'them'}.`,
  ]
    .filter((words) => words !== '')
    .join(' ');
}

/** What a command did, from the answer. */
export function doneWords({ command }: TakeBackCommandBody, after: TakeBack): string {
  switch (command) {
    case 'ask':
      return 'You asked to take it back. The book stays as it is until somebody else decides.';
    case 'approve': {
      const result = after.earlier[0]?.result ?? null;
      return result === null ? 'It was taken back.' : `Taken back. ${resultWords(result)}`;
    }
    case 'refuse':
      return 'The request was refused. The book stays as it is.';
    case 'withdraw':
      return 'The request was withdrawn. The book stays as it is.';
  }
}

/** How it stands when a command was not done. */
export const STANDS: Readonly<Record<TakeBackCommandBody['command'], string>> = {
  ask: 'It was not asked for.',
  approve: 'Nothing was taken back.',
  refuse: 'The request was not refused.',
  withdraw: 'The request was not withdrawn.',
};

/** Who asked, when and why, and what a request asks for. */
export const askedWords = ({
  askedBy,
  isOwn,
  askedAt,
  reason,
  restOnly,
}: TakeBackRequest): string =>
  `${isOwn ? 'You' : (askedBy ?? 'Someone')} asked on ${dayOf(askedAt)} to take ${restOnly ? 'back only what nothing rests on' : 'it back'}: "${reason}"`;

/** What became of a request that was decided. */
export function decidedWords(request: TakeBackRequest): string {
  const { state, decidedAt, decidedBy, decisionReason, result } = request;
  const when = decidedAt === null ? '' : ` on ${dayOf(decidedAt)}`;
  const why = decisionReason === null ? '' : `: "${decisionReason}"`;
  if (state === 'Refused') return `Refused${when}${byWords(decidedBy)}${why}`;
  if (state === 'Withdrawn') return `Withdrawn${when}${why}`;
  return `Taken back${when}, approved${byWords(decidedBy)}. ${result === null ? '' : resultWords(result)}`.trim();
}

/** What there is still in the book of a file that was taken back, whole or in part. */
export const whatStayed = (isPart: boolean): string =>
  isPart
    ? 'What later work rests on stayed in the book.'
    : 'Nothing of it is in the book any more.';

/** Over the rows of a file that was taken back. The reason is not given to who may not see all of it. */
export function takenBackWords(
  { at, by, reason, isPart }: NonNullable<BookFile['takenBack']>,
  source: Source,
): string {
  const what = source === 'entry' ? 'What this form wrote' : 'What this file wrote';
  const asked = by === null ? '' : `, as ${by} had asked`;
  // A reason that ends with a stop of its own needs no second one.
  const why = reason === null ? '.' : `: "${reason}"${/[.!?]$/.test(reason) ? '' : '.'}`;
  return `${what} was taken back on ${dayOf(at)}${asked}${why} ${whatStayed(isPart)}`;
}

/** Over the rows of a file whose place a newer reading of it took. */
export const setAsideWords = ({ at, by, replacedBy }: NonNullable<BookFile['setAside']>): string =>
  `This file was set aside on ${dayOf(at)}: ${by ?? 'someone'} added it again${
    replacedBy === null ? '' : ', and that reading took its place'
  }.`;

/** A file or a form that a record came from, as a line of its panel. */
export function originWords({ source, fileName, at, by, added, rows }: BookOrigin): string {
  const did = added ? 'Added' : 'Changed';
  const from =
    source === 'entry' ? `in the ${fileName}` : `with ${fileName}, a file of ${rowsText(rows)}`;
  return `${did} ${from}, ${dayOf(at)}${byWords(by)}`;
}

/** What taking back is called beside it: the record, a change to it, or the whole of a file. */
export function originTakeBackWords({
  source,
  added,
}: Pick<BookOrigin, 'source' | 'added'>): string {
  if (source === 'book') return 'Take the file back';
  return added ? 'Take it back' : 'Take back this change';
}
