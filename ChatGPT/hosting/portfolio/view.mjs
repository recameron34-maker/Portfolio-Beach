/* eslint-disable @typescript-eslint/explicit-module-boundary-types -- protected, standalone browser entry */
import { readWorkbook, readLayout, writeStyledWorkbook } from '../../../packages/xlsx/src/index.ts';
import { browserInflateRaw } from '../../../apps/web/src/lib/inflate.ts';
import {
  keys,
  revise,
  replacementReview,
  totalsHeader,
  reconcileSheet,
  checkControls,
  fields,
  required,
  parseCsv,
  suggest,
  readSchedule,
  merge,
  workbookRows,
  periods,
  identity,
  money,
  summarize,
  groups,
  changes,
  compare,
  reviewFlags,
} from './book.mjs';

import { inputIssues, issueColumns } from '../portal/coverage.mjs';
import { inputMap } from '../portal/inputs.mjs';
import { importTables, tableKeys, sheetsFor, guideSheet, catalog } from '../portal/tables.mjs';
import { accessDevice, deviceKey, unseal, autosaver } from './device.mjs';
const { document, Option, window, location } = globalThis;
const maxFileBytes = 24 * 1024 * 1024;
const base = '/secret/pe-portal';
function node(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (typeof value === 'function') el.addEventListener(name, value);
    else if (value !== undefined && value !== false) el.setAttribute(name, String(value));
  }
  el.append(...given(children));
  return el;
}
/** What a page really holds of a list of parts: the browser would write null and false as words. */
function given(parts) {
  return parts.flat(Infinity).filter((p) => p !== null && p !== false && p !== undefined);
}
const fill = (el, ...parts) => el.replaceChildren(...given(parts));
const div = (cls, ...items) => node('div', { class: cls }, ...items);
const hint = (...items) => node('p', { class: 'intro' }, ...items);
const head = (...items) => div('row', ...items);
const actions = (...items) => div('actions', ...items);
const heading = (text) => node('h2', {}, text);
const section = (label, ...items) =>
  node('section', {}, typeof label === 'string' ? heading(label) : label, ...items);
const badge = (label, tone = '') => node('span', { class: 'status ' + tone }, label);
const button = (label, click, cls = 'quiet', attrs = {}) =>
  node('button', { type: 'button', class: cls, click, ...attrs }, label);
const link = (label, href) => node('a', { href }, label);
const field = (label, input) =>
  node('label', { class: 'book-field' }, node('span', {}, label), input);
