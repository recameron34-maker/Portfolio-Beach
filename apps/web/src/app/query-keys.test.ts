import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * What a page has read is kept under its key, and a list read page by page is kept in another shape
 * than one read at once. Two reads of the two kinds under one key hand each other what they cannot
 * use, and the second page to be opened breaks. So no two of them may share a key.
 */
const SRC = [resolve('apps/web/src'), resolve('src')].find((d) => existsSync(d)) ?? '';

const sourcesIn = (folder: string): string[] =>
  readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return entry.name === 'test' ? [] : sourcesIn(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });

/** The parts of the list that opens at `from`, as they are written, split at its own commas. */
function written(text: string, from: number): string[] {
  const parts = [''];
  let depth = 0;
  for (let i = from; i < text.length; i++) {
    const c = text[i]!;
    if ('[({'.includes(c)) depth += 1;
    if ('])}'.includes(c)) depth -= 1;
    if (depth === 0) break;
    if (c === ',' && depth === 1) parts.push('');
    else if (i > from) parts[parts.length - 1] += c;
  }
  return parts.map((part) => part.trim()).filter((part) => part !== '');
}

/** A word of a key as it is written, null where it is worked out; REST for all that follows. */
type Part = string | null;
const REST = '...';

function partsOf(text: string, from: number): Part[] {
  return written(text, from).flatMap((part) => {
    const named = /^\.\.\.(\w+)/.exec(part)?.[1];
    if (named === undefined) return [/^'[^']*'$/.test(part) ? part : null];
    // The key another function of the file gives, or whatever its caller hands over.
    const said = text.indexOf(`const ${named} = `);
    return said === -1 ? [REST] : partsOf(text, text.indexOf('[', text.indexOf('=>', said)));
  });
}

interface Key {
  where: string;
  isPaged: boolean;
  parts: Part[];
}

/** The keys a file reads under; one that only names what is to be read again is no read. */
function keysIn(path: string): Key[] {
  const text = readFileSync(path, 'utf8');
  return [...text.matchAll(/(?<!Queries\(\{ )queryKey: \[/g)].map(({ index }) => {
    const before = text.slice(0, index);
    const asked = [
      ...before.matchAll(
        /\b(infiniteQueryOptions|useInfiniteQuery|queryOptions|useQuery|useQueries)\b/g,
      ),
    ];
    return {
      where: `${relative(SRC, path)}:${before.split('\n').length}`,
      isPaged: /infinite/i.test(asked.at(-1)?.[0] ?? ''),
      parts: partsOf(text, index + 'queryKey: '.length),
    };
  });
}

/** Whether two keys can be the same one. */
function canMeet([a, ...afterA]: Part[], [b, ...afterB]: Part[]): boolean {
  if (a === REST || b === REST) return true;
  if (a === undefined || b === undefined) return a === b;
  return (a === null || b === null || a === b) && canMeet(afterA, afterB);
}

describe('the keys of what the pages have read', () => {
  const keys = sourcesIn(SRC).flatMap(keysIn);

  it('are never shared by a list read page by page and something read at once', () => {
    const paged = keys.filter((key) => key.isPaged);
    expect(paged.length).toBeGreaterThan(3);
    expect(keys.length - paged.length).toBeGreaterThan(20);
    const shared = paged.flatMap((list) =>
      keys
        .filter((key) => !key.isPaged && canMeet(list.parts, key.parts))
        .map((key) => `${list.where} and ${key.where}: ${list.parts.join(', ')}`),
    );
    expect(shared).toEqual([]);
  });
});
