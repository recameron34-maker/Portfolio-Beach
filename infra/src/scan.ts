import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The structural scan for identifiers (decision 0028, D14; `docs/05` SEC-17.1 and rule 2 of
 * `CLAUDE.md`).
 *
 * No tenant id and no subscription id is ever written in this repository, and both have the shape
 * of a GUID. So every string of that shape under `infra/` must be one of the few well-known
 * identifiers a template legitimately holds, each listed with its meaning in
 * `identity/known-ids.json`. Anything else fails the scan, and so does a listed identifier that
 * nothing uses any more, so the list cannot grow quietly.
 */

/** One identifier a file under `infra/` may hold, and what it is. */
export interface KnownId {
  readonly id: string;
  readonly meaning: string;
}

/** A file as the scan reads it: its path from `infra/`, with forward slashes, and its text. */
export interface ScannedFile {
  readonly path: string;
  readonly text: string;
}

/** An identifier of the shape of a GUID, in lower case, and the line it was found on. */
export interface FoundIdentifier {
  readonly line: number;
  readonly id: string;
}

/** An identifier that is not on the list, and where it is. */
export interface IdentifierFinding extends FoundIdentifier {
  readonly path: string;
}

/** 8-4-4-4-12 hexadecimal digits, not inside a longer run of them. */
const GUID_SHAPE =
  /(?<![0-9a-f])[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?![0-9a-f])/gi;
const WHOLE_GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A meaning shorter than this says nothing a reviewer could check. */
const SHORTEST_MEANING = 20;

/**
 * Left out of the scan, each for a reason:
 * - `node_modules` and `dist` are installed packages and build output, not written here;
 * - a golden snapshot (`*.snapshot.json`) is what the tool makes from the files that are scanned
 *   and from the context `scripts/check.mjs` gives it, and `bicep snapshot --mode validate` proves
 *   in CI that it is exactly that. It also holds names the templates derive with `guid()`, which
 *   are of this shape and are no one's identifier;
 * - `identity/known-ids.json` is the list itself.
 */
const SKIPPED_DIRECTORIES = new Set(['node_modules', 'dist']);
const KNOWN_IDS_FILE = 'identity/known-ids.json';
const isSkippedFile = (path: string): boolean =>
  path === KNOWN_IDS_FILE || path.endsWith('.snapshot.json');

/** Every identifier of the shape of a GUID in a text, in the order found. */
export function findIdentifiers(text: string): FoundIdentifier[] {
  const found: FoundIdentifier[] = [];
  text.split('\n').forEach((content, index) => {
    for (const match of content.matchAll(GUID_SHAPE))
      found.push({ line: index + 1, id: match[0].toLowerCase() });
  });
  return found;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function onlyKeys(value: Record<string, unknown>, allowed: readonly string[], where: string): void {
  for (const key of Object.keys(value))
    if (!allowed.includes(key))
      throw new Error(`known ids: ${where} has a field this list does not know: ${key}`);
}

/**
 * Reads `identity/known-ids.json` strictly: a description and a list, where every entry is one
 * identifier in lower case and a meaning in words, and no identifier is listed twice.
 */
export function parseKnownIds(text: string): KnownId[] {
  const parsed: unknown = JSON.parse(text);
  if (!isRecord(parsed) || !Array.isArray(parsed.ids))
    throw new Error('known ids: the file must hold a list named ids');
  onlyKeys(parsed, ['description', 'ids'], 'the file');
  const known: KnownId[] = [];
  parsed.ids.forEach((entry: unknown, index) => {
    const where = `entry ${index + 1}`;
    if (!isRecord(entry)) throw new Error(`known ids: ${where} is not an object`);
    onlyKeys(entry, ['id', 'meaning'], where);
    const { id, meaning } = entry;
    if (typeof id !== 'string' || !WHOLE_GUID.test(id))
      throw new Error(`known ids: ${where} is not of the shape of a GUID`);
    if (id !== id.toLowerCase()) throw new Error(`known ids: ${where} must be in lower case`);
    if (typeof meaning !== 'string' || meaning.trim().length < SHORTEST_MEANING)
      throw new Error(`known ids: ${where} needs a meaning in words (what the identifier is)`);
    if (known.some((other) => other.id === id)) throw new Error(`known ids: ${id} is listed twice`);
    known.push({ id, meaning });
  });
  return known;
}

/** Every identifier in the files that is not on the list, by file and line. */
export function findUnknownIdentifiers(
  files: readonly ScannedFile[],
  known: readonly KnownId[],
): IdentifierFinding[] {
  const allowed = new Set(known.map((entry) => entry.id));
  return files.flatMap((file) =>
    findIdentifiers(file.text)
      .filter((found) => !allowed.has(found.id))
      .map((found) => ({ path: file.path, ...found })),
  );
}

/** Every listed identifier that no scanned file holds: an entry to remove. */
export function unusedKnownIds(
  files: readonly ScannedFile[],
  known: readonly KnownId[],
): KnownId[] {
  const used = new Set(
    files.flatMap((file) => findIdentifiers(file.text).map((found) => found.id)),
  );
  return known.filter((entry) => !used.has(entry.id));
}

/** The files under `root` that the scan reads, sorted by path. */
export function readScannedFiles(root: string): ScannedFile[] {
  const files: ScannedFile[] = [];
  const walk = (directory: string, prefix: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isDirectory()) {
        if (!SKIPPED_DIRECTORIES.has(entry.name)) walk(join(directory, entry.name), path);
      } else if (entry.isFile() && !isSkippedFile(path)) {
        files.push({ path, text: readFileSync(join(directory, entry.name), 'utf8') });
      }
    }
  };
  walk(root, '');
  return files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}
