import { describe, expect, it } from 'vitest';
import { underwritingBodyIssues, underwritingCaseBody } from '@pb/contracts';
import type { UnderwritingCaseVersion } from '@pb/contracts';
import {
  bodyOf,
  documentHint,
  draftOf,
  emptyDraft,
  filledRows,
  formatDollars,
  formatRatePct,
  millionsOf,
  planFieldLabel,
  planGapNote,
} from './underwriting-form.js';
import type { CaseDraft } from './underwriting-form.js';
import { caseFixture, loanCaseFixture, reunderwriteFixture } from './underwriting.fixtures.js';

/** A base case as a person types it: the plan in US$ millions, the IRR in percent. */
const typed = (overrides: Partial<CaseDraft> = {}): CaseDraft => ({
  ...emptyDraft(),
  caseDate: '2021-06-30',
  plannedExitDate: '2026-06-30',
  exitMultiple: '11',
  grossMoic: '2.5',
  grossIrrPct: '20',
  rows: [
    { periodEnd: '2021-06-30', revenue: '200', ebitda: '40', netDebt: '150' },
    { periodEnd: '', revenue: '400', ebitda: '80', netDebt: '100' },
  ],
  sourceNote: 'Sponsor model, held in the deal folder',
  ...overrides,
});

const errorsOf = (draft: CaseDraft, needsReason = false): Readonly<Record<string, string>> => {
  const checked = bodyOf(draft, { needsReason });
  if (checked.ok) throw new Error('expected the entry to be refused');
  return checked.errors;
};

/** A loan's base case as a person types it: the yield, the loss rate and the IRR in percent. */
const typedLoan = (overrides: Partial<CaseDraft> = {}): CaseDraft => ({
  ...emptyDraft(),
  caseDate: '2021-06-30',
  plannedExitDate: '2026-06-30',
  grossMoic: '1.5',
  grossIrrPct: '10',
  underwrittenYieldPct: '11.5',
  annualLossRatePct: '1.5',
  sourceNote: 'Underwriting model of the loan, held in the deal folder',
  ...overrides,
});
const loanErrors = (draft: CaseDraft): Readonly<Record<string, string>> => {
  const checked = bodyOf(draft, { needsReason: false, form: 'credit' });
  if (checked.ok) throw new Error('expected the entry to be refused');
  return checked.errors;
};

describe('base case form: what stands beside its fields', () => {
  it('never calls a list of documents empty while it is loading or after it failed', () => {
    expect(documentHint('loading')).toBe("Loading the position's documents.");
    expect(documentHint('failed')).toBe(
      "The position's documents could not load. Say where the model is held, or open the form again later.",
    );
    expect(documentHint('empty')).toBe(
      'No document is filed for this position; say where the model is held.',
    );
    expect(documentHint('listed')).toBe('A document of this position that holds the figures.');
  });

  it('names a plan point by its row and figure, as the form does, and leaves other paths alone', () => {
    expect(planFieldLabel('points.0.revenueLtm')).toBe('Plan date 1, revenue');
    expect(planFieldLabel('points.2.ebitdaLtm')).toBe('Plan date 3, EBITDA');
    expect(planFieldLabel('points.1.netDebt')).toBe('Plan date 2, net debt');
    expect(planFieldLabel('points.4.periodEnd')).toBe('Plan date 5, date');
    expect(planFieldLabel('points.1')).toBe('Plan date 2');
    expect(planFieldLabel('points')).toBeNull();
    expect(planFieldLabel('exitMultiple')).toBeNull();
    expect(planFieldLabel('points.0.unknown')).toBe('Plan date 1');
  });
});

