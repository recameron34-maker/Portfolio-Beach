/* eslint-disable @typescript-eslint/explicit-module-boundary-types -- shared browser and Node module */
// Dates identify full schedules. Amounts stay in integer ten-thousandths of the stated currency.
export const fields = {
  id: ['Investment ID', 'Holding ID', 'Investment number', 'Position ID', 'ID', 'Investment ref'],
  name: [
    'Investment name',
    'Holding',
    'Company name',
    'Company',
    'Name',
    'Holding name',
    'Investment',
  ],
  vehicle: ['Vehicle', 'Fund', 'Vehicle name', 'Fund name'],
  cost: ['Cost', 'Cost basis', 'Investment cost', 'Book cost'],
  fairValue: ['Fair value', 'NAV', 'Fair market value', 'Market value', 'FMV', 'Carrying value'],
  currency: ['Currency', 'Currency code', 'ISO currency', 'CCY'],
  asOf: ['Reporting date', 'As of', 'Period end', 'Date', 'As of date', 'Valuation date'],
  strategy: ['Strategy', 'Investment type', 'Deal type', 'Asset class'],
  sponsor: ['Sponsor', 'Manager', 'GP'],
  sector: ['Sector', 'Industry'],
  paidIn: ['Paid in', 'Paid in capital', 'Contributions', 'Capital called'],
  distributions: ['Distributions', 'Cumulative distributions', 'Distributed'],
  unfunded: ['Unfunded', 'Unfunded commitment', 'Uncalled capital'],
  note: ['Review note', 'Note', 'Notes'],
};
export const keys = Object.keys(fields);
export const required = keys.slice(0, 7);
const amounts = ['cost', 'fairValue', 'paidIn', 'distributions', 'unfunded'];
export const limit = 10000;
const cell = (v) => String(v ?? '').trim();
const normalized = (v) =>
  cell(v)
    .toLowerCase()
    .replace(/[\s_.-]+/g, '');
export const identity = (row) => row.id.trim().toLowerCase();

export function suggest(header) {
  const names = header.map(normalized);
  const selected = {};
  for (const key of keys) {
    const aliases = [key, ...fields[key]].map(normalized);
    const matches = names.map((name, i) => (aliases.includes(name) ? i : -1)).filter((i) => i >= 0);
    if (matches.length === 1) selected[key] = matches[0];
  }
  return selected;
}

export function parseCsv(source) {
  const table = [];
  let field = '',
    row = [],
    quoted = false,
    closed = false;
  const text = source.replace(/^\uFEFF/, '');
  function add() {
    if (row.length >= 120) throw Error('This file has more than 120 columns.');
    row.push(field);
    field = '';
    closed = false;
  }
  function next() {
    add();
    if (row.some((x) => x.trim()) || table.length) table.push(row);
    if (table.length > limit + 1) throw Error('Use a file with at most 10,000 data rows.');
    row = [];
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (c === ',') add();
    else if (c === '\r' || c === '\n') {
      next();
      if (c === '\r' && text[i + 1] === '\n') i++;
    } else if (closed || (c === '"' && field))
      throw Error('Check quotation marks in the CSV file.');
    else if (c === '"') quoted = true;
    else field += c;
  }
  if (quoted) throw Error('Close the last quoted field in the CSV file.');
  if (row.length || field || closed) next();
  return table;
}