function select(label, options, selected, change) {
  const input = node('select', { 'aria-label': label, change: () => change(input.value) });
  for (const item of options) {
    const [key, text] = Array.isArray(item) ? item : [item, item];
    input.append(new Option(text, key, false, key === selected));
  }
  return input;
}
function grid(cols, rows, numeric = [], foot) {
  const tr = (values, tag = 'td') =>
    node(
      'tr',
      {},
      values.map((value, i) =>
        node(
          tag,
          { class: numeric.includes(i) ? 'num' : '', scope: tag === 'th' ? 'col' : undefined },
          value ?? '-',
        ),
      ),
    );
  return node(
    'div',
    { class: 'scroll', tabindex: 0 },
    node(
      'table',
      {},
      node('thead', {}, tr(cols, 'th')),
      node(
        'tbody',
        {},
        rows.map((row) => tr(row)),
      ),
      foot && node('tfoot', {}, tr(foot)),
    ),
  );
}
function figures(items) {
  return node(
    'dl',
    { class: 'figures', style: '--count:' + items.length },
    items.map(([title, value, note]) =>
      node(
        'div',
        {},
        node('dt', {}, title),
        node('dd', {}, value ?? '-'),
        node('dd', { class: 'hint' }, note),
      ),
    ),
  );
}
function dateLabel(day) {
  return new Date(day + 'T00:00:00Z').toLocaleDateString('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}
function save(name, sheets) {
  const data = writeStyledWorkbook({
    sheets: sheets.map(({ name, rows }) => ({
      name,
      frozenRows: 1,
      columnWidths: rows[0].map((label, i) =>
        name === 'Input map'
          ? [14, 32, 112, 104][i]
          : name === 'Instructions'
            ? 117
            : Math.max(
                16,
                Math.min(
                  name === 'Field guide' ? 94 : 55,
                  rows
                    .slice(0, 101)
                    .reduce((n, row) => Math.max(n, (row[i] ?? '').length + 3), label.length + 3),
                ),
              ),
      ),
      rows: rows.map((row, i) =>
        row.map((v) =>
          v === '' ? { t: 'empty' } : { t: 'text', v, style: i ? 'text' : 'header' },
        ),
      ),
    })),
  });
  if (data.length > maxFileBytes && name.startsWith('Portfolio-Beach-'))
    throw Error('Workbook too large');
  const url = URL.createObjectURL(
    new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
  );
  const a = node('a', { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
const overviewSheet = (rows) => ({ name: 'Holdings', rows: workbookRows(rows) });
const headings = keys.map((k) => fields[k][0]);
const template = (full = false) =>
  save(full ? 'Portfolio-Beach-PE.xlsx' : 'Portfolio-Beach-holdings.xlsx', [
    { name: 'Holdings', rows: [headings] },
    { name: 'Control totals', rows: [totalsHeader.slice(0, 5)] },
    {
      name: 'Instructions',
      rows: [
        ['Position schedule'],
        ...(full
          ? [
              [
                'Private equity team · Use approved PE records only. Exclude bank details, credentials and personal contact data.',
              ],
              [
                'Fill Holdings first. See Field guide for the required columns on each optional sheet.',
              ],
              [
                'Input map connects each module to its worksheets. Only Holdings is needed to start.',
              ],
              [
                'Use text for IDs, ISO timestamps with a zone, TRUE or FALSE for flags and decimal fractions for rates.',
              ],
              [
                'Use record_status.approved for approved cash flows. Other or missing statuses are excluded from IRR.',
              ],
              [
                'Keep this workbook in approved storage. Upload through Login > Import Excel. Never share it in the Lab or public demo.',
              ],
              [
                'Use the same investment ID as Investment number and Investment ID on related sheets.',
              ],
              [
                'Cash flows use negative contributions and fees, and positive receipts. Use full currency amounts.',
              ],
              [
                'Each populated supporting sheet replaces the entire sheet. Blank and absent sheets are preserved.',
              ],
              [
                'To update supporting sheets alone, leave Holdings empty and validate against your saved positions.',
              ],
              [
                'After validation choose Save to portal and confirm the shared draft. A separate reviewer releases it to PE readers.',
              ],
            ]
          : []),
        ['One row per investment ID and reporting date. Include all currencies for each date.'],
        [
          'Use YYYY-MM-DD dates and three-letter currency codes. Enter full amounts, never thousands.',
        ],
        ['Use unique IDs across vehicles. Keep the same ID for earlier and later periods.'],
        [
          'Paid in and distributions are cumulative through the reporting date. Leave unavailable optional fields blank.',
        ],
        [
          'Optional check. On Control totals, enter independent counts, cost and fair value by date and currency.',
        ],
        [
          'If you supply any controls, include one line per date and currency. Differences stop the import.',
        ],
        ['Required fields'],
        ...required.map((key) => [fields[key][0]]),
        ['Optional fields'],
        ...keys.slice(7).map((key) => [fields[key][0]]),
      ],
    },
    ...(full ? [inputMap, guideSheet(), ...sheetsFor({}, true)] : []),
  ]);

const coverage = (rows) =>
  paging(reconcileSheet(rows), (slice) => grid(totalsHeader, slice, [2, 3, 4, 5, 6, 7]));

function importForm(root, book, accept, alive, team) {
  const shared = !!team?.tables;
  let supporting = [],
    ignored = [];
  const pane = div('book-prompt');
  const status = node('p', { role: 'status', class: 'foot' });
  const file = node('input', {
    type: 'file',
    'aria-label': 'Holdings file',
    accept: '.xlsx,.csv',
    autocomplete: 'off',
  });
  const fileButton = button('Choose file', () => file.click(), '');
  file.hidden = true;
  const templateButton = button('Download Excel template', () => template(shared));
  const guide = section(
    'Prepare your data',
    hint(
      'Supply a complete schedule for each reporting date. Use one row per investment and keep each ID consistent across dates.',
    ),
    grid(
      ['Column', 'Required', 'What to enter'],
      [
        ['Investment ID', 'Yes', 'Unique on the reporting date'],
        ['Investment name', 'Yes', 'Company, fund or investment'],
        ['Vehicle', 'Yes', 'The owning vehicle'],
        ['Cost and fair value', 'Yes', 'Full currency amounts, up to four decimals'],
        ['Currency', 'Yes', 'Three-letter code, such as USD'],
        ['Reporting date', 'Yes', 'YYYY-MM-DD or an Excel date'],
        ['Sponsor, sector and strategy', 'Optional', 'Portfolio breakdowns'],
        ['Paid in and distributions', 'Optional', 'Cumulative amounts through the reporting date'],
        ['Unfunded and review note', 'Optional', 'Remaining commitment and notes'],
      ],
    ),
  );
  let attempt = 0;
  function mapping(sheet, excel, controls) {
    const registersOnly = !sheet;
    const table = registersOnly ? workbookRows(book) : sheet.rows;
    const header = table[0] ?? [];
    if (!header.length || header.length > 120 || table.length < 2) {
      pane.replaceChildren(
        hint('Choose a worksheet with a header row and up to 120 columns of holdings.'),
      );
      return;
    }
    const map = suggest(header);
    const results = div('book-checks');
    const columns = [
      ['', 'Select a column'],
      ...header.map((name, i) => [String(i), i + 1 + ' · ' + (name || 'Unnamed').slice(0, 65)]),
    ];
    const inputs = keys.map((k) =>
      field(
        fields[k][0] + (required.includes(k) ? ' *' : ''),
        select(fields[k][0], columns, map[k] === undefined ? '' : String(map[k]), (v) => {
          map[k] = v === '' ? undefined : Number(v);
          results.replaceChildren();
        }),
      ),
    );
    const unused = () => header.filter((_, i) => !Object.values(map).includes(i)).length;
    const validate = () => {
      const { positions, problems } = registersOnly
        ? { positions: book, problems: [] }
        : readSchedule(table, map, { excel, strict: !excel });
      const checked = controls && !problems.length ? checkControls(positions, controls) : null;
      if (checked) for (const problem of checked.problems) problems.push(problem);
      let extras = { tables: team?.tables, changes: [] },
        gaps = [];
      if (!problems.length && shared)
        try {
          const combined = registersOnly ? book : merge(book, positions, true);
          extras = importTables(supporting, team.tables, combined);
          gaps = inputIssues(combined, extras.tables);
        } catch (error) {
          problems.push(error.message);
        }
      if (problems.length) {
        fill(
          results,
          node(
            'p',
            { role: 'alert' },
            'Import stopped · ' +
              problems.length +
              (problems.length === 1 ? ' problem' : ' problems'),
          ),
          node(
            'ol',
            {},
            problems.slice(0, 15).map((x) => node('li', {}, x)),
          ),
          problems.length > 15
            ? hint('Showing the first 15. Correct the file and choose it again.')
            : null,
        );
      } else {
        const old = new Set(periods(book));
        const overlap = registersOnly ? [] : periods(positions).filter((day) => old.has(day));
        const review = replacementReview(book, positions);
        let preserve = false;
        const replaceInfo = overlap.length
          ? section(
              'Impact of replacing existing dates',
              hint(
                'The incoming file replaces every position for these dates. Review removals and changed notes, including currencies missing from the new file.',
              ),
              paging(review.changes, (subset) =>
                grid(
                  [
                    'Date',
                    'Currency',
                    'Current fair value',
                    'Incoming fair value',
                    'Added',
                    'Removed',
                    'Notes removed or changed',
                  ],
                  subset.map((r) => [
                    r.date,
                    r.currency,
                    money(r.oldValue),
                    money(r.newValue),
                    r.added,
                    r.removed,
                    r.notesLost,
                  ]),
                  [2, 3, 4, 5, 6],
                ),
              ),
              review.count
                ? field(
                    'When the incoming note is blank',
                    select(
                      'When the incoming note is blank',
                      [
                        ['replace', 'Use incoming notes only'],
                        ['keep', 'Keep matching prior notes (' + review.count + ')'],
                      ],
                      'replace',
                      (v) => (preserve = v === 'keep'),
                    ),
                  )
                : null,
            )
          : null;
        const replace = node('input', { type: 'checkbox' });
        const replacing = extras.changes.some((row) => Number(row[1]) > 0);
        const requireReview = !!overlap.length || replacing || !!ignored.length || !!unused();
        function stage(saveNow) {
          try {
            const incoming = preserve ? review.withNotes() : positions;
            accept(
              registersOnly ? book : merge(book, incoming, replace.checked),
              incoming,
              extras.tables,
            );
            if (saveNow) team.confirmSave();
          } catch (error) {
            status.textContent = error.message;
          }
        }
        const apply = button(
          book.length ? 'Update portfolio' : 'Open portfolio',
          () => stage(false),
          shared ? 'quiet' : '',
        );
        const publish = shared ? button('Save to portal', () => stage(true), '') : null;
        function enable() {
          apply.disabled = requireReview && !replace.checked;
          if (publish) publish.disabled = apply.disabled;
        }
        enable();
        replace.onchange = enable;
        fill(
          results,
          head(
            heading('Review totals'),
            badge(checked?.matched ? 'Control totals match' : 'Rows validated', 'good'),
          ),
          hint(
            (checked?.matched
              ? 'Counts, cost and fair value match the Control totals sheet. '
              : 'No control totals supplied. Compare the figures with your source. ') +
              unused() +
              ' unmapped columns ignored.',
          ),
          coverage(positions),
          shared
            ? node(
                'details',
                {},
                node(
                  'summary',
                  {},
                  'Position input checks · ' + gaps.length + ' dated positions to review',
                ),
                hint(
                  'Checks the combined schedule for missing return inputs, monitoring records and matching marks. You can save a partial book. Review the Input map for other areas.',
                ),
                gaps.length ? paging(gaps, (rows) => grid(issueColumns, rows)) : null,
              )
            : null,
          extras.changes.length
            ? section(
                'Supporting sheets',
                hint(
                  'Each listed sheet replaces its saved records. Blank and omitted sheets stay unchanged.',
                ),
                grid(['Sheet', 'Saved', 'Incoming'], extras.changes, [1, 2]),
              )
            : null,
          ignored.length ? hint('Sheets excluded from this import · ' + ignored.join(', ')) : null,
          shared
            ? hint(
                'Save to portal opens a confirmation for the shared draft. Open or update the portfolio to review changes in this tab first.',
              )
            : null,
          replaceInfo,
          requireReview
            ? node(
                'label',
                { class: 'actions' },
                replace,
                (overlap.length
                  ? 'Replace all vehicles and currencies for ' +
                    overlap.length +
                    ' existing reporting ' +
                    (overlap.length === 1 ? 'date' : 'dates') +
                    '. Other dates stay in the book. '
                  : '') +
                  (replacing ? 'Replace the listed supporting sheets. ' : '') +
                  (ignored.length || unused()
                    ? 'Continue without the excluded sheets and unmapped columns.'
                    : ''),
              )
            : null,
          actions(publish, apply),
        );
      }
      results.scrollIntoView({ block: 'nearest' });
    };
    if (registersOnly) {
      pane.replaceChildren(
        heading('Update supporting sheets'),
        hint(
          'Holdings will stay unchanged. Check the supplied sheets against all positions in the working book.',
        ),
        actions(button('Validate supporting sheets', validate, '')),
        results,
      );
      return;
    }
    pane.replaceChildren(
      heading('Match columns'),
      hint(
        'Required fields are marked *. Check inferred matches, especially the currency and date.',
      ),
      div('book-fields', inputs),
      actions(button('Validate holdings', validate, '')),
      results,
    );
  }
  const sheets = div('book-sheet');
  file.onchange = async () => {
    const upload = file.files?.[0];
    if (!upload) return;
    file.value = '';
    const id = ++attempt;
    const active = () => alive() && file.isConnected && id === attempt;
    sheets.replaceChildren();
    pane.replaceChildren();
    guide.hidden = true;
    status.textContent = 'Checking file…';
    if (!upload.size || upload.size > maxFileBytes || !/[.](csv|xlsx)$/i.test(upload.name)) {
      status.textContent = 'Choose a nonempty CSV or XLSX file of up to 24 MB.';
      return;
    }
    const excel = /[.]xlsx$/i.test(upload.name);
    try {
      let choices;
      const data = new Uint8Array(await upload.arrayBuffer());
      if (!active()) return;
      if (excel) {
        const options = {
          inflateRaw: browserInflateRaw,
          maxSheets: 96,
          maxCells: 160000,
          maxTotalCells: 240000,
          maxPartBytes: maxFileBytes,
          maxTotalPartBytes: maxFileBytes,
        };
        const { date1904 } = await readLayout(data, options);
        if (date1904) {
          status.textContent =
            'This workbook uses the 1904 date system. Save the sheet as CSV with YYYY-MM-DD dates.';
          return;
        }
        choices = (await readWorkbook(data, options)).sheets;
      } else
        choices = [
          { name: 'CSV', rows: parseCsv(new TextDecoder('utf-8', { fatal: true }).decode(data)) },
        ];
      if (!active()) return;
      const matches = choices.filter(
        (s) =>
          s.name
            .trim()
            .toLowerCase()
            .replace(/[ _-]+/g, ' ') === 'control totals',
      );
      if (matches.length > 1) throw Error('Multiple control worksheets.');
      const controls = matches[0]?.rows;
      supporting = choices.filter((s) => tableKeys([s]).length);
      const candidates = choices
        .map((s, i) => ({ s, i }))
        .filter(
          ({ s }) =>
            !supporting.includes(s) &&
            !matches.includes(s) &&
            !['input map', 'field guide', 'instructions', 'trial guide'].includes(
              s.name.trim().toLowerCase(),
            ),
        );
      const populated = supporting.filter((s) =>
        s.rows.slice(1).some((r) => r.some((c) => c.trim())),
      );
      if (
        shared &&
        book.length &&
        populated.length &&
        (!candidates.length ||
          (candidates.length === 1 &&
            candidates[0].s.name.trim().toLowerCase() === 'holdings' &&
            !candidates[0].s.rows.slice(1).some((row) => row.some((c) => c.trim()))))
      ) {
        ignored = [];
        status.textContent = 'Workbook opened locally. No incoming holdings.';
        mapping(null, excel, controls);
        return;
      }
      if (!candidates.length) {
        status.textContent =
          'Include a Holdings sheet with the dates and investment IDs for these records.';
        return;
      }
      const initial = (
        candidates.find(({ s }) => s.name.trim().toLowerCase() === 'holdings') || candidates[0]
      ).i;
      if (populated.length && !shared) {
        status.textContent =
          'This workbook contains linked PE sheets. Use the shared team book to retain them.';
        pane.append(link('Open shared import', '/secret/team#import'));
        return;
      }
      const choose = (i) => {
        ignored = candidates
          .filter(
            ({ s, i: n }) => n !== Number(i) && s.rows.some((row) => row.some((v) => v.trim())),
          )
          .map(({ s }) => s.name);
        mapping(choices[i], excel, controls);
      };
      if (candidates.length > 1)
        sheets.append(
          field(
            'Worksheet',
            select(
              'Worksheet',
              candidates.map(({ s, i }) => [String(i), s.name]),
              String(initial),
              choose,
            ),
          ),
        );
      status.textContent = excel
        ? 'Workbook opened locally. Check the worksheet and any cached formula values.'
        : 'CSV opened locally. Review the column matches.';
      choose(initial);
    } catch (e) {
      if (active())
        status.textContent = excel
          ? 'Unable to open this workbook. Use a valid, unprotected .xlsx file or UTF-8 CSV.'
          : e instanceof TypeError
            ? 'Save your CSV in UTF-8 format.'
            : e.message;
    }
  };
  root.append(
    section(
      'Import holdings',
      hint(
        'Excel (.xlsx) or UTF-8 CSV · up to 24 MB and 10,000 rows. Files are processed in this tab.',
      ),
      actions(file, fileButton, templateButton),
      shared
        ? hint(
            'Full PE template · Holdings, Control totals, a field guide and ' +
              Object.keys(catalog).length +
              ' linked sheets. Once holdings are saved you can import supporting sheets on their own. Shared drafts are limited to 8 MB of data.',
          )
        : null,
      hint(
        'For an automatic check, fill in the optional Control totals sheet in the Excel template.',
      ),
      status,
      sheets,
      pane,
    ),
    guide,
  );
}

const unique = (values) => [...new Set(values)].sort();
const pct = (v, total) =>
  total > 0n
    ? (v < 0n ? '-' : '') +
      (Number(((v < 0n ? -v : v) * 10000n + total / 2n) / total) / 100).toFixed(2) +
      '%'
    : '-';
const byValue = (a, b) =>
  a.fairValue === b.fairValue ? a.name.localeCompare(b.name) : a.fairValue > b.fairValue ? -1 : 1;
function paging(rows, render) {
  const area = div('book-page');
  const length = 50;
  function show(i) {
    area.replaceChildren(render(rows.slice(i, i + length)));
    if (rows.length > length)
      area.append(
        actions(
          button('Previous page', () => show(i - length), 'quiet', { disabled: i === 0 }),
          i + 1 + ' to ' + Math.min(i + length, rows.length) + ' of ' + rows.length,
          button('Next page', () => show(i + length), 'quiet', {
            disabled: i + length >= rows.length,
          }),
        ),
      );
  }
  show(0);
  return area;
}

export function openPortfolio(root, trial, team = null) {
  const readonly = !!trial || !!team?.readonly;
  const live = !!trial;
  let active = true,
    book = [],
    day,
    currency,
    tab = 'Overview',
    selected = null,
    query = '',
    group = 'vehicle',
    filter = null,
    sort = 'fairValue';
  if (live) {
    const data = [required, ...trial.map((r) => required.map((k) => String(r[k] ?? '')))];
    const result = readSchedule(data, suggest(required), { excel: false });
    if (result.problems.length || !result.positions.length)
      throw Error('Check the source before opening this schedule.');
    book = result.positions;
  }
  if (team) {
    if (team.rows.length) {
      const result = readSchedule([keys, ...team.rows], suggest(keys), {
        excel: false,
        strict: true,
      });
      if (result.problems.length || result.positions.length !== team.rows.length)
        throw Error('The saved schedule could not be validated.');
      book = result.positions;
    }
    team.snapshot = () => workbookRows(book).slice(1);
    team.totals = () => coverage(book);
  }
  root.classList.add('pe-book');

  let undo = null,
    device = null,
    dirty = false,
    deviceState = '',
    lastNote,
    pendingNote,
    editing = false;
  const saving = node('div', { class: 'book-saving', role: 'status' });
  function promptLeave(e) {
    if (active && (dirty || editing || deviceState === 'pending')) {
      e.preventDefault();
      e.returnValue = true;
    }
  }
  if (!live) window.addEventListener('beforeunload', promptLeave);
  function onSave(state, message) {
    if (!active) return;
    if (state === 'saved' && pendingNote) return;
    deviceState = state;

    if (state === 'saved') {
      dirty = false;
      saving.replaceChildren(
        badge('Saved on this device', 'good'),
        button('Delete device copy', forget, 'link'),
      );
    } else if (state === 'pending')
      saving.replaceChildren(badge('Saving encrypted copy…', 'watch'));
    else
      saving.replaceChildren(
        badge('Device save failed', 'watch'),
        hint(message),
        button('Retry save', () => device.update(book), 'link'),
      );
  }
  function detach() {
    clearTimeout(pendingNote);
    pendingNote = null;
    device?.stop();
    device = null;
    deviceState = '';
    saving.replaceChildren();
  }
  async function forget() {
    if (
      !window.confirm(
        'Delete the encrypted copy from this browser? Your open portfolio will remain in this tab. Save a workbook before leaving.',
      )
    )
      return;
    const current = device;
    try {
      await current.remove();
      if (!active || current !== device) return;
      detach();
      dirty = true;
      render();
    } catch (e) {
      if (active && current === device) onSave('failed', e.message);
    }
  }
  function modal(name) {
    const dialog = node('dialog', { class: 'book-modal', 'aria-label': name });
    const error = node('p', { role: 'alert' });
    const close = () => {
      editing = false;
      dialog.close();
      dialog.remove();
    };
    const cancel = button('Cancel', close);
    dialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      close();
    });
    root.append(dialog);
    dialog.append(heading(name));
    return { dialog, error, close, cancel };
  }
  function protect(restoring) {
    const { dialog, error, close, cancel } = modal(
      restoring ? 'Open saved portfolio' : 'Enable encrypted autosave',
    );
    const pass = () =>
      node('input', { type: 'password', autocomplete: 'off', maxlength: 256, spellcheck: 'false' });
    const first = pass(),
      second = pass();
    const valid = () => active && dialog.isConnected;
    const submit = button(
      restoring ? 'Unlock saved copy' : 'Enable autosave',
      async () => {
        if (!restoring && first.value !== second.value) {
          error.textContent = 'Passphrases must match.';
          return;
        }
        submit.disabled = true;
        const secret = first.value;
        first.value = second.value = '';
        error.textContent = restoring ? 'Unlocking…' : 'Preparing encrypted storage…';
        try {
          if (restoring) {
            const record = await accessDevice();
            if (!valid()) return;
            const opened = await unseal(record, secret);
            if (!valid()) return;
            device = autosaver(opened.credentials, opened.revision, onSave);
            book = opened.rows;
            onSave('saved');
          } else {
            if (await accessDevice())
              throw Error(
                'This browser already has a saved portfolio. Save a workbook, clear this tab and open the saved copy instead.',
              );
            if (!valid()) return;
            const credentials = await deviceKey(secret);
            if (!valid()) return;
            device = autosaver(credentials, null, onSave);
            device.update(book);
          }
          close();
          changeTab('Overview');
        } catch (e) {
          if (valid()) {
            error.textContent = e.message;
            submit.disabled = false;
            first.focus();
          }
        }
      },
      '',
    );
    dialog.append(
      hint(
        restoring
          ? 'Use your separate portfolio passphrase. It stays on this device.'
          : 'Changes will be saved in this browser after you apply them. Choose a separate passphrase of at least 12 characters. Keep a workbook backup. Clearing site data or losing the passphrase means losing access to this copy.',
      ),
      field('Portfolio passphrase', first),
    );
    if (!restoring) dialog.append(field('Confirm passphrase', second));
    dialog.append(error, actions(submit, cancel));
    dialog.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.tagName === 'INPUT') {
        e.preventDefault();
        submit.click();
      }
    });
    dialog.showModal();
    first.focus();
  }
  function update(next, action, groupNote = null) {
    if (!active || readonly) return;
    if (!groupNote || groupNote !== lastNote)
      undo = book.length ? { book, action, day, currency, tables: team?.tables } : null;
    lastNote = groupNote;
    book = next;
    dirty = true;
    team?.changed();
    clearTimeout(pendingNote);
    pendingNote = null;
    if (device) {
      if (groupNote) {
        onSave('pending');
        pendingNote = setTimeout(() => {
          pendingNote = null;
          if (active) device?.update(book);
        }, 400);
      } else device.update(book);
    }
  }
  function revert() {
    const before = undo;
    if (!before) return;
    if (team?.tables) team.tables = before.tables;
    update(before.book, '');
    undo = null;
    day = before.day;
    currency = before.currency;
    changeTab('Overview');
  }
  function editor(original = null) {
    const { dialog, error, close, cancel } = modal(original ? 'Edit investment' : 'Add investment');
    const initial = original
      ? workbookRows([original])[1]
      : keys.map((k) => (k === 'asOf' ? day : k === 'currency' ? currency : ''));
    const inputs = keys.map((k, i) => {
      const el = node(k === 'note' ? 'textarea' : 'input', {
        type: k === 'asOf' ? 'date' : k === 'note' ? undefined : 'text',
        autocomplete: 'off',
        spellcheck: 'false',
        maxlength: k === 'note' ? 1500 : 255,
        required: required.includes(k),
        'aria-label': fields[k][0],
      });
      el.value = initial[i] ?? '';
      el.oninput = () => {
        editing = true;
        error.textContent = '';
      };
      return el;
    });
    const apply = button(
      original ? 'Apply changes' : 'Add to portfolio',
      () => {
        if (!active || !dialog.isConnected) return;
        try {
          const values = Object.fromEntries(keys.map((k, i) => [k, inputs[i].value]));
          const result = revise(book, values, original);
          if (
            original &&
            (original.asOf !== result.row.asOf || identity(original) !== identity(result.row)) &&
            !window.confirm(
              'Move this position to the new ID or date? This will replace the original record.',
            )
          )
            return;
          update(result.book, original ? 'edit' : 'addition');
          day = result.row.asOf;
          currency = result.row.currency;
          close();
          changeTab('Overview');
        } catch (e) {
          error.textContent = e.message;
        }
      },
      '',
    );
    dialog.append(
      hint(
        (team?.tables ? '' : 'Use synthetic schedules only. ') +
          'Enter full amounts in one currency. Fields marked * are required.',
      ),
      div(
        'book-fields',
        inputs.map((input, i) =>
          field(fields[keys[i]][0] + (required.includes(keys[i]) ? ' *' : ''), input),
        ),
      ),
      error,
      actions(apply, cancel),
    );
    dialog.showModal();
    inputs[0].focus();
  }
  function removeSelected() {
    if (
      book.length <= 1 ||
      !selected ||
      !window.confirm('Remove this investment for ' + dateLabel(selected.asOf) + ' only?')
    )
      return;
    update(
      book.filter((r) => r !== selected),
      'removal',
    );
    if (!book.some((r) => r.asOf === day)) day = null;
    changeTab('Overview');
  }

  function changeTab(next, match = null) {
    tab = next;
    selected = null;
    query = '';
    filter = match;
    render();
  }
  function clear() {
    if (deviceState === 'pending') {
      window.alert('Wait for the encrypted save to finish.');
      return;
    }

    if (
      !window.confirm(
        deviceState === 'failed'
          ? 'Device save failed. Close this portfolio and discard unsaved changes?'
          : device
            ? 'Close this tab’s portfolio? The encrypted device copy will stay saved.'
            : 'Clear this portfolio and all notes from this tab? Save a workbook first if you need a copy.',
      )
    )
      return;
    detach();
    undo = null;
    dirty = false;
    book = [];
    day = currency = null;
    changeTab('Overview');
  }
  function accept(combined, added, tables) {
    if (book.length || team) update(combined, 'import');
    else book = combined;
    if (team?.tables) team.tables = tables;
    day = periods(added)[0];
    currency = null;
    changeTab('Overview');
  }
  function showImport() {
    importForm(root, book, accept, () => active, team);
  }
  function render() {
    if (!active) return;
    root.replaceChildren();
    const title = node('h1', { tabindex: -1 }, 'Private equity');
    root.append(
      head(
        title,
        badge(
          team ? team.label : live ? 'Dataverse · read only' : 'Local workbook',
          live ? 'good' : '',
        ),
      ),
    );
    title.focus({ preventScroll: true });
    if (!live) window.scrollTo(0, 0);
    else root.closest('dialog')?.scrollTo(0, 0);
    if (!book.length && team) {
      if (readonly) root.append(hint(team.empty));
      else {
        root.append(
          hint('Enter a position or import a schedule to start the book.'),
          actions(button('Add investment', () => editor(), '')),
        );
        showImport();
      }
      return;
    }
    if (!book.length) {
      root.append(
        hint(
          'Start with a holdings schedule or reopen a saved portfolio. Use synthetic trial data only.',
        ),
        hint(
          'This is a personal tab. It does not update the shared portal. Download a workbook or enable encrypted autosave before leaving.',
        ),
        actions(
          button('Add investment', () => editor(), ''),
          button('Open saved portfolio', () => protect(true)),
          link('Connect to Dataverse', base),
          link('Import to the shared PE portal', '/secret/team#import'),
        ),
      );
      showImport();
      return;
    }
    const dates = periods(book);
    day = day ?? dates[0];
    const schedule = book.filter((r) => r.asOf === day);
    const currencies = unique(schedule.map((r) => r.currency));
    if (!currencies.includes(currency))
      currency = currencies.includes('USD') ? 'USD' : currencies[0];
    const rows = schedule.filter((r) => r.currency === currency).sort(byValue);
    const s = summarize(rows);
    const past = book.filter((r) => r.asOf < day && r.currency === currency);
    const earlier = periods(past)[0];
    const prior = past.filter((r) => r.asOf === earlier);
    const old = new Map(prior.map((r) => [identity(r), r]));
    const flags = (r) => reviewFlags(r, old, s.fairValue);
    const delta = (r) => money(compare(r, old).delta);
    const inspect = (r) =>
      button(
        r.name,
        () => {
          selected = r;
          render();
        },
        'link',
      );
    const status = node('p', { role: 'status', class: 'notice' });
    function download(name, sheets) {
      try {
        save(name + '.xlsx', sheets);
        if (
          (!team && name.startsWith('Portfolio-Beach-')) ||
          (team?.personal && name.startsWith('PE-workbook-'))
        )
          dirty = false;
        status.textContent = 'Workbook prepared. Check your downloads.';
      } catch {
        status.textContent =
          'Unable to save this workbook. Check the file size and your browser settings.';
      }
    }
    root.append(
      hint(
        team
          ? team.hint
          : live
            ? 'One Microsoft read. Disconnecting, leaving or locking the Lab clears this view.'
            : device
              ? 'Device storage is limited to this browser. Keep a workbook backup.'
              : 'Personal tab only. Keep demo records separate from the PE team book.',
      ),
      head(
        actions(
          field(
            'Reporting date',
            select(
              'Reporting date',
              dates.map((d) => [d, dateLabel(d)]),
              day,
              (v) => {
                day = v;
                changeTab(tab);
              },
            ),
          ),
          field(
            'Currency',
            select('Currency', currencies, currency, (v) => {
              currency = v;
              changeTab(tab);
            }),
          ),
        ),
        !live &&
          actions(
            button(
              'Save workbook',
              () =>
                download((team ? team.filename + '-' : 'Portfolio-Beach-') + dates[0], [
                  overviewSheet(book),
                  {
                    name: 'Control totals',
                    rows: [
                      totalsHeader.slice(0, 5),
                      ...reconcileSheet(book).map((row) => row.slice(0, 5)),
                    ],
                  },
                  // The two sheets the full portal knows this workbook by.
                  ...(team?.tables ? [inputMap, guideSheet()] : []),
                  ...sheetsFor(team?.tables || {}),
                ]),
              team?.tables ? 'quiet' : '',
            ),
            !readonly && button('Add investment', () => editor()),
            (!team || team.personal) && button(device ? 'Close portfolio' : 'Clear', clear),
          ),
      ),
      readonly
        ? ''
        : actions(
            team
              ? null
              : device
                ? saving
                : button('Enable encrypted autosave', () => protect(false), 'link'),
            button('Undo', revert, 'link', {
              'data-undo': '',
              hidden: !undo,
              title: undo ? 'Undo last ' + undo.action : 'No changes',
            }),
          ),
      status,
    );
    const tabs = [
      'Overview',
      'Investments',
      'Exposure',
      'Review',
      ...(live ? [] : readonly ? ['Reports'] : ['Reports', 'Import']),
    ];
    root.append(
      node(
        'nav',
        { class: 'book-tabs', 'aria-label': 'Portfolio views' },
        tabs.map((t) =>
          button(t, () => changeTab(t), 'link', { 'aria-current': t === tab ? 'page' : undefined }),
        ),
      ),
    );
    if (tab === 'Import') {
      showImport();
      return;
    }
    const label = currency + ' · ' + dateLabel(day);
    function noteEditor(r) {
      if (live) return null;
      const input = node(
        'textarea',
        { rows: 3, maxlength: 1500, autocomplete: 'off', spellcheck: 'false' },
        r.note,
      );
      const saved = node('p', { role: 'status' });
      const group = Symbol();
      const index = book.indexOf(r);
      const apply = () => {
        const value = input.value.trim();
        if (value === selected.note) return;
        const next = [...book];
        selected = { ...selected, note: value };
        next[index] = selected;
        update(next, 'note', group);
        const undoButton = root.querySelector('[data-undo]');
        undoButton.hidden = !undo;
        undoButton.title = 'Undo last note';
        saved.textContent =
          team && !team.personal
            ? 'Draft changed. Save draft to share this note.'
            : device
              ? 'Applied to this date.'
              : 'Applied to this date. Save workbook to keep it.';
      };
      input.oninput = () => {
        input.value = input.value.replace(/[\p{Cc}\uFFFE\uFFFF]/gu, (c) =>
          /^[\n\r\t]$/.test(c) ? c : '',
        );
        apply();
      };
      return section(
        'Review note',
        field('For ' + dateLabel(day), input),
        actions(
          button(
            'Apply note',
            () => {
              apply();
              if (device && pendingNote) {
                clearTimeout(pendingNote);
                pendingNote = null;
                device.update(book);
              }
            },
            '',
          ),
          saved,
        ),
      );
    }
    if (selected) {
      const r = selected;
      const history = book
        .filter((p) => identity(p) === identity(r))
        .sort((a, b) => b.asOf.localeCompare(a.asOf));
      root.append(
        section(
          head(
            heading(r.name),
            button('Back to ' + tab.toLowerCase(), () => {
              selected = null;
              render();
            }),
          ),
          hint([r.id, r.vehicle, r.sponsor, r.strategy, r.sector].filter(Boolean).join(' · ')),
          figures([
            ['Cost', money(r.cost), currency],
            ['Fair value', money(r.fairValue), currency],
            ['Value less cost', money(r.fairValue - r.cost), currency],
            ['Share of value', pct(r.fairValue, s.fairValue), dateLabel(day)],
          ]),
          actions(flags(r).map((label) => badge(label, 'watch'))),
        ),
        section(
          'Valuation history',
          paging(history, (slice) =>
            grid(
              [
                'Date',
                'Currency',
                'Cost',
                'Fair value',
                'Paid in',
                'Distributions',
                'Unfunded',
                'TVPI',
              ],
              slice.map((p) => [
                p.asOf,
                p.currency,
                money(p.cost),
                money(p.fairValue),
                money(p.paidIn),
                money(p.distributions),
                money(p.unfunded),
                summarize([p]).tvpi,
              ]),
              [2, 3, 4, 5, 6, 7],
            ),
          ),
        ),
      );
      if (team && readonly && r.note) root.append(section('Review note', hint(r.note)));
      if (!readonly)
        root.append(
          actions(
            button('Edit investment', () => editor(selected)),
            book.length > 1 && button('Remove investment', removeSelected),
          ),
          noteEditor(r),
        );
      return;
    }
    function positions(list, review = false) {
      if (!list.length) return hint('No investments match this view.');
      const sum = summarize(list);
      return paging(list, (slice) =>
        grid(
          [
            'Investment',
            'Fair value',
            'Cost',
            'Vehicle',
            'Value less cost',
            earlier ? 'Change since ' + dateLabel(earlier) : 'Prior change',
            review ? 'Review items' : 'Share',
          ],
          slice.map((r) => [
            div('book-name', inspect(r), node('small', {}, r.id)),
            money(r.fairValue),
            money(r.cost),
            r.vehicle,
            money(r.fairValue - r.cost),
            delta(r),
            review
              ? div('book-note', flags(r).join(' · '), r.note && node('small', {}, r.note))
              : pct(r.fairValue, s.fairValue),
          ]),
          review ? [1, 2, 4, 5] : [1, 2, 4, 5, 6],
          [
            'Total · ' + list.length,
            money(sum.fairValue),
            money(sum.cost),
            '',
            money(sum.change),
            '',
            review ? '' : pct(sum.fairValue, s.fairValue),
          ],
        ),
      );
    }
    function exposure(key, full) {
      const all = groups(rows, key),
        shown = full ? all : all.slice(0, 5);
      return paging(shown, (slice) =>
        grid(
          [
            fields[key][0],
            'Positions',
            'Cost',
            'Fair value',
            'Share',
            ...(full ? ['Unfunded', 'TVPI'] : []),
          ],
          slice.map((g) => [
            button(
              g.name || 'Unclassified',
              () => changeTab('Investments', { key, value: g.name }),
              'link',
            ),
            g.count,
            money(g.cost),
            money(g.fairValue),
            div(
              'book-weight',
              pct(g.fairValue, s.fairValue),
              s.fairValue > 0n &&
                node('meter', {
                  min: 0,
                  max: 100,
                  value: Math.max(
                    0,
                    Math.min(100, Number((g.fairValue * 10000n) / s.fairValue) / 100),
                  ),
                  'aria-label': 'Share of fair value',
                }),
            ),
            ...(full ? [money(g.unfunded), g.tvpi] : []),
          ]),
          [1, 2, 3, 4, 5, 6],
        ),
      );
    }
    const metrics = () =>
      figures([
        ['Fair value', money(s.fairValue), currency],
        ['Cost', money(s.cost), currency],
        ['Value less cost', money(s.change), currency],
        [
          'Investments',
          s.count,
          unique(rows.map((r) => r.vehicle)).length +
            (unique(rows.map((r) => r.vehicle)).length === 1 ? ' vehicle' : ' vehicles'),
        ],
      ]);
    const performance = () =>
      section(
        'Capital and performance',
        grid(
          ['Paid in', 'Distributions', 'Unfunded', 'DPI', 'RVPI', 'TVPI'],
          [[money(s.paidIn), money(s.distributions), money(s.unfunded), s.dpi, s.rvpi, s.tvpi]],
          [0, 1, 2, 3, 4, 5],
        ),
        hint(
          'Multiples use cumulative distributions and residual fair value divided by paid-in capital. A dash means an input is missing or the denominator is zero.',
        ),
      );
    const movement = () => {
      if (!earlier) return hint('No earlier schedule for ' + currency + '.');
      const m = changes(rows, prior);
      return hint(
        'Since ' +
          dateLabel(earlier) +
          ' · Fair value change ' +
          money(m.net) +
          ' ' +
          currency +
          ' · ' +
          m.added +
          ' added · ' +
          m.removed +
          ' removed. Includes changes in holdings and cash flows.',
      );
    };
    if (tab === 'Overview') {
      const count = rows.filter((r) => flags(r).length).length;
      root.append(
        metrics(),
        movement(),
        section(
          head(
            heading('Largest investments'),
            button('All investments', () => changeTab('Investments'), 'link'),
          ),
          positions(rows.slice(0, 5)),
        ),
        section(
          head(
            heading('By vehicle'),
            button(
              'View exposure',
              () => {
                group = 'vehicle';
                changeTab('Exposure');
              },
              'link',
            ),
          ),
          exposure('vehicle', false),
        ),
        !live
          ? performance()
          : hint('Dataverse supplies cost and fair value. Cash flows are outside this read.'),
        actions(button('Review flagged investments (' + count + ')', () => changeTab('Review'))),
      );
    } else if (tab === 'Exposure') {
      root.append(
        section(
          head(
            heading('Exposure · ' + label),
            field(
              'Group by',
              select(
                'Group by',
                ['vehicle', 'strategy', 'sponsor', 'sector']
                  .slice(0, live ? 1 : 4)
                  .map((k) => [k, fields[k][0]]),
                group,
                (k) => {
                  group = k;
                  render();
                },
              ),
            ),
          ),
          hint(
            'Choose a group to inspect its underlying investments. Shares use the selected currency’s total fair value.',
          ),
          exposure(group, true),
        ),
      );
    } else if (tab === 'Review') {
      const flagged = rows.filter((r) => flags(r).length || r.note);
      root.append(
        section(
          'Investment review · ' + label,
          hint(
            'Review values below cost, nonpositive marks, concentrations over 25%, movements of at least 20% from a prior positive mark, and any existing notes.',
          ),
          flagged.length ? positions(flagged, true) : hint('No review items for this selection.'),
        ),
      );
    } else if (tab === 'Investments') {
      const input = node('input', {
        type: 'search',
        'aria-label': 'Find investments',
        placeholder: 'Name, ID, vehicle or sponsor',
        autocomplete: 'off',
      });
      input.value = query;
      const results = div('book-matches');
      const update = () => {
        query = input.value;
        const list = rows.filter(
          (r) =>
            (!filter || r[filter.key] === filter.value) &&
            [r.name, r.id, r.vehicle, r.strategy, r.sponsor, r.sector].some((x) =>
              x.toLowerCase().includes(query.trim().toLowerCase()),
            ),
        );
        if (sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name));
        if (sort === 'cost')
          list.sort((a, b) => (a.cost === b.cost ? 0 : a.cost > b.cost ? -1 : 1));
        results.replaceChildren(positions(list));
      };
      const vehicle = select(
        'Filter by vehicle',
        [['', 'All vehicles'], ...unique(rows.map((r) => r.vehicle))],
        filter?.key === 'vehicle' ? filter.value : '',
        (v) => changeTab('Investments', v ? { key: 'vehicle', value: v } : null),
      );
      input.oninput = update;
      root.append(
        section(
          'Investments · ' + label,
          actions(
            field('Find investments', input),
            field('Vehicle', vehicle),
            field(
              'Sort by',
              select(
                'Sort by',
                [
                  ['fairValue', 'Highest fair value'],
                  ['cost', 'Highest cost'],
                  ['name', 'Name, A to Z'],
                ],
                sort,
                (v) => {
                  sort = v;
                  update();
                },
              ),
            ),
          ),
          filter &&
            actions(
              badge(fields[filter.key][0] + ' · ' + (filter.value || 'Unclassified')),
              button('Clear filter', () => changeTab('Investments'), 'link'),
            ),
          results,
        ),
      );
      update();
    } else if (tab === 'Reports' && !live) {
      const report = () =>
        download((team ? team.filename + '-' : '') + 'Valuation-' + day + '-' + currency, [
          {
            name: 'Summary',
            rows: [
              totalsHeader,
              ...reconcileSheet(rows),
              [],
              ['Investment ID', 'Name', 'Prior value', 'Value change', 'Review items'],
              ...rows.map((r) => [
                r.id,
                r.name,
                money(old.get(identity(r))?.fairValue),
                delta(r),
                flags(r).join(', '),
              ]),
            ],
          },
          overviewSheet(rows),
          {
            name: 'Exposure',
            rows: [
              ['Vehicle', 'Count', 'Cost', 'Fair value', 'Share'],
              ...groups(rows, 'vehicle').map((g) => [
                g.name,
                String(g.count),
                money(g.cost),
                money(g.fairValue),
                pct(g.fairValue, s.fairValue),
              ]),
            ],
          },
        ]);
      root.append(
        section(
          head(heading('Valuation report · ' + label), button('Download report', report, '')),
          metrics(),
          movement(),
        ),
        performance(),
        section(
          'Workbook reconciliation',
          hint(
            'The report covers the selected date and currency. Save workbook keeps every reporting date, currency and applied note.',
          ),
          coverage(book),
        ),
      );
    }
  }
  render();
  return () => {
    active = false;
    if (team) {
      team.snapshot = team.totals = null;
    }
    if (!live) window.removeEventListener('beforeunload', promptLeave);
    detach();
    undo = null;
    book = [];
    selected = null;
    root.replaceChildren();
  };
}

