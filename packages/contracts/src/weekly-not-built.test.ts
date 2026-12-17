import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { weeklyIssueContent } from './schemas.js';

/*
 * What the weekly report asks for and does not build (decision 0031, D32 and D33, As built: S38):
 * the subline section, the credit vehicle's block and a direct loan's block. None of the three is
 * in an issue's content or in either of its files, and `docs/04` M12 says why, block by block.
 */

/** The words that would name one of the three blocks, wherever a field, a sheet or a label is. */
const BLOCKS: Record<string, readonly string[]> = {
  'the subline section': ['subline', 'sublines', 'facility', 'facilities'],
  "the credit vehicle's block": ['credit', 'unfunded', 'called'],
  "a direct loan's block": ['loan', 'loans', 'par', 'yield', 'maturity', 'coupon', 'borrower'],
};

/** A name as its words: camelCase, dotted tokens and labels all split the same way. */
const wordsOf = (name: string): string[] =>
  name
    .split(/[^A-Za-z]+|(?<=[a-z])(?=[A-Z])/)
    .filter((w) => w !== '')
    .map((w) => w.toLowerCase());

/** Each block a word of these names belongs to, with the name that holds it. */
function blocksNamed(names: Iterable<string>): string[] {
  const hits: string[] = [];
  for (const name of names)
    for (const word of wordsOf(name))
      for (const [block, words] of Object.entries(BLOCKS))
        if (words.includes(word)) hits.push(`${block}: ${name}`);
  return hits;
}

/** Every key and every text of a JSON value. */
function namesIn(value: unknown, into = new Set<string>()): Set<string> {
  if (typeof value === 'string') into.add(value);
  else if (Array.isArray(value)) for (const item of value as unknown[]) namesIn(item, into);
  else if (value !== null && typeof value === 'object')
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      into.add(key);
      namesIn(item, into);
    }
  return into;
}

/** Every field name of a JSON schema, at any depth. */
function fieldsOf(schema: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(schema)) for (const item of schema as unknown[]) fieldsOf(item, into);
  else if (schema !== null && typeof schema === 'object')
    for (const [key, item] of Object.entries(schema as Record<string, unknown>)) {
      if (key === 'properties' && item !== null && typeof item === 'object')
        for (const field of Object.keys(item)) into.add(field);
      fieldsOf(item, into);
    }
  return into;
}

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('the blocks the weekly report does not build', () => {
  it('finds a block by its words in a field, a token or a label', () => {
    expect(
      blocksNamed(['sublineFacility', 'loan.maturity', 'Par value', 'Unfunded (USD)']),
    ).toEqual([
      'the subline section: sublineFacility',
      'the subline section: sublineFacility',
      "a direct loan's block: loan.maturity",
      "a direct loan's block: loan.maturity",
      "a direct loan's block: Par value",
      "the credit vehicle's block: Unfunded (USD)",
    ]);
    // A commitment that a notice is read through is the issue's access list, not a credit block.
    expect(blocksNamed(['commitments', 'parent', 'Capital activity', 'Fair value'])).toEqual([]);
  });

  it('the subline section, the credit vehicle block and the direct loan block are absent from the content and both files, and docs/04 says why', () => {
    // The content: no field of either version names a block.
    const content = fieldsOf(
      z.toJSONSchema(weeklyIssueContent, { io: 'input', unrepresentable: 'any' }),
    );
    expect(content.has('schedule') && content.has('pipeline') && content.has('byVehicle')).toBe(
      true,
    );
    expect(blocksNamed(content)).toEqual([]);

    // Both files, in every version: no sheet, section, label or token names a block.
    const { templates } = JSON.parse(read('../../../config/report_templates.json')) as {
      templates: { code: string; version: number; content?: string }[];
    };
    const weekly = templates.filter((t) => t.content === 'weekly_issue');
    expect(weekly.map((t) => `${t.code} v${t.version}`).sort()).toEqual([
      'weekly_pdf v1',
      'weekly_pdf v2',
      'weekly_pdf v3',
      'weekly_pdf v4',
      'weekly_workbook v1',
      'weekly_workbook v2',
      'weekly_workbook v3',
      'weekly_workbook v4',
    ]);
    expect(blocksNamed(namesIn(weekly))).toEqual([]);

    // docs/04 M12: the pipeline section and the schedule are built; each block is not, with why.
    const m12 = /^## M12\..*?(?=^## )/ms.exec(read('../../../docs/04_MODULES.md'))?.[0] ?? '';
    const scope = m12.slice(m12.indexOf('**Prototype scope'));
    const notBuilt = scope.slice(scope.lastIndexOf('Not built:'));
    const built = scope.slice(0, scope.lastIndexOf('Not built:'));
    expect(built).toContain('the pipeline section and the schedule of investments');
    expect(built).toContain('version 2 of both templates');
    expect(notBuilt).not.toContain('pipeline');
    expect(notBuilt).toContain(
      'the subline section, because no table holds a subline facility or its activity and new figures need their own staging and approval first (rule 5, decision 0031 D33)',
    );
    expect(notBuilt).toContain(
      "the credit vehicle's block and a direct loan's block, by the owner's direction of 2026-12-09 (decision 0031, D32)",
    );
  });
});
