import { D } from '@pb/calc';
import { underwritingCaseBody } from '@pb/contracts';
import type { UnderwritingCaseBody, UnderwritingCaseVersion } from '@pb/contracts';
import { fieldLabel } from '../../app/mutations.js';
import { groupThousands } from '../../lib/format.js';

/*
 * The form a base case is recorded with, as pure rules: what the deal team types (plan figures in
 * US$ millions, the IRR and a loan's yield and loss rate in percent), the body the API takes
 * (dollars, a rate as a decimal), and what is wrong with an entry, field by field. Every
 * conversion is exact decimal arithmetic on the text typed: nothing is rounded and nothing is
 * guessed, and the review step shows each figure back in full before anything is sent.
 */

/** What a position's base case holds: a plan and exit terms, or a loan's yield and loss rate. */
export type CaseForm = UnderwritingCaseVersion['form'];

/** One plan date as typed: the twelve months ending on it, in US$ millions. */
export interface PlanRowDraft {
  periodEnd: string;
  revenue: string;
  ebitda: string;
  netDebt: string;
}

/**
 * A base case as typed. The last plan row is the planned exit: its date is the planned exit
 * date, never typed a second time, so the two cannot disagree. Its figures may stay empty, and so
 * may the whole plan: what the sponsor did not give is a gap, not an entry to ask for (docs/18
 * section 13). A loan has no exit multiple and no plan rows; an equity case has no yield and no
 * loss rate. What the other form holds is left as it is and never sent.
 */
export interface CaseDraft {
  caseDate: string;
  /** The planned exit; for a loan, the expected repayment. */
  plannedExitDate: string;
  exitMultiple: string;
  grossMoic: string;
  /** In percent: 20 is 20%. */
  grossIrrPct: string;
  /** A loan only, in percent: 11.5 is 11.5%. */
  underwrittenYieldPct: string;
  /** A loan only, in percent a year; may be left empty. */
  annualLossRatePct: string;
  rows: PlanRowDraft[];
  sourceDocumentId: string;
  sourcePage: string;
  sourceLocator: string;
  sourceNote: string;
  note: string;
  revisionReason: string;
}

const EMPTY_ROW: PlanRowDraft = { periodEnd: '', revenue: '', ebitda: '', netDebt: '' };

/**
 * The plan rows without those nothing was typed in; the planned exit stays, last. A row of the form
 * is then a point of the body, so a refusal that names a point names the row it was typed in.
 */
export const filledRows = (rows: readonly PlanRowDraft[]): PlanRowDraft[] =>
  rows.filter(
    ({ periodEnd, revenue, ebitda, netDebt }, i) =>
      i === rows.length - 1 || `${periodEnd}${revenue}${ebitda}${netDebt}`.trim() !== '',
  );

/** A new case: nothing typed, a row for a plan date and the row of the planned exit. */
export function emptyDraft(): CaseDraft {
  return {
    caseDate: '',
    plannedExitDate: '',
    exitMultiple: '',
    grossMoic: '',
    grossIrrPct: '',
    underwrittenYieldPct: '',
    annualLossRatePct: '',
    rows: [{ ...EMPTY_ROW }, { ...EMPTY_ROW }],
    sourceDocumentId: '',
    sourcePage: '',
    sourceLocator: '',
    sourceNote: '',
    note: '',
    revisionReason: '',
  };
}

/** An amount as the millions a person types: "200000000.00" is "200". Exact; null is an empty field. */
const inMillions = (amount: string | null): string =>
  amount === null ? '' : D(amount).div(1_000_000).toFixed();

/** A stored figure without the zeros its column pads it with: "11.000000" is "11". */
const plain = (value: string | null): string => (value === null ? '' : D(value).toFixed());

/** A stored rate as the percent a person types: "0.11500000" is "11.5". Exact; null is an empty field. */
const percentOf = (rate: string | null): string =>
  rate === null ? '' : D(rate).times(100).toFixed();

/**
 * The form filled from a version on record: a Draft being edited, or the case a revision starts
 * from. A revision keeps the figures and the source and asks for its own reason. The last row is the
 * planned exit, and only a plan date on that day fills it.
 */
