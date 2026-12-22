/*
 * The files the API reads, in memory: its configuration and the migrations, put there when the
 * engine starts. Nothing is written, and nothing else is found.
 */
import { join } from './path.js';

const files = new Map<string, string>();

/** Puts text files into a folder, by their names. */
export function mountFiles(folder: string, given: Readonly<Record<string, string>>): void {
  for (const [name, text] of Object.entries(given)) files.set(join(folder, name), text);
}

const notFound = (path: string): Error =>
  Object.assign(new Error(`There is no ${path} here.`), { code: 'ENOENT' });

function namesIn(folder: string): string[] {
  const start = `${join(folder)}/`;
  return [...files.keys()]
    .filter((path) => path.startsWith(start))
    .map((path) => path.slice(start.length));
}

export function readdirSync(folder: string): string[] {
  const names = namesIn(folder);
  if (names.length === 0) throw notFound(folder);
  return names;
}

export const existsSync = (path: string): boolean =>
  files.has(join(path)) || namesIn(path).length > 0;

/** Every file here is text, so it is given as text whatever is asked for. */
export function readFileSync(path: string, _encoding: 'utf8'): string {
  const text = files.get(join(path));
  if (text === undefined) throw notFound(path);
  return text;
}