export function dateOf(value, excel) {
  let day = value;
  if (/^(19|20|21)\d\d(?:\.0+)?$/.test(value))
    throw Error('A year alone is ambiguous. Use YYYY-MM-DD.');
  if (excel && /^\d{4,5}(?:\.0+)?$/.test(day)) {
    day = new Date(Date.UTC(1899, 11, 30) + Number(day) * 86400000).toISOString().slice(0, 10);
  }
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(day);
  if (us) day = us[3] + '-' + us[1].padStart(2, '0') + '-' + us[2].padStart(2, '0');
  if (
    !/^(19|20|21)\d{2}-\d\d-\d\d$/.test(day) ||
    !Number.isFinite(Date.parse(day)) ||
    new Date(day).toISOString().slice(0, 10) !== day
  )
    throw Error('Use a valid date in YYYY-MM-DD format.');
  return day;
}
function units(value, control = false) {
  const clean = value.replace(/^\(([\d,.]+)\)$/, '-$1');
  if (
    !/^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,4})?$/.test(clean) ||
    clean.length > (control ? 34 : 28)
  )
    throw Error('Enter an amount with up to four decimals.');
  const [whole, frac = ''] = clean.replaceAll(',', '').replace('-', '').split('.');
  if (whole.length > (control ? 20 : 16)) throw Error('Amount exceeds the supported range.');
  return (clean.startsWith('-') ? -1n : 1n) * BigInt(whole + frac.padEnd(4, '0'));
}
const absent = (v) => v === null || v === undefined;
export function money(value) {
  if (absent(value)) return '-';
  const n = value < 0n ? -value : value;
  const frac = String(n % 10000n)
    .padStart(4, '0')
    .replace(/0{1,2}$/, '');
  return (value < 0n ? '-' : '') + (n / 10000n).toLocaleString('en-US') + '.' + frac;
}
export function readSchedule(table, map, { excel = true, strict = false } = {}) {
  const fail = (message) => ({ problems: [message], positions: [] });
  if (table.length < 2 || table.length > limit + 1 || table[0].length > 120)
    return fail('Use one header and 1 to 10,000 rows with up to 120 columns.');
  const indexes = keys.map((k) => map[k]).filter((i) => !absent(i));
  if (
    required.some((k) => absent(map[k])) ||
    indexes.some((i) => !Number.isInteger(i) || i < 0 || i >= table[0].length) ||
    new Set(indexes).size !== indexes.length
  )
    return fail('Map all seven required fields. Use a different column for each field.');
  const problems = [],
    positions = [],
    seen = new Map();
  for (let i = 1; i < table.length; i++) {
    const row = table[i];
    if (row.every((v) => !cell(v))) continue;
    if (row.length > table[0].length || (strict && row.length !== table[0].length)) {
      problems.push('Row ' + (i + 1) + ' · The column count differs from the header.');
      continue;
    }
    const record = {};
    for (const key of keys) {
      const value = absent(map[key]) ? '' : cell(row[map[key]]);
      try {
        if (!value && required.includes(key)) throw Error('Required value missing.');
        if (
          value.length > (key === 'note' ? 1500 : 255) ||
          /[\p{Cc}\uFFFE\uFFFF]/u.test(value.replace(/[\n\r\t]/g, ''))
        )
          throw Error('Text is too long or contains unsupported characters.');
        if (key === 'asOf') record[key] = dateOf(value, excel);
        else if (key === 'currency') {
          if (!/^[A-Za-z]{3}$/.test(value)) throw Error('Use a three-letter ISO currency code.');
          record[key] = value.toUpperCase();
        } else if (amounts.includes(key)) {
          const n = value ? units(value) : null;
          if (n !== null && n < 0n && key !== 'fairValue')
            throw Error('Expected a nonnegative amount.');
          record[key] = n;
        } else record[key] = value;
      } catch (error) {
        problems.push('Row ' + (i + 1) + ' · ' + fields[key][0] + ' · ' + error.message);
      }
    }
    if (record.asOf && record.id) {
      const unique = record.asOf + '|' + identity(record);
      if (seen.has(unique))
        problems.push(
          'Row ' +
            (i + 1) +
            ' · Investment ID already appears on row ' +
            seen.get(unique) +
            ' for this date.',
        );
      seen.set(unique, i + 1);
      positions.push(record);
    }
  }
  if (!positions.length && !problems.length) return fail('No holdings found beneath the header.');
  return { problems, positions: problems.length ? [] : positions };
}
export const periods = (rows) => [...new Set(rows.map((r) => r.asOf))].sort().reverse();
export function merge(book, source, replace = false) {
  if (!source.length) throw Error('No validated schedule to open.');
  const dates = new Set(periods(source));
  if (!replace && book.some((p) => dates.has(p.asOf)))
    throw Error('Confirm replacement of overlapping reporting dates.');
  const combined = [...book.filter((p) => !dates.has(p.asOf)), ...source];
  if (combined.length > limit) throw Error('The combined book exceeds 10,000 positions.');
  return combined;
}
export function workbookRows(rows) {
  return [
    keys.map((k) => fields[k][0]),
    ...rows.map((row) =>
      keys.map((key) =>
        amounts.includes(key)
          ? row[key] === null
            ? ''
            : money(row[key]).replaceAll(',', '')
          : row[key],
      ),
    ),
  ];
}
function ratio(n, d) {
  if (absent(n) || absent(d) || d <= 0n) return null;
  const v = ((n < 0n ? -n : n) * 100n + d / 2n) / d;
  return (n < 0n ? '-' : '') + v / 100n + '.' + String(v % 100n).padStart(2, '0') + 'x';
}
export function summarize(rows) {
  if (
    !rows.length ||
    rows.some((row) => row.currency !== rows[0].currency || row.asOf !== rows[0].asOf)
  )
    throw Error('Select a single reporting date and currency.');
  const totals = { count: rows.length, currency: rows[0].currency, asOf: rows[0].asOf };
  for (const key of amounts)
    totals[key] = rows.some((row) => absent(row[key]))
      ? null
      : rows.reduce((sum, row) => sum + row[key], 0n);
  const { cost, fairValue, paidIn, distributions } = totals;
  return {
    ...totals,
    change: fairValue - cost,
    rvpi: ratio(fairValue, paidIn),
    dpi: ratio(distributions, paidIn),
    tvpi: ratio(distributions === null ? null : fairValue + distributions, paidIn),
  };
}
export function groups(rows, key) {
  const by = new Map();
  for (const row of rows) {
    const name = row[key] || '';
    if (!by.has(name)) by.set(name, []);
    by.get(name).push(row);
  }
  return [...by]
    .map(([name, members]) => ({ name, ...summarize(members) }))
    .sort((a, b) =>
      a.fairValue === b.fairValue
        ? a.name.localeCompare(b.name)
        : b.fairValue > a.fairValue
          ? 1
          : -1,
    );
}
export function changes(rows, prior) {
  const now = summarize(rows),
    then = summarize(prior);
  if (now.currency !== then.currency || now.asOf <= then.asOf)
    throw Error('Use an earlier date in this currency.');
  const ids = new Set(rows.map(identity)),
    old = new Set(prior.map(identity));
  return {
    added: rows.filter((r) => !old.has(identity(r))).length,
    removed: prior.filter((r) => !ids.has(identity(r))).length,
    net: now.fairValue - then.fairValue,
  };
}
export function compare(row, prior) {
  const previous =
    prior instanceof Map
      ? prior.get(identity(row))
      : prior.find((r) => identity(r) === identity(row));
  if (!previous || previous.currency !== row.currency) return { previous: null, delta: null };
  return { previous, delta: row.fairValue - previous.fairValue };
}
export function reviewFlags(row, prior, total) {
  const flags = [];
  if (row.fairValue < row.cost) flags.push('Below cost');
  if (row.fairValue <= 0n) flags.push('Nonpositive value');
  if (total > 0n && row.fairValue * 4n > total) flags.push('Over 25% of value');
  const { previous, delta } = compare(row, prior);
  if (
    previous &&
    previous.fairValue > 0n &&
    (delta < 0n ? -delta : delta) * 5n >= previous.fairValue
  )
    flags.push('Value moved 20% or more');
  return flags;
}