export function draftOf(
  version: UnderwritingCaseVersion,
  options: { keepReason: boolean },
): CaseDraft {
  const rows = version.points.map((p) => ({
    periodEnd: p.periodEnd,
    revenue: inMillions(p.revenueLtm),
    ebitda: inMillions(p.ebitdaLtm),
    netDebt: inMillions(p.netDebt),
  }));
  if (rows.at(-1)?.periodEnd !== version.plannedExitDate) rows.push({ ...EMPTY_ROW });
  if (rows.length < 2) rows.unshift({ ...EMPTY_ROW });
  return {
    caseDate: version.caseDate,
    plannedExitDate: version.plannedExitDate,
    exitMultiple: plain(version.exitMultiple),
    grossMoic: plain(version.grossMoic),
    grossIrrPct: percentOf(version.grossIrr),
    underwrittenYieldPct: percentOf(version.underwrittenYield),
    annualLossRatePct: percentOf(version.annualLossRate),
    rows,
    sourceDocumentId: version.source.document?.id ?? '',
    sourcePage: version.source.page === null ? '' : String(version.source.page),
    sourceLocator: version.source.locator ?? '',
    sourceNote: version.source.note ?? '',
    note: version.note ?? '',
    revisionReason: options.keepReason ? (version.revisionReason ?? '') : '',
  };
}

/** What is wrong with an entry, by field: "caseDate", "rows.0.revenue", "rows" for the plan as a whole. */
export type DraftErrors = Readonly<Record<string, string>>;

/** A date as a date field gives it. */
export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
/** US$ millions: up to eight decimals, so the amount in dollars has no more than two. */
const MILLIONS = /^-?\d{1,12}(\.\d{1,8})?$/;
/** A multiple as the API keeps it. */
const MULTIPLE = /^\d{1,6}(\.\d{1,6})?$/;
/** A percent with up to six decimals, so the rate has no more than eight. */
const PERCENT = /^-?\d{1,6}(\.\d{1,6})?$/;

/** How the form names the millions it takes: those of the currency the case is kept in. */
export const millionsOf = (currency: string): string =>
  currency === 'USD' ? 'US$ millions' : `${currency} millions`;
const amountWords = (currency: string): string =>
  `Use digits with an optional decimal point, in ${millionsOf(currency)}.`;
const NUMBER_WORDS = 'Use digits with an optional decimal point.';

/** The millions typed as dollars with two decimals, exactly; null for an empty field. */
function dollarsOf(text: string): string | null | undefined {
  const typed = text.trim();
  if (typed === '') return null;
  if (!MILLIONS.test(typed)) return undefined;
  return D(typed).times(1_000_000).toFixed(2);
}

/**
 * The body the API takes for what was typed, or what is wrong with it field by field. The checks
 * are the ones a person can act on before sending (a missing date, a figure that is no number,
 * plan dates out of order); the contract's own schema then reads the body, so nothing the API
 * would refuse at its boundary is sent. What needs the record (a second Draft, the case date
 * against the Confirmed cases, a document of another position) is the API's to refuse. The form
 * is the position's: an equity case sends its exit multiple and its plan, a loan its yield and,
 * when one was underwritten, its loss rate, and neither sends what the other holds.
 */
