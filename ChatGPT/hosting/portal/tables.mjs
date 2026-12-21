/* eslint-disable @typescript-eslint/explicit-module-boundary-types -- shared browser and Worker contract */
import catalog from './catalog.json' with { type: 'json' };
import { dateOf } from '../portfolio/book.mjs';
export { catalog };
const entries = Object.entries(catalog);
const fold = (value) => value.trim().toLowerCase();
const normal = (value) => fold(value).replace(/[ _-]+/g, '');
const index = new Map(entries.map(([key, def]) => [normal(def.title), key]));
const heading = (f) =>
  f[0]
    .replaceAll('_', ' ')
    .replace(/\bid\b/g, 'ID')
    .replace(/^./, (x) => x.toUpperCase());
export function sheetsFor(tables, all = false) {
  return entries
    .filter(([key]) => all || tables[key]?.length)
    .map(([key, def]) => ({
      name: def.title,
      rows: [def.fields.map(heading), ...(tables[key] || [])],
    }));
}
export function guideSheet() {
  return {
    name: 'Field guide',
    rows: [
      ['Area', 'Sheet', 'Column', 'Type', 'Required on a row', 'Link or allowed values', 'Source'],
      ...entries.flatMap(([, d]) =>
        d.fields.map((f) => [
          d.area,
          d.title,
          heading(f),
          f[1],
          f[2] ? 'Yes' : 'No',
          f[3] === 'holdings'
            ? 'Holdings · Investment ID'
            : f[3]
              ? catalog[f[3]].title + ' · ' + (f[3] === 'taxonomyTerm' ? 'Code' : 'ID')
              : f[4]?.join(', ') || '',
          d.source,
        ]),
      ),
    ],
  };
}
export const tableKeys = (choices) => choices.map((s) => index.get(normal(s.name))).filter(Boolean);
export const countTables = (tables) =>
  Object.values(tables).reduce((n, rows) => n + rows.length, 0);
export const headers = (key) => catalog[key].fields.map(heading);
export function objects(key, rows) {
  return (rows || []).map((r) =>
    Object.fromEntries(catalog[key].fields.map(([field], i) => [field, r[i]])),
  );
}
function cell(input, field, excel) {
  const [, type, required, , values] = field;
  if (typeof input !== 'string') throw Error('Expected a cell value.');
  const v = input.trim();
  if (v.length > 4096 || /[\p{Cc}\uFFFE\uFFFF]/u.test(v.replace(/[\n\r\t]/g, '')))
    throw Error('Invalid or long text.');
  if (!v) {
    if (required) throw Error('Required.');
    return '';
  }
  if (values && !values.includes(v)) throw Error('Use ' + values.join(', ') + '.');
  if (type === 'date') return dateOf(v, excel);
  if (
    type === 'timestamp' &&
    (!/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/.test(v) ||
      !Number.isFinite(Date.parse(v)))
  )
    throw Error('Use an ISO time including the time zone.');
  if (type === 'decimal' && !/^-?\d{1,20}(\.\d{1,12})?$/.test(v))
    throw Error('Expected a decimal number.');
  if (type === 'integer' && !/^-?\d{1,12}$/.test(v)) throw Error('Expected a whole number.');
  if (type === 'currency') {
    if (!/^[a-zA-Z]{3}$/.test(v)) throw Error('Expected a currency code.');
    return v.toUpperCase();
  }
  if (type === 'boolean') {
    if (!/^(true|false)$/i.test(v)) throw Error('Use TRUE or FALSE.');
    return v.toLowerCase();
  }
  if (type === 'json')
    try {
      JSON.parse(v);
    } catch {
      throw Error('Expected valid JSON.');
    }
  return v;
}
function rowOf(d, values, n, excel) {
  return d.fields.map((f, i) => {
    try {
      return cell(values[i], f, excel);
    } catch (error) {
      throw Error(d.title + ' · Row ' + n + ' · ' + heading(f) + ' · ' + error.message, {
        cause: error,
      });
    }
  });
}
export function importTables(choices, current, positions) {
  const tables = { ...current },
    seen = new Set(),
    changes = [];
  for (const s of choices) {
    const key = index.get(normal(s.name));
    if (!key) continue;
    const d = catalog[key];
    if (seen.has(key)) throw Error('Duplicate sheet · ' + d.title);
    seen.add(key);
    const cols = (s.rows[0] || []).map(normal);
    const fields = d.fields.map((f) => normal(f[0]));
    if (new Set(cols).size !== cols.length || cols.some((c) => !fields.includes(c)))
      throw Error(d.title + ' · Unexpected or repeated column. Check the template.');
    const map = fields.map((c) => cols.indexOf(c));
    const rows = [];
    for (let i = 1; i < s.rows.length; i++) {
      const r = s.rows[i];
      if (!r.some((x) => x.trim())) continue;
      if (r.slice(cols.length).some((x) => x.trim()))
        throw Error(d.title + ' · Values beyond the last heading.');
      rows.push(
        rowOf(
          d,
          map.map((j) => r[j] ?? ''),
          i + 1,
          true,
        ),
      );
    }
    if (!rows.length) continue;
    const previous = tables[key]?.length || 0;
    changes.push([d.title, String(previous), String(rows.length)]);
    tables[key] = rows;
  }
  checkTables(tables, positions);
  return { tables, changes };
}