export function reconcileSheet(rows) {
  const by = new Map();
  for (const row of rows) {
    const key = row.asOf + ' ' + row.currency;
    if (!by.has(key)) by.set(key, []);
    by.get(key).push(row);
  }
  return [...by.keys()]
    .sort()
    .reverse()
    .map((k) => {
      const s = summarize(by.get(k));
      return [
        s.asOf,
        s.currency,
        String(s.count),
        money(s.cost),
        money(s.fairValue),
        money(s.change),
        money(s.unfunded),
        s.tvpi ?? '-',
      ];
    });
}
export const totalsHeader = [
  'Reporting date',
  'Currency',
  'Positions',
  'Cost',
  'Fair value',
  'Value less cost',
  'Unfunded',
  'TVPI',
];

export function checkControls(positions, controls) {
  const problems = [];
  if (!controls.some((row) => row.some((v) => cell(v)))) return { matched: false, problems };
  if (totalsHeader.slice(0, 5).some((name, i) => normalized(name) !== normalized(controls[0][i])))
    return {
      matched: false,
      problems: ['Use the five column headings in the template’s Control totals sheet.'],
    };
  if (!controls.slice(1).some((row) => row.some((v) => cell(v))))
    return { matched: false, problems };
  const expected = new Map(reconcileSheet(positions).map((r) => [r[0] + ' ' + r[1], r]));
  const seen = new Set();
  for (const [i, row] of controls.entries()) {
    if (!i || !row.some((v) => cell(v))) continue;
    try {
      const key = dateOf(cell(row[0]), true) + ' ' + cell(row[1]).toUpperCase();
      if (seen.has(key)) throw Error('Duplicate control for ' + key + '.');
      seen.add(key);
      const totals = expected.get(key);
      if (!totals) throw Error('No holdings for ' + key + '.');
      if (cell(row[2]) !== totals[2])
        problems.push(key + ' · Expected ' + cell(row[2]) + ' positions, found ' + totals[2] + '.');
      for (const index of [3, 4]) {
        const actual = units(totals[index].replaceAll(',', ''), true);
        const control = units(cell(row[index]), true);
        if (actual !== control)
          problems.push(
            key +
              ' · ' +
              totalsHeader[index] +
              ' differs by ' +
              money(actual - control) +
              ' (schedule less control).',
          );
      }
    } catch (e) {
      problems.push('Control totals row ' + (i + 1) + ' · ' + e.message);
    }
  }
  for (const key of expected.keys())
    if (!seen.has(key)) problems.push('Missing control for ' + key + '.');
  return { matched: !problems.length, problems };
}