export function bodyOf(
  draft: CaseDraft,
  options: {
    needsReason: boolean;
    form?: CaseForm;
    /** The currency of the figures, with that of the position: said where the two are not one. */
    currency?: { figures: string; position: string };
  },
): { ok: true; body: UnderwritingCaseBody } | { ok: false; errors: DraftErrors } {
  const loan = options.form === 'credit';
  const { figures: currency, position } = options.currency ?? { figures: 'USD', position: 'USD' };
  const errors: Record<string, string> = {};
  const caseDate = draft.caseDate.trim();
  const plannedExitDate = draft.plannedExitDate.trim();
  if (!ISO_DATE.test(caseDate)) errors.caseDate = 'Give the date of the base case.';
  if (!ISO_DATE.test(plannedExitDate))
    errors.plannedExitDate = loan
      ? 'Give the expected repayment date.'
      : 'Give the planned exit date.';
  else if (ISO_DATE.test(caseDate) && plannedExitDate <= caseDate)
    errors.plannedExitDate = loan
      ? 'The expected repayment is after the case date.'
      : 'The planned exit is after the case date.';

  const exitMultiple = draft.exitMultiple.trim();
  if (!loan && (!MULTIPLE.test(exitMultiple) || !/[1-9]/.test(exitMultiple)))
    errors.exitMultiple = `Give the exit multiple, above zero. ${NUMBER_WORDS}`;
  const underwrittenYield = draft.underwrittenYieldPct.trim();
  const annualLossRate = draft.annualLossRatePct.trim();
  if (loan) {
    if (!PERCENT.test(underwrittenYield) || !D(underwrittenYield).gt(-100))
      errors.underwrittenYield = `Give the underwritten yield in percent, above -100. ${NUMBER_WORDS}`;
    if (
      annualLossRate !== '' &&
      (!PERCENT.test(annualLossRate) || D(annualLossRate).isNegative() || D(annualLossRate).gt(100))
    )
      errors.annualLossRate = `Give the loss rate in percent a year, between 0 and 100, or leave it empty. ${NUMBER_WORDS}`;
  }
  const grossMoic = draft.grossMoic.trim();
  if (!MULTIPLE.test(grossMoic) || !/[1-9]/.test(grossMoic))
    errors.grossMoic = `Give the underwritten gross MOIC, above zero. ${NUMBER_WORDS}`;
  const irr = draft.grossIrrPct.trim();
  const irrOk = PERCENT.test(irr) && D(irr).gt(-100);
  if (!irrOk)
    errors.grossIrr = `Give the underwritten gross IRR in percent, above -100. ${NUMBER_WORDS}`;

  // A loan has no plan: its rows, whatever they hold, are neither checked nor sent.
  const rows = loan ? [] : draft.rows;
  const last = rows.length - 1;
  const points: NonNullable<UnderwritingCaseBody['points']> = [];
  let before: string | null = null;
  rows.forEach((row, i) => {
    // The last row is the planned exit: its date is the one given above.
    const periodEnd = i === last ? plannedExitDate : row.periodEnd.trim();
    const figures = {
      revenue: dollarsOf(row.revenue),
      ebitda: dollarsOf(row.ebitda),
      netDebt: dollarsOf(row.netDebt),
    };
    const { revenue, ebitda, netDebt } = figures;
    const bare = revenue === null && ebitda === null && netDebt === null;
    // A row nothing was typed in says nothing.
    if (bare && periodEnd === '') return;
    const dated = ISO_DATE.test(periodEnd);
    if (!dated && i !== last) errors[`rows.${i}.periodEnd`] = 'Give the plan date.';
    else if (dated && before !== null && periodEnd <= before)
      errors[`rows.${i}.periodEnd`] =
        i === last
          ? 'Every plan date is before the planned exit.'
          : 'Plan dates are in order, each later than the one before.';
    if (dated) before = periodEnd;
    // A plan may stop before the exit: the row of the exit is then empty.
    if (bare && i === last) return;
    for (const key of ['revenue', 'ebitda', 'netDebt'] as const)
      if (figures[key] === undefined) errors[`rows.${i}.${key}`] = amountWords(currency);
    if (bare) errors[`rows.${i}.figures`] = 'Give at least one of revenue, EBITDA and net debt.';
    if (revenue !== undefined && ebitda !== undefined && netDebt !== undefined)
      points.push({ periodEnd, revenueLtm: revenue, ebitdaLtm: ebitda, netDebt });
  });

  const sourceDocumentId = draft.sourceDocumentId.trim();
  const sourcePage = draft.sourcePage.trim();
  const sourceLocator = draft.sourceLocator.trim();
  const sourceNote = draft.sourceNote.trim();
  if (sourcePage !== '' && !/^[1-9]\d{0,4}$/.test(sourcePage))
    errors.sourcePage = 'Give the page as a whole number.';
  if (sourceDocumentId === '' && (sourcePage !== '' || sourceLocator !== ''))
    errors.sourceDocument = 'A page or a sheet and cell goes with a source document.';
  if (sourceNote !== '' && sourceNote.length < 3)
    errors.sourceNote = 'Say where the model is held in a few words.';
  const revisionReason = draft.revisionReason.trim();
  if (options.needsReason && revisionReason.length < 3)
    errors.revisionReason = 'Say why the base case is revised.';
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const note = draft.note.trim();
  const tail = {
    ...(currency === position ? {} : { currency }),
    ...(note === '' ? {} : { note }),
    ...(options.needsReason ? { revisionReason } : {}),
    ...(sourceDocumentId === '' ? {} : { sourceDocumentId }),
    ...(sourceDocumentId === '' || sourcePage === '' ? {} : { sourcePage: Number(sourcePage) }),
    ...(sourceDocumentId === '' || sourceLocator === '' ? {} : { sourceLocator }),
    ...(sourceNote === '' ? {} : { sourceNote }),
  };
  const grossIrr = D(irr).div(100).toFixed();
  const body: UnderwritingCaseBody = loan
    ? {
        caseDate,
        plannedExitDate,
        grossMoic,
        grossIrr,
        underwrittenYield: D(underwrittenYield).div(100).toFixed(),
        ...(annualLossRate === '' ? {} : { annualLossRate: D(annualLossRate).div(100).toFixed() }),
        ...tail,
      }
    : { caseDate, plannedExitDate, exitMultiple, grossMoic, grossIrr, points, ...tail };
  // The contract reads what is about to be sent; whatever it still finds is named by its field.
  const parsed = underwritingCaseBody.safeParse(body);
  if (parsed.success) return { ok: true, body };
  for (const issue of parsed.error.issues) {
    const path = issue.path.map(String).join('.');
    errors.form ??= `${fieldLabel(path) ?? 'The base case'}: ${issue.message}`;
  }
  return { ok: false, errors };
}