export function checkTables(tables, positions) {
  if (!tables || Array.isArray(tables) || typeof tables !== 'object')
    throw Error('Invalid supplemental sheets.');
  const ids = { holdings: new Set(positions.map((p) => fold(p.id))) };
  const currencies = new Set(positions.map((p) => fold(p.id) + '|' + p.currency));
  const links = [];
  let total = 0;
  for (const [key, rows] of Object.entries(tables)) {
    if (
      !Object.hasOwn(catalog, key) ||
      !Array.isArray(rows) ||
      !rows.length ||
      (total += rows.length) > 20000
    )
      throw Error('Use known sheets and at most 20,000 additional records.');
    const d = catalog[key];
    ids[key] = new Set();
    const names = d.fields.map((f) => f[0]);
    const primary =
      key === 'investment' ? 'investment_number' : key === 'taxonomyTerm' ? 'code' : 'id';
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i],
        where = d.title + ' · Row ' + (i + 2) + ' · ';
      if (
        !Array.isArray(row) ||
        row.length !== names.length ||
        rowOf(d, row, i + 2, false).some((v, j) => v !== row[j])
      )
        throw Error(where + 'Check the column layout.');
      const get = (name) => row[names.indexOf(name)];
      const id = fold(get(primary));
      if (!id || ids[key].has(id)) throw Error(where + 'Missing or duplicate ID.');
      ids[key].add(id);
      for (const [j, f] of d.fields.entries())
        if (f[3] && row[j]) links.push([f[3], fold(row[j]), where + heading(f)]);
      if (key === 'investment') {
        if (!currencies.has(id + '|' + get('currency')))
          throw Error(where + 'Currency differs from Holdings.');
        if (get('exit_date') && get('entry_date') > get('exit_date'))
          throw Error(where + 'Exit precedes entry.');
      }
      if (key === 'cashFlow') {
        if (!get('investment_id') && !get('commitment_id'))
          throw Error(where + 'Link a position or commitment.');
        const kind = get('flow_type').replace(/^flow_type\./, '');
        if (
          ![
            'contribution',
            'fee',
            'expense',
            'interest',
            'distribution',
            'principal',
            'recallable',
          ].includes(kind)
        )
          throw Error(where + 'Unknown flow type.');
        if (
          Number(get('amount')) !== 0 &&
          Number(get('amount')) < 0 !== ['contribution', 'fee', 'expense'].includes(kind)
        )
          throw Error(where + 'Contributions and fees are negative. Receipts are positive.');
      }
      if (
        key === 'exposure' &&
        (!['sector', 'geography'].includes(get('domain')) ||
          (!get('low') && !get('high')) ||
          Number(get('low')) < 0 ||
          Number(get('high')) > 1 ||
          Number(get('low')) > Number(get('high') || 1))
      )
        throw Error(where + 'Check the target range from 0 to 1.');
    }
  }
  for (const [ref, id, label] of links)
    if (!ids[ref]?.has(id))
      throw Error(
        label +
          ' · Missing link to ' +
          (ref === 'holdings' ? 'Holdings' : catalog[ref].title) +
          '.',
      );
}