describe("base case form: a loan's case", () => {
  it('sends the yield and the loss rate as rates, exactly, and neither an exit multiple nor a plan', () => {
    const checked = bodyOf(typedLoan(), { needsReason: false, form: 'credit' });
    expect(checked).toEqual({
      ok: true,
      body: {
        caseDate: '2021-06-30',
        plannedExitDate: '2026-06-30',
        grossMoic: '1.5',
        grossIrr: '0.1',
        underwrittenYield: '0.115',
        annualLossRate: '0.015',
        sourceNote: 'Underwriting model of the loan, held in the deal folder',
      },
    });
    if (checked.ok) {
      expect(underwritingCaseBody.safeParse(checked.body).success).toBe(true);
      // The contract's own rule for the form finds nothing missing and nothing out of place.
      expect(
        underwritingBodyIssues('credit', checked.body, { revenueMin: '1', revenueMax: '2' }),
      ).toEqual([]);
    }
    // Whatever the rows of the form hold, a loan sends no plan and they refuse nothing.
    const withRows = bodyOf(
      typedLoan({
        exitMultiple: 'eleven',
        rows: [{ periodEnd: 'soon', revenue: 'x', ebitda: '', netDebt: '' }],
      }),
      { needsReason: false, form: 'credit' },
    );
    if (!withRows.ok) throw new Error(JSON.stringify(withRows.errors));
    expect(withRows.body).not.toHaveProperty('points');
    expect(withRows.body).not.toHaveProperty('exitMultiple');
  });

  it('keeps every digit of a rate, and leaves out a loss rate that was not underwritten', () => {
    const checked = bodyOf(
      typedLoan({ underwrittenYieldPct: '9.123456', annualLossRatePct: '', grossIrrPct: '8.75' }),
      { needsReason: true, form: 'credit' },
    );
    expect(checked.ok).toBe(false);
    const revised = bodyOf(
      typedLoan({
        underwrittenYieldPct: '9.123456',
        annualLossRatePct: '',
        grossIrrPct: '8.75',
        revisionReason: 'Repriced at the amendment',
      }),
      { needsReason: true, form: 'credit' },
    );
    if (!revised.ok) throw new Error(JSON.stringify(revised.errors));
    expect(revised.body.underwrittenYield).toBe('0.09123456');
    expect(revised.body.grossIrr).toBe('0.0875');
    expect(revised.body).not.toHaveProperty('annualLossRate');
    expect(revised.body.revisionReason).toBe('Repriced at the amendment');
    // A loss of nothing is a rate, and it is sent.
    const none = bodyOf(typedLoan({ annualLossRatePct: '0' }), {
      needsReason: false,
      form: 'credit',
    });
    if (!none.ok) throw new Error(JSON.stringify(none.errors));
    expect(none.body.annualLossRate).toBe('0');
  });

  it('names what is wrong with a loan in its own words, field by field', () => {
    expect(loanErrors(typedLoan({ plannedExitDate: '' }))).toEqual({
      plannedExitDate: 'Give the expected repayment date.',
    });
    expect(loanErrors(typedLoan({ plannedExitDate: '2021-06-30' }))).toEqual({
      plannedExitDate: 'The expected repayment is after the case date.',
    });
    expect(loanErrors(typedLoan({ underwrittenYieldPct: '' })).underwrittenYield).toMatch(
      /^Give the underwritten yield in percent, above -100\./,
    );
    expect(
      Object.keys(
        loanErrors(typedLoan({ underwrittenYieldPct: 'eleven', annualLossRatePct: '-1' })),
      ),
    ).toEqual(['underwrittenYield', 'annualLossRate']);
    for (const lossRate of ['100.5', '1,5', '-0.5'])
      expect(
        loanErrors(typedLoan({ annualLossRatePct: lossRate })).annualLossRate,
        lossRate,
      ).toMatch(/^Give the loss rate in percent a year, between 0 and 100, or leave it empty\./);
    expect(loanErrors(typedLoan({ underwrittenYieldPct: '-100' }))).toHaveProperty(
      'underwrittenYield',
    );
    // The equity form's own fields are not asked of a loan.
    expect(loanErrors(typedLoan({ grossMoic: '' }))).not.toHaveProperty('exitMultiple');
    expect(loanErrors(typedLoan({ grossMoic: '' }))).not.toHaveProperty('rows');
    // And an equity case is still asked for its multiple.
    expect(Object.keys(errorsOf(typedLoan()))).toEqual(['exitMultiple']);
  });

  it('fills the form from a loan on record, the rates as the percent a person types', () => {
    const draft = draftOf(loanCaseFixture(), { keepReason: false });
    expect(draft).toMatchObject({
      caseDate: '2021-06-30',
      plannedExitDate: '2026-06-30',
      exitMultiple: '',
      grossMoic: '1.5',
      grossIrrPct: '10',
      underwrittenYieldPct: '11.5',
      annualLossRatePct: '1.5',
    });
    const back = bodyOf(draft, { needsReason: false, form: 'credit' });
    if (!back.ok) throw new Error(JSON.stringify(back.errors));
    expect(back.body).toMatchObject({
      grossMoic: '1.5',
      grossIrr: '0.1',
      underwrittenYield: '0.115',
      annualLossRate: '0.015',
    });
    // A loan with no loss rate on record opens with the field empty, never a zero.
    expect(
      draftOf(loanCaseFixture({ annualLossRate: null }), { keepReason: false }).annualLossRatePct,
    ).toBe('');
  });
});

