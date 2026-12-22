/* eslint-disable @typescript-eslint/explicit-module-boundary-types -- shared browser and Worker contract */
import catalog from './catalog.json' with { type: 'json' };
import { dateOf, keys, fields, required, totalsHeader } from '../portfolio/book.mjs';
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
      ...keys.map((k) => [
        'Portfolio',
        'Holdings',
        fields[k][0],
        ['cost', 'fairValue', 'paidIn', 'distributions', 'unfunded'].includes(k)
          ? 'decimal'
          : k === 'asOf'
            ? 'date'
            : k === 'currency'
              ? 'currency'
              : 'text',
        required.includes(k) ? 'Yes' : 'No',
        k === 'id' ? 'Unique per reporting date' : k === 'asOf' ? 'YYYY-MM-DD' : '',
        'Position schedule',
      ]),
      ...totalsHeader
        .slice(0, 5)
        .map((h, i) => [
          'Data',
          'Control totals',
          h,
          ['date', 'currency', 'integer', 'decimal', 'decimal'][i],
          'If used',
          'One row per date and currency',
          'Independent totals',
        ]),
      ...entries.flatMap(([key, d]) =>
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
              : f[4]?.join(', ') ||
                {
                  'cashFlow.status': 'record_status.approved for return calculations',
                  'cashFlow.flow_type':
                    'contribution, distribution, interest, principal, recallable, fee, expense',
                  'investment.deal_type':
                    'co_invest_equity, cv_single_asset, cv_multi_asset, primary_fund, private_credit',
                  'exposure.domain': 'sector, geography',
                  'liquidity.rate_of_contribution':
                    'A number or one number per year, e.g. [0.3,0.2]',
                  'distributionPart.character': 'income, return_of_capital, realized_gain, other',
                }[key + '.' + f[0]] ||
                '',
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
  if (type === 'timestamp') dateOf(v.slice(0, 10), false);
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
  checkOwnership(tables, currencies);
}

// An existing ID alone is insufficient when it points to a different position.
function checkOwnership(tables, currencies) {
  const rows = (k) => objects(k, tables[k]);
  const byId = (k) => new Map(rows(k).map((r) => [fold(r.id), r]));
  const commitments = byId('commitment');
  const investments = new Map(rows('investment').map((r) => [fold(r.investment_number), r]));
  const classes = byId('securityClass'),
    terms = byId('securityClassVersion'),
    caps = byId('capitalTable');
  const facts = byId('capitalNotice'),
    lines = byId('sublineFacility');
  const same = (a, b) => fold(a) === fold(b);
  const unique = new Set();
  for (const key of [
    'cashFlow',
    'distributionPart',
    'sublineActivity',
    'fundTerms',
    'fundReport',
    'vehicleInterest',
    'securityClass',
    'securityClassVersion',
    'capitalTable',
    'capitalTableLine',
    'securityRight',
    'capitalEvent',
    'holdingMovement',
    'marketIndex',
    'coverage',
    'construction',
  ]) {
    const list = rows(key);
    for (const [i, r] of list.entries()) {
      const check = (ok, label) => {
        if (!ok) throw Error(catalog[key].title + ' · Row ' + (i + 2) + ' · ' + label);
      };
      const subject = r.investment_id;
      if (r.portfolio_company_id && subject) {
        const t = investments.get(fold(subject));
        check(
          t && same(t.portfolio_company_id, r.portfolio_company_id),
          'Match the company and investment in Investment details.',
        );
        for (const [field, index] of [
          ['security_class_id', classes],
          ['class_id', classes],
          ['underlying_class_id', classes],
          ['counter_class_id', classes],
          ['class_version_id', terms],
          ['capital_table_id', caps],
        ]) {
          if (r[field])
            check(
              same(index.get(fold(r[field])).investment_id, subject),
              'A class or capital table belongs to a different investment.',
            );
        }
        if (r.version) {
          check(
            Number(r.version) >= 1 && ['Current', 'Superseded', 'Withdrawn'].includes(r.state),
            'Use a positive version and Current, Superseded or Withdrawn.',
          );
          check(r.source_document_id || r.source_note, 'Provide a source document or source note.');
        }
      }
      if (key === 'cashFlow') {
        const commitment = r.commitment_id ? commitments.get(fold(r.commitment_id)) : null;
        const id = subject || commitment?.position_id;
        if (subject && commitment?.position_id)
          check(
            same(subject, commitment.position_id),
            'The commitment belongs to a different investment.',
          );
        if (commitment)
          check(commitment.currency === r.currency, 'Currency differs from Commitments.');
        if (id)
          check(currencies.has(fold(id) + '|' + r.currency), 'Currency differs from Holdings.');
      }
      if (key === 'distributionPart') {
        check(
          facts.get(fold(r.capital_notice_id)).currency === r.currency,
          'Currency differs from Capital notices.',
        );
        check(
          ['income', 'return_of_capital', 'realized_gain', 'other'].includes(r.character),
          'Unknown distribution character.',
        );
        check(
          Number(r.recallable_amount) >= 0 && Number(r.recallable_amount) <= Number(r.amount),
          'Recallable amount must be between zero and the distribution amount.',
        );
      }
      if (key === 'sublineActivity')
        check(
          lines.get(fold(r.facility_id)).currency === r.currency,
          'Currency differs from Subscription lines.',
        );
      if (key === 'fundTerms') {
        check(
          !r.term_end || !r.investment_period_end || r.term_end >= r.investment_period_end,
          'Term ends before the investment period.',
        );
        check(
          !!r.borrowing_limit === !!r.borrowing_limit_basis,
          'Include both borrowing limit and basis.',
        );
      }
      if (key === 'fundReport')
        check(
          !!r.restates_id === !!r.restatement_reason && !same(r.id, r.restates_id),
          'A restatement needs a previous report and a reason.',
        );
      if (key === 'vehicleInterest')
        check(
          Number(r.share_of_vehicle) > 0 && Number(r.share_of_vehicle) <= 1,
          'Share must be above zero and no more than one.',
        );
      if (key === 'marketIndex') check(Number(r.level) > 0, 'Index levels must be positive.');
      if (key === 'coverage')
        check(
          !r.effective_to || r.effective_to >= r.effective_from,
          'Coverage ends before it starts.',
        );
      if (key === 'construction' && r.gp_count_min && r.gp_count_max)
        check(
          Number(r.gp_count_min) <= Number(r.gp_count_max),
          'Minimum GP count exceeds the maximum.',
        );
      if (key === 'capitalTableLine') {
        const signature = JSON.stringify([fold(r.capital_table_id), fold(r.security_class_id)]);
        check(!unique.has(signature), 'Class repeated for this capitalization table.');
        unique.add(signature);
        check(Number(r.outstanding) >= 0, 'Negative outstanding shares.');
      }
      if (key === 'securityClassVersion') {
        check(
          !r.underlying_class_id || !same(r.class_id, r.underlying_class_id),
          'A class cannot convert into itself.',
        );
        check(
          !r.conversion_price || !r.conversion_ratio_stated,
          'Supply conversion price or stated ratio, never both.',
        );
      }
    }
  }
}
