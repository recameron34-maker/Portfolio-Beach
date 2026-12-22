import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * A window opens with the focus on its first field. Where that is a date, Safari loses it, and the
 * window with it for a screen reader, so such a window opens on its title (title-focus.ts).
 */
const SRC = join(import.meta.dirname, '..');
const sources = (folder: string): string[] =>
  readdirSync(folder).flatMap((name) => {
    const path = join(folder, name);
    if (statSync(path).isDirectory()) return sources(path);
    return name.endsWith('.tsx') && !name.endsWith('.test.tsx') ? [path] : [];
  });
const windows = sources(SRC).flatMap((path) =>
  [...readFileSync(path, 'utf8').matchAll(/<DialogSurface[\s\S]*?<\/DialogSurface>/g)].map(
    ([body]) => ({ where: relative(SRC, path), body }),
  ),
);
/** The first thing in a window that takes the focus. */
const firstField = (body: string): string =>
  /<(?:Input|Textarea|Dropdown|Combobox|Checkbox|RadioGroup|Button|input|button|a)\b[^]*?>/.exec(
    body,
  )?.[0] ?? '';

describe('a window that begins with a date', () => {
  const dated = windows.filter(({ body }) => firstField(body).includes('type="date"'));

  it('is found where there is one', () => {
    expect(windows.length).toBeGreaterThan(15);
    expect(dated.map(({ where }) => where).sort()).toEqual([
      'pages/pipeline/ClosingPanel.tsx',
      'pages/pipeline/StageActions.tsx',
      'pages/reporting/Disclosures.tsx',
    ]);
  });

  it.each(dated)('opens on its title: $where', ({ body }) => {
    expect(body).toContain('<DialogTitle ref={title} tabIndex={-1}>');
  });
});