describe('base case form: what is typed becomes what the API takes', () => {
  it('turns millions into dollars and percent into a rate, exactly, and dates the last row the planned exit', () => {
    const checked = bodyOf(typed(), { needsReason: false });
    expect(checked).toEqual({
      ok: true,
      body: {
        caseDate: '2021-06-30',
        plannedExitDate: '2026-06-30',
        exitMultiple: '11',
        grossMoic: '2.5',
        grossIrr: '0.2',
        points: [
          {
            periodEnd: '2021-06-30',
            revenueLtm: '200000000.00',
            ebitdaLtm: '40000000.00',
            netDebt: '150000000.00',
          },
          {
            periodEnd: '2026-06-30',
            revenueLtm: '400000000.00',
            ebitdaLtm: '80000000.00',
            netDebt: '100000000.00',
          },
        ],
        sourceNote: 'Sponsor model, held in the deal folder',
      },
    });
    // What is sent is what the contract takes.
    if (checked.ok) expect(underwritingCaseBody.safeParse(checked.body).success).toBe(true);
  });

  it('sends the currency of the figures only where it is another than the one of the investment', () => {
    const sent = (figures: string, position: string): Record<string, unknown> => {
      const checked = bodyOf(typed(), { needsReason: false, currency: { figures, position } });
      if (!checked.ok) throw new Error(JSON.stringify(checked.errors));
      expect(underwritingCaseBody.safeParse(checked.body).success).toBe(true);
      return checked.body;
    };
    expect(sent('EUR', 'EUR')).not.toHaveProperty('currency');
    expect(sent('EUR', 'USD')).toMatchObject({ currency: 'EUR' });
    expect(sent('USD', 'EUR')).toMatchObject({ currency: 'USD' });
  });

  it('names the millions a figure is typed in by their currency', () => {
    expect([millionsOf('USD'), millionsOf('EUR')]).toEqual(['US$ millions', 'EUR millions']);
    const wrong = typed({
      rows: [{ periodEnd: '2021-06-30', revenue: 'many', ebitda: '40', netDebt: '150' }],
    });
    const checked = bodyOf(wrong, {
      needsReason: false,
      currency: { figures: 'EUR', position: 'EUR' },
    });
    if (checked.ok) throw new Error('expected the entry to be refused');
    expect(Object.values(checked.errors)).toContain(
      'Use digits with an optional decimal point, in EUR millions.',
    );
  });

  it('keeps every digit: a fraction of a million, a loss, net cash and an empty figure', () => {
    const checked = bodyOf(
      typed({
        grossIrrPct: '-12.345678',
        rows: [
          { periodEnd: '2021-06-30', revenue: '0.12345678', ebitda: '-3.5', netDebt: '' },
          { periodEnd: '2023-12-31', revenue: '', ebitda: '', netDebt: '-8' },
          { periodEnd: '', revenue: '123456789012.5', ebitda: '0', netDebt: '0.01' },
        ],
      }),
      { needsReason: false },
    );
    if (!checked.ok) throw new Error(JSON.stringify(checked.errors));
    expect(checked.body.grossIrr).toBe('-0.12345678');
    expect(checked.body.points).toEqual([
      {
        periodEnd: '2021-06-30',
        revenueLtm: '123456.78',
        ebitdaLtm: '-3500000.00',
        netDebt: null,
      },
      { periodEnd: '2023-12-31', revenueLtm: null, ebitdaLtm: null, netDebt: '-8000000.00' },
      {
        periodEnd: '2026-06-30',
        revenueLtm: '123456789012500000.00',
        ebitdaLtm: '0.00',
        netDebt: '10000.00',
      },
    ]);
  });

  it('carries the source document with its place, the note and the reason of a revision', () => {
    const checked = bodyOf(
      typed({
        sourceDocumentId: '00000000-0000-4000-8000-00000000d101',
        sourcePage: '12',
        sourceLocator: ' Base case!B14 ',
        sourceNote: '',
        note: ' From the 2023 model ',
        revisionReason: ' The exit multiple was mistyped ',
      }),
      { needsReason: true },
    );
    if (!checked.ok) throw new Error(JSON.stringify(checked.errors));
    expect(checked.body).toMatchObject({
      sourceDocumentId: '00000000-0000-4000-8000-00000000d101',
      sourcePage: 12,
      sourceLocator: 'Base case!B14',
      note: 'From the 2023 model',
      revisionReason: 'The exit multiple was mistyped',
    });
    expect(checked.body).not.toHaveProperty('sourceNote');
    // A first version has no reason to give, whatever was typed.
    const first = bodyOf(typed({ revisionReason: 'left over' }), { needsReason: false });
    if (!first.ok) throw new Error('refused');
    expect(first.body).not.toHaveProperty('revisionReason');
  });

  it('says what is wrong field by field, before anything is sent', () => {
    expect(errorsOf(emptyDraft())).toEqual({
      caseDate: 'Give the date of the base case.',
      plannedExitDate: 'Give the planned exit date.',
      exitMultiple:
        'Give the exit multiple, above zero. Use digits with an optional decimal point.',
      grossMoic:
        'Give the underwritten gross MOIC, above zero. Use digits with an optional decimal point.',
      grossIrr:
        'Give the underwritten gross IRR in percent, above -100. Use digits with an optional decimal point.',
    });
    expect(errorsOf(typed({ plannedExitDate: '2021-06-30' })).plannedExitDate).toBe(
      'The planned exit is after the case date.',
    );
    for (const exitMultiple of ['0', '0.0', '-1', '11x', '1,5', '1234567'])
      expect(errorsOf(typed({ exitMultiple })).exitMultiple, exitMultiple).toBeDefined();
    for (const grossIrrPct of ['-100', 'twenty', '20%', '1.1234567'])
      expect(errorsOf(typed({ grossIrrPct })).grossIrr, grossIrrPct).toBeDefined();
    // Plan dates in order, every one before the planned exit.
    const rows = (dates: string[]): CaseDraft =>
      typed({
        rows: [...dates, ''].map((periodEnd) => ({
          periodEnd,
          revenue: '1',
          ebitda: '',
          netDebt: '',
        })),
      });
    expect(errorsOf(rows(['2022-12-31', '2022-06-30']))).toEqual({
      'rows.1.periodEnd': 'Plan dates are in order, each later than the one before.',
    });
    expect(errorsOf(rows(['2022-12-31', '2026-06-30']))).toEqual({
      'rows.2.periodEnd': 'Every plan date is before the planned exit.',
    });
    // Also where the row of the exit is empty: the figures of that day belong in it.
    const [atExit] = rows(['2026-06-30']).rows;
    expect(errorsOf(typed({ rows: [atExit!, ...emptyDraft().rows.slice(1)] }))).toEqual({
      'rows.1.periodEnd': 'Every plan date is before the planned exit.',
    });
    // A date without a figure, and a figure without a date.
    const [first, exit] = typed().rows;
    expect(
      errorsOf(typed({ rows: [{ ...emptyDraft().rows[0]!, periodEnd: '2022-12-31' }, exit!] })),
    ).toEqual({ 'rows.0.figures': 'Give at least one of revenue, EBITDA and net debt.' });
    expect(errorsOf(typed({ rows: [{ ...first!, periodEnd: '' }, exit!] }))).toEqual({
      'rows.0.periodEnd': 'Give the plan date.',
    });
    // A figure that is no amount is named, never guessed: a thousands separator, a unit.
    const amounts = errorsOf(
      typed({
        rows: [
          { periodEnd: '2021-06-30', revenue: '200,5', ebitda: '$40', netDebt: '150M' },
          { periodEnd: '', revenue: '1.123456789', ebitda: '80', netDebt: '100' },
        ],
      }),
    );
    expect(Object.keys(amounts)).toEqual([
      'rows.0.revenue',
      'rows.0.ebitda',
      'rows.0.netDebt',
      'rows.1.revenue',
    ]);
    expect(amounts['rows.0.revenue']).toBe(
      'Use digits with an optional decimal point, in US$ millions.',
    );
    // The source, and the reason of a revision.
    expect(errorsOf(typed({ sourcePage: '12' })).sourceDocument).toBe(
      'A page or a sheet and cell goes with a source document.',
    );
    expect(
      errorsOf(typed({ sourceDocumentId: '00000000-0000-4000-8000-00000000d101', sourcePage: '0' }))
        .sourcePage,
    ).toBe('Give the page as a whole number.');
    expect(errorsOf(typed({ sourceNote: 'x' })).sourceNote).toBe(
      'Say where the model is held in a few words.',
    );
    expect(errorsOf(typed(), true)).toEqual({
      revisionReason: 'Say why the base case is revised.',
    });
    // What only the contract finds is named by its field, in one sentence.
    expect(errorsOf(typed({ sourceDocumentId: 'not-an-id' })).form).toMatch(/^Source document: /);
  });

  it('sends the plan it is given, which may stop before the exit or not be there', () => {
    const pointsOf = (rows: CaseDraft['rows']): unknown => {
      const checked = bodyOf(typed({ rows }), { needsReason: false });
      if (!checked.ok) throw new Error(JSON.stringify(checked.errors));
      return checked.body.points?.map(({ periodEnd }) => periodEnd);
    };
    const [first, exit] = typed().rows;
    const [empty] = emptyDraft().rows;
    expect(pointsOf(emptyDraft().rows)).toEqual([]);
    expect(pointsOf([empty!])).toEqual([]);
    expect(pointsOf([empty!, exit!])).toEqual(['2026-06-30']);
    expect(pointsOf([first!, empty!])).toEqual(['2021-06-30']);
    // An empty row between two dates is left out, and leaves the form with what was typed.
    const rows = [first!, empty!, { ...exit!, periodEnd: '2024-12-31' }, empty!];
    expect(pointsOf(rows)).toEqual(['2021-06-30', '2024-12-31']);
    expect(filledRows(rows).map(({ periodEnd }) => periodEnd)).toEqual([
      '2021-06-30',
      '2024-12-31',
      '',
    ]);
    expect(filledRows(emptyDraft().rows)).toEqual([empty]);
  });

  it('opens a plan that stops before the exit with the row of the exit empty', () => {
    const rowsOf = (points: UnderwritingCaseVersion['points']): string[] =>
      draftOf(caseFixture({ points }), { keepReason: false }).rows.map(
        (row) => `${row.periodEnd}|${row.ebitda}`,
      );
    const point = (periodEnd: string): UnderwritingCaseVersion['points'][number] => ({
      periodEnd,
      revenueLtm: null,
      ebitdaLtm: '44000000.00',
      netDebt: null,
    });
    expect(rowsOf([])).toEqual(['|', '|']);
    expect(rowsOf([point('2026-06-30')])).toEqual(['|', '2026-06-30|44']);
    expect(rowsOf([point('2024-12-31'), point('2025-12-31')])).toEqual([
      '2024-12-31|44',
      '2025-12-31|44',
      '|',
    ]);
    // What the form was filled with goes back as the same plan, never dated the exit.
    const stops = caseFixture({ points: [point('2024-12-31'), point('2025-12-31')] });
    const back = bodyOf(draftOf(stops, { keepReason: false }), { needsReason: false });
    if (!back.ok) throw new Error(JSON.stringify(back.errors));
    expect(back.body.points).toEqual(stops.points);
  });

  it('says what a plan leaves out and so is not compared', () => {
    const noteOf = (...dates: string[]): string | null =>
      planGapNote('equity', {
        plannedExitDate: '2026-06-30',
        points: dates.map((periodEnd) => ({ periodEnd })),
      });
    expect(noteOf()).toBe(
      'It has no plan dates, so revenue, EBITDA, net debt and value creation are not compared with a plan. The IRR and the MOIC are.',
    );
    expect(noteOf('2024-12-31', '2025-12-31')).toBe(
      'The plan has no figures at the planned exit, so value creation is not compared with it.',
    );
    expect(noteOf('2025-12-31', '2026-06-30')).toBeNull();
    expect(planGapNote('credit', { plannedExitDate: '2026-06-30', points: [] })).toBeNull();
  });

  it('fills the form from a version on record, in the units a person types', () => {
    const draft = draftOf(reunderwriteFixture(), { keepReason: true });
    expect(draft).toEqual({
      caseDate: '2023-03-31',
      plannedExitDate: '2026-06-30',
      exitMultiple: '10',
      grossMoic: '2.2',
      grossIrrPct: '17',
      // An equity case has neither: both fields stay empty.
      underwrittenYieldPct: '',
      annualLossRatePct: '',
      rows: [
        { periodEnd: '2023-03-31', revenue: '300', ebitda: '62', netDebt: '124' },
        { periodEnd: '2026-06-30', revenue: '380', ebitda: '76', netDebt: '104' },
      ],
      sourceDocumentId: '00000000-0000-4000-8000-00000000d101',
      sourcePage: '12',
      sourceLocator: 'Base case!B14',
      sourceNote: '',
      note: '',
      revisionReason: 'Sponsor re-underwrote after the 2022 acquisition',
    });
    // A revision starts from the figures and asks for its own reason.
    expect(draftOf(reunderwriteFixture(), { keepReason: false }).revisionReason).toBe('');
    // What the form was filled with goes back as the same figures.
    const entry = caseFixture();
    const back = bodyOf(draftOf(entry, { keepReason: false }), { needsReason: false });
    if (!back.ok) throw new Error(JSON.stringify(back.errors));
    expect(back.body.points).toEqual(entry.points);
    expect(back.body).toMatchObject({ exitMultiple: '11', grossMoic: '2.5', grossIrr: '0.2' });
    // A missing figure is an empty field, and a fraction of a million keeps its digits.
    const gap = draftOf(
      caseFixture({
        points: [
          { periodEnd: '2021-06-30', revenueLtm: null, ebitdaLtm: '66380000.00', netDebt: null },
          { periodEnd: '2026-06-30', revenueLtm: '1.00', ebitdaLtm: null, netDebt: '-8000000.00' },
        ],
      }),
      { keepReason: false },
    );
    expect(gap.rows).toEqual([
      { periodEnd: '2021-06-30', revenue: '', ebitda: '66.38', netDebt: '' },
      { periodEnd: '2026-06-30', revenue: '0.000001', ebitda: '', netDebt: '-8' },
    ]);
  });

  it('sends the fields of an equity case in the order it always did', () => {
    const checked = bodyOf(typed({ note: 'From the sponsor model' }), { needsReason: true });
    expect(checked.ok).toBe(false);
    const withReason = bodyOf(
      typed({ note: 'From the sponsor model', revisionReason: 'Mistyped multiple' }),
      { needsReason: true, form: 'equity' },
    );
    if (!withReason.ok) throw new Error(JSON.stringify(withReason.errors));
    expect(Object.keys(withReason.body)).toEqual([
      'caseDate',
      'plannedExitDate',
      'exitMultiple',
      'grossMoic',
      'grossIrr',
      'points',
      'note',
      'revisionReason',
      'sourceNote',
    ]);
  });

  it('shows a figure back in full', () => {
    expect(formatDollars('200000000.00')).toBe('$200,000,000.00');
    expect(formatDollars('-8000000')).toBe('-$8,000,000.00');
    expect(formatDollars('123456.78')).toBe('$123,456.78');
    expect(formatDollars('0.5')).toBe('$0.50');
    expect(formatDollars(null)).toBeNull();
    expect(formatRatePct('0.2')).toBe('20%');
    expect(formatRatePct('0.2025')).toBe('20.25%');
    expect(formatRatePct('-0.12345678')).toBe('-12.345678%');
  });
});
