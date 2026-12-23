import { isCompanyLike, isFundLike } from './contents.js';
import type { NamedLine } from './named-totals.js';
import {
  beginsLikePart,
  canBeSaidOfSum,
  hasSmallWord,
  isSaidOfSum,
  isSentence,
} from './total-names.js';

/*
 * What stands under the total of a list (decision 0041, D51): what is left to commit, the reserve,
 * the target and the hard cap, what the administrator has, the quarter before. Each has a name and
 * an amount like the rows over it, and none is a fund, a client or a company. It is told by its
 * words and by its place; a row that says what the others say, or has the form of a name, is one
 * that was added late and stays.
 */

export interface UnderTotalInput {
  lines: readonly NamedLine[];
  /** The columns that say what a record is, beside its name and whose it is: its manager, its sector. */
  describing: readonly number[];
  isListed: (name: string) => boolean;
  /** Whether a total states what all the records over it add up to, or those since the last one. */
  addsUp: (total: number, over: readonly number[]) => boolean;
}

export interface UnderTotal {
  /** Rows that are no records, each with the total it stands under, or null where there is none. */
  said: ReadonlyMap<number, number | null>;
  /** Rows that the total over them does not count, and whose names leave open what they are. */
  open: readonly number[];
  total: number | null;
}

const NOTHING: UnderTotal = { said: new Map(), open: [], total: null };

/** Which lines under the last total of a table, or at the end of one without any, are no records. */
export function underTotal(input: UnderTotalInput): UnderTotal {
  const { lines, describing, isListed, addsUp } = input;
  const first = lines.findIndex(({ is }) => is === 'record');
  const at = lines.findLastIndex(({ is }) => is === 'total');
  if (first < 0) return NOTHING;
  const describes = ({ says }: NamedLine): boolean => describing.some((column) => says.has(column));

  if (at < first) {
    // No total: only what its words can say of nothing but a sum, one such line after the other.
    const said = new Map<number, null>();
    let isPhrase = false;
    for (const line of lines.slice(first + 1).reverse()) {
      if (line.is === 'heading') continue;
      if (describes(line) || !isSaidOfSum(line.name) || isListed(line.name)) break;
      said.set(line.row, null);
      isPhrase ||= /\S\s+\S/.test(line.name.trim());
    }
    // A word by itself can be a name: "Target".
    return isPhrase ? { ...NOTHING, said } : NOTHING;
  }

  const total = lines[at]?.row ?? 0;
  const over = lines.slice(0, at).filter(({ is }) => is === 'record');
  const areWritten = over.some(({ name }) => hasSmallWord(name));
  const isOfSum = (line: NamedLine): boolean =>
    !describes(line) &&
    !isListed(line.name) &&
    (canBeSaidOfSum(line.name) ||
      beginsLikePart(line.name) ||
      (!areWritten && isSentence(line.name)));
  const said = new Map<number, number>();
  const open: number[] = [];
  let isUnder = true;
  for (const line of lines.slice(at + 1)) {
    if (line.is === 'heading') isUnder = false;
    else if (isOfSum(line)) said.set(line.row, total);
    else if (isUnder && isOpen(line, over, isListed)) open.push(line.row);
  }
  if (open.length === 0) return { ...NOTHING, said };
  const since = lines.slice(0, at).findLastIndex(({ is }) => is !== 'record');
  const near = lines.slice(since + 1, at);
  const isCounted = [near, over].some((rows) =>
    addsUp(
      total,
      rows.map(({ row }) => row),
    ),
  );
  return isCounted ? { said, open, total } : { ...NOTHING, said };
}

/** Whether nothing tells a row under the total from the ones over it but that it says less, or nothing at all. */
function isOpen(
  { name, says }: NamedLine,
  over: readonly NamedLine[],
  isListed: (name: string) => boolean,
): boolean {
  if (name === '' || isCompanyLike(name) || isFundLike(name) || isListed(name)) return false;
  const [first] = over;
  const columns = [...(first?.says.keys() ?? [])].filter((column) =>
    over.every((line) => line.says.has(column)),
  );
  return columns.length === 0 || columns.some((column) => !says.has(column));
}
