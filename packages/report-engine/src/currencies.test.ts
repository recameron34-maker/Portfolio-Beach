import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { rateTable } from '@pb/calc';
import type { Exchange, StatedTotals } from '@pb/calc';
import { readDocumentLayout } from '@pb/docx';
import { readDeckLayout } from '@pb/pptx';
import { readWorkbook } from '@pb/xlsx';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { markStateOf } from './bind.js';
import { buildPackageContent } from './content.js';
import type { ContentSettings, PackageContent } from './content.js';
import { FIXED_LOCK } from './fixtures/package-content.js';
import { qaPassed, runReportQa } from './qa.js';
import type { QaFinding, QaLine } from './qa.js';
import { buildPackageSnapshot, snapshotRequestOf } from './snapshot.js';
import type { PositionSource, SnapshotSource } from './snapshot.js';
import { packageFilesFor, packageFilesRenderer, renderSettingsOf } from './render.js';
import type { PackageFile } from './render.js';
import type { ReportTemplateFile } from './template.js';

/*
 * A client package over positions in more than one currency (docs/08 section 7 and rules 19.2 and
 * 19.8, decision 0041 D26): the package has one currency, every line says which its position is
 * kept in and at which rates it was put into the package's, and what waits for a rate is open and
 * stops the package. Every figure below is worked out by hand in the comment beside it.
 */

const PERIOD = '2025-06-30';
const START = '2025-03-31';
const SETTINGS = { toleranceUsd: '1', moversCount: 3 };

/** US dollars for one unit. 2025-05-10 is a Saturday and 2025-06-01 a Sunday. */
const RATES = [
  { date: '2022-01-14', currency: 'EUR', dollars: '1.14' },
  { date: START, currency: 'EUR', dollars: '1.08' },
  { date: '2025-05-09', currency: 'EUR', dollars: '1.12' },
  { date: '2025-05-30', currency: 'EUR', dollars: '1.13' },
  { date: PERIOD, currency: 'EUR', dollars: '1.17' },
  { date: START, currency: 'GBP', dollars: '1.29' },
  { date: PERIOD, currency: 'GBP', dollars: '1.37' },
];
const without = (...taken: string[]): typeof RATES =>
  RATES.filter((r) => !taken.includes(`${r.currency} ${r.date}`));

/** 100 at the start; 10 paid in, 4 and 1 back; 120 at the end: a gain of 15. */
const position = (ref: string, over: Partial<PositionSource> = {}): PositionSource => ({
  ref,
  vehicleRef: 'VEH-1',
  companyName: `Trial ${ref}`,
  vehicleName: 'Sample Co-Invest',
  sponsorName: 'Example Partners',
  currency: 'USD',
  entryDate: '2022-01-15',
  entryDateKnown: true,
  exitDate: null,
  valuations: [
    { periodEnd: START, state: 'Locked', fairValue: '100.00' },
    { periodEnd: PERIOD, state: 'Locked', fairValue: '120.00' },
  ],
  flows: [
    { date: '2022-01-15', flowType: 'flow_type.contribution', amount: '-60.00' },
    { date: '2025-05-10', flowType: 'flow_type.contribution', amount: '-10.00' },
    { date: '2025-06-01', flowType: 'flow_type.distribution', amount: '4.00' },
    { date: PERIOD, flowType: 'flow_type.interest', amount: '1.00' },
  ],
  statements: [],
  ...over,
});
const inEuros = (over: Partial<PositionSource> = {}): PositionSource =>
  position('INV-E', { currency: 'EUR', ...over });

const source = (
  positions: PositionSource[],
  over: Partial<SnapshotSource> = {},
  { currency = 'USD', rates = RATES }: { currency?: string; rates?: typeof RATES } = {},
): SnapshotSource => ({
  clientRef: 'CLIENT',
  clientName: 'Example Pension Plan',
  periodEnd: PERIOD,
  asOf: '2025-08-09',
  label: 'final',
  basis: 'gross',
  commitments: [{ vehicleRef: 'VEH-1', ownershipPct: '0.25' }],
  positions,
  released: [],
  explanations: {},
  moversCount: SETTINGS.moversCount,
  toleranceDays: 7,
  currency: {
    package: currency,
    book: 'USD',
    exchangeFrom: (from): Exchange => ({
      from,
      to: currency,
      rates: rateTable(rates),
      daysBack: 4,
    }),
  },
  ...over,
});
type Over = Parameters<typeof source>;
const snapshotOf = (...given: Over) => buildPackageSnapshot(snapshotRequestOf(source(...given)));
const figuresOf = (line: QaLine | undefined) =>
  line && [line.beginNav, line.contributions, line.distributions, line.gainLoss, line.endNav];