/**
 * What stands under the source document field, by what the list of the position's documents
 * did: a list that is still loading or could not load is never called empty.
 */
export function documentHint(list: 'loading' | 'failed' | 'empty' | 'listed'): string {
  if (list === 'loading') return "Loading the position's documents.";
  if (list === 'failed')
    return "The position's documents could not load. Say where the model is held, or open the form again later.";
  return list === 'empty'
    ? 'No document is filed for this position; say where the model is held.'
    : 'A document of this position that holds the figures.';
}

/** The figures of a plan point as the form names them, for a refusal that names one by its path. */
const POINT_FIELDS: Readonly<Record<string, string>> = {
  periodEnd: 'date',
  revenueLtm: 'revenue',
  ebitdaLtm: 'EBITDA',
  netDebt: 'net debt',
};

/**
 * A field of the body in the form's own words, for a refusal the API words by path: the form
 * calls a plan point a plan date ("points.0.revenueLtm" is "Plan date 1, revenue"). Null for
 * every other path, which reads well enough as it is.
 */
export function planFieldLabel(path: string): string | null {
  const match = /^points\.(\d+)(?:\.(\w+))?$/.exec(path);
  if (match === null) return null;
  const row = `Plan date ${Number(match[1]) + 1}`;
  const field = match[2] === undefined ? undefined : POINT_FIELDS[match[2]];
  return field === undefined ? row : `${row}, ${field}`;
}

/**
 * What a plan leaves out and so cannot be compared, as sentences: the whole plan, or the planned
 * exit that value creation is measured to. Null for a plan that reaches its exit, and for a loan.
 */
export function planGapNote(
  form: CaseForm,
  plan: { plannedExitDate: string; points: readonly { periodEnd: string }[] },
): string | null {
  if (form === 'credit') return null;
  if (plan.points.length === 0)
    return 'It has no plan dates, so revenue, EBITDA, net debt and value creation are not compared with a plan. The IRR and the MOIC are.';
  return plan.points.at(-1)?.periodEnd === plan.plannedExitDate
    ? null
    : 'The plan has no figures at the planned exit, so value creation is not compared with it.';
}

/** An amount in dollars in full, with its cents: "200000000.00" is "$200,000,000.00". Exact, from the text. */
export function formatDollars(value: string | null): string | null {
  if (value === null) return null;
  const fixed = D(value).toFixed(2);
  const negative = fixed.startsWith('-');
  const [whole, cents] = (negative ? fixed.slice(1) : fixed).split('.');
  return `${negative ? '-' : ''}$${groupThousands(whole ?? '0')}.${cents ?? '00'}`;
}

/** A rate as the percent a person typed, exactly: "0.2025" is "20.25%". */
export const formatRatePct = (rate: string): string => `${D(rate).times(100).toFixed()}%`;