// Apply an edit to exactly one dated position. The original book remains usable for undo.
export function revise(book, values, original = null) {
  if (original && !book.includes(original))
    throw Error('This investment changed. Reopen it before editing.');
  if (!original && book.length >= limit) throw Error('The combined book exceeds 10,000 positions.');
  const data = [keys, keys.map((k) => values[k] ?? '')];
  const { positions, problems } = readSchedule(data, suggest(keys), { excel: false, strict: true });
  if (problems.length) throw Error(problems[0].replace(/^Row 2 · /, ''));
  const row = positions[0];
  if (book.some((r) => r !== original && r.asOf === row.asOf && identity(r) === identity(row)))
    throw Error(
      'This investment ID already exists on that date. Edit the existing position or enter a different ID.',
    );
  return { row, book: original ? book.map((r) => (r === original ? row : r)) : [...book, row] };
}

// Only dates in the incoming schedule are replaced. Make omitted currencies,
// missing investments and changed notes visible before the user confirms.
export function replacementReview(book, source) {
  const dates = new Set(periods(source));
  const existing = book.filter((row) => dates.has(row.asOf));
  const overlap = new Set(periods(existing));
  const key = (r) => r.asOf + ' ' + r.currency + ' ' + identity(r);
  const prior = new Map(existing.map((r) => [key(r), r]));
  const next = new Map(source.map((r) => [key(r), r]));
  const by = new Map();
  function line(row) {
    const name = row.asOf + ' ' + row.currency;
    if (!by.has(name))
      by.set(name, {
        date: row.asOf,
        currency: row.currency,
        oldValue: 0n,
        newValue: 0n,
        removed: 0,
        added: 0,
        notesLost: 0,
      });
    return by.get(name);
  }
  for (const row of existing) {
    const s = line(row),
      replacement = next.get(key(row));
    s.oldValue += row.fairValue;
    if (!replacement) s.removed++;
    if (row.note && row.note !== replacement?.note) s.notesLost++;
  }
  const keepNotes = new Map();
  for (const row of source) {
    if (!overlap.has(row.asOf)) continue;
    const s = line(row),
      old = prior.get(key(row));
    s.newValue += row.fairValue;
    if (!old) s.added++;
    if (old?.note && !row.note) keepNotes.set(row, old.note);
  }
  return {
    changes: [...by.values()],
    count: keepNotes.size,
    withNotes: () =>
      source.map((row) => (keepNotes.has(row) ? { ...row, note: keepNotes.get(row) } : row)),
  };
}