const lineOf = (...given: Over): QaLine => snapshotOf(...given).lines[0]!;

const cited: ContentSettings = {
  notes: (code) => ({ code, version: 1, text: `The sentence of ${code}.` }),
  files: [],
  statistics: () => ({ statistics: [], refused: [] }),
};
const contentOf = (...given: Over): PackageContent => buildPackageContent(source(...given), cited);
const config = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../config/${name}`, import.meta.url), 'utf8'));
const TEMPLATES = config('report_templates.json') as ReportTemplateFile;
const render = packageFilesRenderer(
  renderSettingsOf(config('definitions.json'), config('brand.json')),
);
/** A file of each format a client's package becomes. */
const CLIENT_FILES = [
  'client_quarterly_workbook',
  'vehicle_quarterly_document',
  'client_summary_deck',
];
/** Every text of a file, cell by cell, in the order it is read. */
async function wordsOf({ format, bytes }: PackageFile): Promise<string[]> {
  const read = { inflateRaw: nodeInflateRaw };
  if (format === 'xlsx')
    return (await readWorkbook(bytes, read)).sheets.flatMap((sheet) => sheet.rows.flat());
  if (format === 'docx')
    return (await readDocumentLayout(bytes, read)).blocks.flatMap((block) =>
      block.kind === 'paragraph' ? [block.text] : block.rows.flat().map((cell) => cell.text),
    );
  return (await readDeckLayout(bytes, read)).slides.flatMap((slide) =>
    slide.shapes.map((shape) => shape.text),
  );
}

const failed = (findings: readonly QaFinding[]): string[] =>
  findings.filter((f) => !f.passed).map((f) => `${f.rule} ${f.entityRef}`);
const said = (findings: readonly QaFinding[], rule: string): string | undefined =>
  findings.find((f) => f.rule === rule && !f.passed)?.detail;

describe('a line of a position in another currency than the package', () => {
  it('has each amount at the rate of its own day, and the gain of the four (rule 19.8)', () => {
    // 100 x 1.08 = 108. 10 x 1.12 = 11.2: Saturday takes the Friday. 4 x 1.13 + 1 x 1.17 = 5.69.
    // 120 x 1.17 = 140.4. The gain is 140.4 - 108 - 11.2 + 5.69 = 26.89, where 15 x 1.17 = 17.55 is
    // that of the euros and 9.34 what the rate did to 100, 10 and 4 of them.
    const line = lineOf([inEuros()]);
    expect(figuresOf(line)).toEqual(['108', '11.2', '5.69', '26.89', '140.4']);
    expect(line.recordedQuarterStartNav).toBe('108');
    // The dates are those of the record.
    expect([line.endNavPeriodEnd, line.endNavMarkDate, line.latestFigureDate]).toEqual([
      PERIOD,
      PERIOD,
      PERIOD,
    ]);
    expect(line.exchange).toEqual({
      from: 'EUR',
      rates: [
        { currency: 'EUR', day: START, date: START, dollars: '1.08' },
        { currency: 'EUR', day: '2025-05-10', date: '2025-05-09', dollars: '1.12' },
        { currency: 'EUR', day: '2025-06-01', date: '2025-05-30', dollars: '1.13' },
        { currency: 'EUR', day: PERIOD, date: PERIOD, dollars: '1.17' },
      ],
      open: [],
      ratesMissing: [],
      note:
        'Kept in EUR and shown in USD at the exchange rates on record: ' +
        '1.0800 US dollars for 1 EUR on Mar 31, 2025; ' +
        '1.1200 US dollars for 1 EUR on May 9, 2025, the last before May 10, 2025; ' +
        '1.1300 US dollars for 1 EUR on May 30, 2025, the last before Jun 1, 2025; ' +
        '1.1700 US dollars for 1 EUR on Jun 30, 2025. ' +
        'The gain or loss holds what the exchange rate did.',
    });
  });

  it('stands beside lines in the currency of the package, and the client has its share of each', () => {
    // 120 + 140.4: a quarter of each is 30 and 35.1.
    const snapshot = snapshotOf([position('INV-A'), inEuros()]);
    expect(snapshot.currency).toBe('USD');
    expect(snapshot.lines[0]).not.toHaveProperty('exchange');
    expect(figuresOf(snapshot.lines[0])).toEqual(['100', '10', '5', '15', '120']);
    expect(snapshot.clientLines.map((c) => c.nav)).toEqual(['30', '35.1']);
    // By what they did in dollars: 32.4 of the one in euros before 20 of the other.
    expect(snapshot.movers).toEqual(['INV-E', 'INV-A']);
    const findings = runReportQa(snapshot, SETTINGS);
    expect(failed(findings)).toEqual([]);
    expect(qaPassed(findings)).toBe(true);
  });

  it('is put into the currency of the package where that is not the dollar', () => {
    // In euros: 100 / 1.08; 10 / 1.12; 4 / 1.13 = 3.5398230088 and 1 / 1.17 = 0.8547008547, together
    // 4.3945238635; 120 / 1.17. The gain is 102.56 - 92.59 - 8.93 + 4.39.
    const { lines, currency } = snapshotOf([position('INV-A'), inEuros()], {}, { currency: 'EUR' });
    expect(currency).toBe('EUR');
    expect(lines.map((l) => l.exchange?.from)).toEqual(['USD', undefined]);
    expect(figuresOf(lines[1])).toEqual(['100', '10', '5', '15', '120']);
    expect(figuresOf(lines[0])).toEqual(['92.59', '8.93', '4.39', '5.43', '102.56']);
    expect(lines[0]!.exchange!.note).toMatch(
      /^Kept in USD and shown in EUR at the exchange rates on record: 1\.0800 US dollars for 1 EUR on Mar 31, 2025; /,
    );
  });

  it('has every amount to the cent, whatever the rates, and a gain that adds up with them (0031 D16)', async () => {
    const rates = [
      { date: START, currency: 'EUR', dollars: '1.0823451' },
      { date: '2025-05-09', currency: 'EUR', dollars: '1.1254321' },
      { date: '2025-05-30', currency: 'EUR', dollars: '1.1348765' },
      { date: PERIOD, currency: 'EUR', dollars: '1.1719437' },
    ];
    const large: Partial<PositionSource> = {
      valuations: [
        { periodEnd: START, state: 'Locked', fairValue: '65432109.87' },
        { periodEnd: PERIOD, state: 'Locked', fairValue: '76543210.98' },
      ],
      flows: [
        { date: '2022-01-15', flowType: 'flow_type.contribution', amount: '-60000000.00' },
        { date: '2025-05-10', flowType: 'flow_type.contribution', amount: '-1234567.89' },
        { date: '2025-06-01', flowType: 'flow_type.distribution', amount: '456789.01' },
        { date: PERIOD, flowType: 'flow_type.interest', amount: '1000000.01' },
      ],
    };
    const files = packageFilesFor(
      { default: { gross: CLIENT_FILES, net: [] }, clients: {} },
      TEMPLATES,
      'Example Pension Plan',
      'gross',
    );
    for (const [held, currency, figures, share] of [
      // Each amount times its rate: 70820123.500456137, 1389422.333035269, 1690342.824626702 of the
      // two together, 89704333.885781826. The gain is what the four leave as they are written.
      [
        inEuros(large),
        'USD',
        ['70820123.5', '1389422.33', '1690342.82', '19185130.88', '89704333.89'],
        '22426083.47',
      ],
      // Each one divided by it: 60454017.7342..., 1096972.3451..., 1255784.3928..., 65313044.4576....
      [
        position('INV-A', large),
        'EUR',
        ['60454017.73', '1096972.35', '1255784.39', '5017838.77', '65313044.46'],
        '16328261.12',
      ],
    ] as const) {
      const given: Over = [[held], {}, { currency, rates }];
      expect(figuresOf(lineOf(...given))).toEqual(figures);
      expect(snapshotOf(...given).clientLines.map((c) => c.nav)).toEqual([share]);
      // A workbook's number keeps fifteen digits, and one that would lose any is refused.
      const made = render(
        buildPackageContent(source(...given), { ...cited, files }),
        TEMPLATES,
        FIXED_LOCK,
      );
      expect(made).not.toHaveProperty('refused');
      const workbook = (made as PackageFile[]).find((file) => file.format === 'xlsx')!;
      expect(await wordsOf(workbook)).toEqual(expect.arrayContaining([...figures, share]));
    }
  });

  it('takes the value it goes on from at the rate of the day of its mark', () => {
    // No mark for June: 100 + 10 - 5 = 105 rests on the mark of March, so 105 x 1.08 = 113.4, and
    // the line has the stale footnote. 113.4 - 108 - 11.2 + 5.69 = -0.11.
    const snapshot = snapshotOf([
      inEuros({ valuations: [{ periodEnd: START, state: 'Locked', fairValue: '100.00' }] }),
    ]);
    expect(figuresOf(snapshot.lines[0])).toEqual(['108', '11.2', '5.69', '-0.11', '113.4']);
    expect(snapshot.footnotes).toEqual([{ ref: 'INV-E', code: 'stale_valuation' }]);
  });

  it('ends at nothing after a sale that is paid, which needs no rate', () => {
    // Sold and paid on May 10: 130 x 1.12 = 145.6 back, and 145.6 - 108 = 37.6 made.
    const sold = inEuros({
      exitDate: '2025-05-10',
      valuations: [{ periodEnd: START, state: 'Locked', fairValue: '100.00' }],
      flows: [
        { date: '2022-01-15', flowType: 'flow_type.contribution', amount: '-60.00' },
        { date: '2025-05-10', flowType: 'flow_type.distribution', amount: '130.00' },
      ],
    });
    const line = lineOf([sold], {}, { rates: without(`EUR ${PERIOD}`) });
    expect(figuresOf(line)).toEqual(['108', '0', '145.6', '37.6', '0']);
    expect(line.exchange).toMatchObject({ open: [], ratesMissing: [] });
  });

  it('starts from nothing when it was entered in the quarter, and asks for no rate of its start', () => {
    const entered = inEuros({
      entryDate: '2025-05-10',
      valuations: [{ periodEnd: PERIOD, state: 'Locked', fairValue: '11.00' }],
      flows: [{ date: '2025-05-10', flowType: 'flow_type.contribution', amount: '-10.00' }],
    });
    // 11 x 1.17 = 12.87, less 11.2 paid in: 1.67.
    const line = lineOf([entered], {}, { rates: without(`EUR ${START}`) });
    expect(figuresOf(line)).toEqual([null, '11.2', '0', '1.67', '12.87']);
    expect(line.exchange).toMatchObject({ open: [], ratesMissing: [] });
  });
});

describe('what waits for a rate', () => {
  it('leaves the end open without the rate of its day, names it, and stops the package', () => {
    const snapshot = snapshotOf([inEuros()], {}, { rates: without(`EUR ${PERIOD}`) });
    const line = snapshot.lines[0]!;
    // The interest was paid on that day too, so what was received waits as well.
    expect(figuresOf(line)).toEqual(['108', '11.2', null, null, null]);
    expect(line.exchange).toMatchObject({
      open: [
        { figure: 'distributions', why: 'no_rate' },
        { figure: 'endNav', why: 'no_rate' },
      ],
      ratesMissing: [{ currency: 'EUR', days: [PERIOD] }],
    });
    expect(line.exchange!.note).toMatch(
      /Not calculable in USD, for want of an exchange rate for EUR on Jun 30, 2025: distributions, gain or loss and end NAV\.$/,
    );
    // It has a mark, of this quarter, and no share of a figure that is open.
    expect([line.endNavMarkDate, snapshot.clientLines]).toEqual([PERIOD, []]);
    const findings = runReportQa(snapshot, SETTINGS);
    expect(failed(findings)).toEqual(['QA-RDY-01 INV-E', 'QA-RF-01 INV-E', 'QA-SIGN-01 INV-E']);
    expect(said(findings, 'QA-RDY-01')).toBe(
      'The end NAV is known in EUR, and no exchange rate for EUR on Jun 30, 2025 is on record. Add it and generate the package again.',
    );
    expect(said(findings, 'QA-RF-01')).toBe(
      'The roll-forward cannot be checked. What was received over the quarter is known in EUR, and no exchange rate for EUR on Jun 30, 2025 is on record. Add it and generate the package again.',
    );
  });

  it('leaves the start open without the rate of its day', () => {
    const snapshot = snapshotOf([inEuros()], {}, { rates: without(`EUR ${START}`) });
    expect(figuresOf(snapshot.lines[0])).toEqual([null, '11.2', '5.69', null, '140.4']);
    const findings = runReportQa(snapshot, SETTINGS);
    expect(failed(findings)).toEqual(['QA-QTD-01 INV-E', 'QA-RF-01 INV-E', 'QA-SIGN-01 INV-E']);
    expect(said(findings, 'QA-QTD-01')).toBe(
      'The value at the end of the prior quarter is known in EUR, and no exchange rate for EUR on Mar 31, 2025 is on record. Add it and generate the package again.',
    );
  });

  it('takes the rate of four days before and not of five', () => {
    const days = (date: string) => [
      ...without(`EUR ${PERIOD}`),
      { date, currency: 'EUR', dollars: '1.17' },
    ];
    expect(lineOf([inEuros()], {}, { rates: days('2025-06-26') }).endNav).toBe('140.4');
    expect(lineOf([inEuros()], {}, { rates: days('2025-06-25') }).endNav).toBeNull();
  });

  it('is said of a total nobody gave a day of, which no rate would close (rule 19.5)', () => {
    const total = (asOf: string, paidIn: string): StatedTotals => ({
      asOf,
      source: 'capital_account',
      paidIn,
      cost: null,
      distributions: '0.00',
      recallable: null,
      unfunded: null,
    });
    const snapshot = snapshotOf([
      inEuros({ flows: [], statements: [total(START, '60.00'), total(PERIOD, '70.00')] }),
    ]);
    const line = snapshot.lines[0]!;
    // 10 more was paid in by June than by March, on days nobody gave; nothing came back.
    expect(figuresOf(line)).toEqual(['108', null, '0', null, '140.4']);
    expect(line.exchange).toMatchObject({
      open: [{ figure: 'contributions', why: 'no_day' }],
      ratesMissing: [],
    });
    expect(line.exchange!.note).toMatch(
      /Not calculable in USD, as its payments are known as a total without their days: contributions and gain or loss\.$/,
    );
    const findings = runReportQa(snapshot, SETTINGS);
    expect(failed(findings)).toEqual(['QA-RF-01 INV-E', 'QA-SIGN-01 INV-E']);
    expect(said(findings, 'QA-RF-01')).toBe(
      'The roll-forward cannot be checked. What was paid in over the quarter is known in EUR as a total, and a total has no day to take an exchange rate of. Add the payments with their days and generate the package again.',
    );
  });

  it('says nothing of a rate where the record itself is what is missing', () => {
    const snapshot = snapshotOf([inEuros({ valuations: [] })]);
    const line = snapshot.lines[0]!;
    expect(figuresOf(line)).toEqual([null, '11.2', '5.69', null, null]);
    expect(line.exchange).toMatchObject({ open: [], ratesMissing: [] });
    const findings = runReportQa(snapshot, SETTINGS);
    expect(said(findings, 'QA-RDY-01')).toBe('The position has no end NAV to report.');
    expect(said(findings, 'QA-QTD-01')).toMatch(/^There is no Locked mark at the end of the prior/);
  });
});

describe('the last released package', () => {
  const released = (endNav: string, currency?: string): Partial<SnapshotSource> => ({
    released: [
      {
        periodEnd: START,
        version: 1,
        lines: [{ ref: 'INV-E', endNav }],
        ...(currency === undefined ? {} : { currency }),
      },
    ],
  });

  it('ends where this one starts, at the same rate', () => {
    const last = lineOf([inEuros()], { periodEnd: START, asOf: '2025-05-15' });
    expect(last.endNav).toBe('108');
    // One that names the currency and one from before packages named any are in the book's alike.
    for (const currency of ['USD', undefined])
      expect(
        failed(runReportQa(snapshotOf([inEuros()], released('108', currency)), SETTINGS)),
      ).toEqual([]);
    // A rate put right since then moves the start, and the package asks why.
    expect(failed(runReportQa(snapshotOf([inEuros()], released('106', 'USD')), SETTINGS))).toEqual([
      'QA-TIE-01 INV-E',
    ]);
  });

  it('is not set against this one where it was in another currency: it asks for an explanation', () => {
    const over = released('100', 'EUR');
    const findings = runReportQa(snapshotOf([inEuros()], over), SETTINGS);
    expect(failed(findings)).toEqual(['QA-TIE-01 INV-E']);
    expect(said(findings, 'QA-TIE-01')).toBe(
      'The last released package is in EUR, so its end NAV cannot be set against the begin NAV of this one, and no explanation is recorded.',
    );
    const explained = snapshotOf([inEuros()], {
      ...over,
      explanations: { 'INV-E': 'The client joined a vehicle in US dollars.' },
    });
    expect(explained.priorRelease).toMatchObject({ currency: 'EUR', endNav: { 'INV-E': '100' } });
    expect(failed(runReportQa(explained, SETTINGS))).toEqual([]);
  });
});

describe('the content of a package that names its currency', () => {
  it('is of version 6 with the currency, and of version 5 as before where all is in the book’s', () => {
    const content = contentOf([inEuros()]);
    expect([content.contentVersion, content.currency]).toEqual([6, 'USD']);
    expect(content.lines[0]!.exchange!.from).toBe('EUR');
    const { currency: _none, ...before } = source([position('INV-A')]);
    const dollars = contentOf([position('INV-A')]);
    expect(dollars).toEqual(buildPackageContent(before, cited));
    expect(Object.keys(dollars)).not.toContain('currency');
    expect([dollars.contentVersion, dollars.lines[0]!.exchange]).toEqual([5, undefined]);
    // Every position in euros in a package in euros: nothing is converted, and it says euros.
    const euros = contentOf([inEuros()], {}, { currency: 'EUR' });
    expect([euros.contentVersion, euros.currency]).toEqual([6, 'EUR']);
    expect(euros.lines[0]).not.toHaveProperty('exchange');
  });

  it('cites the note of a line without a mark only for one that has none', () => {
    const codes = (content: PackageContent) => content.notes.map((n) => n.code);
    const waits = contentOf([inEuros()], {}, { rates: without(`EUR ${PERIOD}`) });
    expect(codes(waits)).toEqual(['classification', 'basis_gross']);
    expect(codes(contentOf([inEuros({ valuations: [] })]))).toEqual([
      'classification',
      'basis_gross',
      'no_mark',
    ]);
    // Its mark is of the quarter, whatever its rate.
    expect(markStateOf(waits, waits.lines[0]!)).toBe('current');
  });

  it('is printed with the currency in every label, and a note with the rates of each line', async () => {
    const says = async (content: PackageContent) => {
      const made = render(content, TEMPLATES, FIXED_LOCK);
      if ('refused' in made) throw new Error(`refused: ${made.refused}`);
      return Object.fromEntries(
        await Promise.all(made.map(async (file) => [file.format, await wordsOf(file)] as const)),
      );
    };
    const files = packageFilesFor(
      { default: { gross: CLIENT_FILES, net: [] }, clients: {} },
      TEMPLATES,
      'Example Pension Plan',
      'gross',
    );
    expect(files.map((f) => f.code)).toEqual(CLIENT_FILES);
    const settings = { ...cited, files };
    const euros = buildPackageContent(
      source([position('INV-A'), inEuros()], {}, { currency: 'EUR' }),
      settings,
    );
    const inEach = await says(euros);
    expect(Object.keys(inEach)).toEqual(['xlsx', 'docx', 'pptx']);
    for (const [format, words] of Object.entries(inEach)) {
      const labels = words.filter((word) => /\((?:EUR|USD)\)$/.test(word));
      expect(labels.length, format).toBeGreaterThan(1);
      expect(
        labels.filter((label) => !label.endsWith('(EUR)')),
        format,
      ).toEqual([]);
    }
    // The workbook and the document list the notes of the lines; the deck lists none of any.
    const note = euros.lines[0]!.exchange!.note;
    expect(note).toMatch(/^Kept in USD and shown in EUR at the exchange rates on record: /);
    expect(['xlsx', 'docx', 'pptx'].map((format) => inEach[format]!.includes(note))).toEqual([
      true,
      true,
      false,
    ]);

    // A package in the book's currency has the labels of its templates and no such note.
    const inDollars = await says(buildPackageContent(source([position('INV-A')]), settings));
    for (const [format, words] of Object.entries(inDollars)) {
      expect(
        words.filter((word) => word.endsWith('(EUR)')),
        format,
      ).toEqual([]);
      expect(
        words.some((word) => word.endsWith('(USD)')),
        format,
      ).toBe(true);
      expect(
        words.some((word) => word.startsWith('Kept in')),
        format,
      ).toBe(false);
    }
  });
});
