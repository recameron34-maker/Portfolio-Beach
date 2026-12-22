import { readFileSync } from 'node:fs';
import { bookField } from '@pb/validation';
import { describe, expect, it } from 'vitest';
import { PAPER_KINDS } from './figures.js';

interface SchemaFile {
  schemas: Record<string, { fields: { key: string; label: string; kind: string }[] }>;
}
const schemas = (
  JSON.parse(
    readFileSync(new URL('../../../config/extraction_schema.json', import.meta.url), 'utf8'),
  ) as SchemaFile
).schemas;

describe('PAPER_KINDS', () => {
  it('names the figures of the two papers the review page knows as their schemas do', () => {
    const named = (figures: readonly { key: string; label: string; kind: string }[]): string[] =>
      figures.map(({ key, label, kind }) => `${key} | ${label} | ${kind}`);
    const asked = Object.values(PAPER_KINDS).flatMap(({ kind, schema, figures }) =>
      schema === null
        ? []
        : [[kind, schema.id, named(figures.filter(({ key }) => schema.keys.includes(key)))]],
    );
    expect(asked).toEqual([
      [
        'capital_account',
        'capital_account_statement',
        named(schemas.capital_account_statement!.fields),
      ],
      ['company_report', 'quarterly_financials', named(schemas.quarterly_financials!.fields)],
    ]);
  });

  it('fills only fields the record has, each at most once, and names each figure once', () => {
    for (const { kind, figures } of Object.values(PAPER_KINDS)) {
      const keys = figures.map(({ key }) => key);
      expect(new Set(keys).size, kind).toBe(keys.length);
      const fields = figures.flatMap(({ record }) => (record === null ? [] : [record]));
      for (const { kind: record, field } of fields)
        expect(bookField(record, field), `${kind}: ${record}.${field}`).toBeDefined();
      expect(new Set(fields.map((record) => record.field)).size, kind).toBe(fields.length);
    }
  });
});