async function start(root) {
  let destroy,
    timer,
    warningTimer,
    deadline = Infinity,
    closed = false;
  const warning = node(
    'p',
    { role: 'alert', class: 'book-expiry', hidden: true },
    'The Lab will lock in less than five minutes. Finish your edits and save a workbook now.',
  );
  root.before(warning);
  const channel =
    typeof BroadcastChannel === 'function' ? new BroadcastChannel('pb-lab-lock') : null;
  function close(message) {
    closed = true;
    clearTimeout(warningTimer);
    warning.remove();
    clearTimeout(timer);
    destroy?.();
    destroy = undefined;
    root.replaceChildren(hint(message), link('Open PE portfolio', base + '/portfolio'));
    channel?.close();
  }
  const lock = () => close('Lab session ended. Holdings cleared.');
  if (channel)
    channel.onmessage = ({ data }) => {
      if (data === 'locked') lock();
    };
  document.querySelector('.bar form').addEventListener('submit', () => {
    channel?.postMessage('locked');
    lock();
    sessionStorage.removeItem('pb-pe-pkce-v1');
    sessionStorage.removeItem('pb-lab-outlook-v1');
  });
  window.addEventListener('pagehide', lock);
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) location.reload();
  });
  const check = async () => {
    const now = Date.now();
    if (closed) return;
    if (now >= deadline) return lock();
    try {
      const res = await fetch(base + '/session', {
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
      if (res.status === 401) return lock();
      if (!res.ok) throw Error('No answer');
      const { remaining } = await res.json();
      if (closed) return;
      deadline = Math.min(deadline, now + remaining);
      if (!Number.isFinite(deadline) || deadline <= Date.now()) return lock();
      clearTimeout(timer);
      timer = setTimeout(lock, deadline - Date.now());
      clearTimeout(warningTimer);
      warningTimer = setTimeout(
        () => {
          warning.hidden = false;
        },
        Math.max(0, deadline - Date.now() - 300000),
      );
      if (!destroy) destroy = openPortfolio(root);
    } catch {
      if (!destroy && !closed)
        close('Could not verify your Lab session. Reconnect and reopen the portfolio.');
    }
  };
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void check();
  });
  await check();
}
const standalone = document.getElementById('private-portfolio');
if (standalone) void start(standalone);
