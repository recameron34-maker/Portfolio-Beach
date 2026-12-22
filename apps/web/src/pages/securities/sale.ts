import type { CapitalStructure, SecurityHolding } from '@pb/contracts';
import {
  formatDate,
  formatMoic,
  formatMoneyM,
  formatPerShare,
  joinList,
  MISSING,
} from '../../lib/format.js';
import { fieldOfTerm, gapWords, isNote } from './terms.js';

/*
 * What a sale of the company brings, in words and as a line (docs/04, decision 0041 D21; the
 * waterfall is rule 15.7 of docs/08 and the line rule 15.8). Every figure is the API's: a number
 * here only places a point on the chart.
 */

type Classes = readonly SecurityHolding[];
type Point = CapitalStructure['curve']['points'][number];
type Change = Point['changes'][number];

const nameOf = (classes: Classes, id: string | null): string =>
  classes.find((cls) => cls.classId === id)?.shortName ?? 'A class no longer on record';

/* ---- Who is paid what ---- */

export interface SaleRow {
  classId: string;
  name: string;
  /** What the class does at this value, where that is more than being paid. */
  note?: string;
  first: string;
  rest: string;
  payout: string;
  each: string;
  ours: string;
}

/** Each class at the value of the sale; none while the sale cannot be worked out. */
export function saleRows({ sale }: CapitalStructure, classes: Classes): SaleRow[] {
  return (sale.waterfall?.classes ?? []).map((row) => ({
    classId: row.classId,
    name: nameOf(classes, row.classId),
    ...(row.converted ? { note: 'Converts into common' } : {}),
    first: formatMoneyM(row.claimPaid),
    rest: formatMoneyM(row.shared),
    payout: formatMoneyM(row.payout),
    each: formatPerShare(row.perUnit),
    ours: formatMoneyM(row.ourPayout),
  }));
}

const NO_MULTIPLE = {
  no_cost: 'Our shares cost nothing',
  cost_not_recorded: 'What our shares cost is not on record',
  no_vehicle_share: 'Our share of the vehicle that holds them is not on record',
} as const;

/** What we receive over what we paid, or why it is not known. */
export function multipleOf({
  multiple,
  multipleReason,
}: Pick<CapitalStructure['sale'], 'multiple' | 'multipleReason'>): { value: string; hint: string } {
  return multiple !== null || multipleReason === null
    ? { value: formatMoic(multiple), hint: 'What we receive over what we paid' }
    : { value: MISSING, hint: NO_MULTIPLE[multipleReason] };
}

/** Where the equity value a look starts at comes from; null for one a person gave. */
export function startWords({ sale, reported, mark }: CapitalStructure): string | null {
  if (sale.from === 'asked') return null;
  if (sale.from === 'reported')
    return `It starts at the equity value of the quarter ended ${formatDate(reported.periodEnd)}: enterprise value ${formatMoneyM(reported.ev)} less net debt ${formatMoneyM(reported.netDebt)}.`;
  if (sale.from === 'mark')
    return `It starts at the equity value at which our shares are worth the ${formatMoneyM(mark.mark)} they are valued at as of ${formatDate(mark.periodEnd)}.`;
  return 'No quarter and no value of this position is on record to start from: type an equity value.';
}

/* ---- Where the split changes ---- */

function changeWords(
  { code, classId, rank }: Change,
  { price }: Point,
  { stack }: CapitalStructure,
  classes: Classes,
): string | null {
  const name = nameOf(classes, classId);
  const here = `a share of common is paid ${formatPerShare(price)} here`;
  switch (code) {
    case 'rank_whole': {
      const paid = stack.filter((cls) => cls.role === 'claim' && cls.rank === rank);
      const names = joinList(paid.map((cls) => nameOf(classes, cls.classId)));
      const areNotes = paid.every((one) =>
        classes.some((cls) => cls.classId === one.classId && isNote(cls)),
      );
      return `${names} ${paid.length === 1 ? 'is' : 'are'} ${areNotes ? 'repaid' : 'paid'} in full.`;
    }
    case 'residual_starts': {
      const rest = stack.filter((cls) => cls.role === 'residual');
      return `${joinList(rest.map((cls) => nameOf(classes, cls.classId)))} ${rest.length === 1 ? 'starts' : 'start'} to be paid.`;
    }
    case 'takes_above':
      return `${name} starts to gain: ${here}.`;
    case 'cap_reached':
      return `${name} reaches its cap.`;
    case 'converts_above':
      return `${name} converts into common: above this it receives more that way. A${here.slice(1)}.`;
    case 'start':
    case 'end':
      return null;
  }
}

export interface ChangeRow {
  value: string;
  words: string;
  ours: string;
}

/** The equity values at which the split changes, each with what changes and what we receive there. */
export function changeRows(answer: CapitalStructure, classes: Classes): ChangeRow[] {
  return answer.curve.points.flatMap((point) => {
    const words = point.changes
      .map((change) => changeWords(change, point, answer, classes))
      .filter((said) => said !== null);
    return words.length === 0
      ? []
      : [
          {
            value: formatMoneyM(point.value),
            words: words.join(' '),
            ours: formatMoneyM(point.ourPayout),
          },
        ];
  });
}

/* ---- The line ---- */

export interface PayoffLine {
  x: string[];
  at: number[];
  values: (number | null)[];
  /** The point that is the sale looked at; null when it has no figure. */
  sale: number | null;
}

/**
 * What we receive against the equity value: the points where the line bends, and the sale itself.
 * Null when that is one point or none, which draws no line.
 */
export function payoffLine({ curve, sale }: CapitalStructure): PayoffLine | null {
  const points = curve.points.map(({ value, ourPayout }) => ({ value, ourPayout }));
  const asked = sale.value;
  const answered = asked !== null && sale.waterfall !== null && sale.waterfall.reason === null;
  if (answered && !points.some((point) => Number(point.value) === Number(asked)))
    points.push({ value: asked, ourPayout: sale.waterfall?.ourPayout ?? null });
  if (points.length < 2) return null;
  points.sort((a, b) => Number(a.value) - Number(b.value));
  const found = points.findIndex((point) => Number(point.value) === Number(asked));
  return {
    x: points.map((point) => formatMoneyM(point.value)),
    at: points.map((point) => Number(point.value)),
    values: points.map(({ ourPayout }) => (ourPayout === null ? null : Number(ourPayout))),
    sale: answered ? found : null,
  };
}

/* ---- What is missing ---- */

/** A class whose record a sale needs more of: what, and the form and the field that take it. */
export interface ClassNeed {
  classId: string;
  name: string;
  gaps: string;
  versionId: string;
  beginAt: string;
}

/** What a sale lacks, class by class, in the order the classes stand. */
export function needsOf(answer: CapitalStructure, classes: Classes): ClassNeed[] {
  return classes.flatMap((cls) => {
    const uncounted = answer.company.withoutCount.includes(cls.classId);
    const terms = answer.missing
      .filter(({ record, key }) => record === 'class' && key === cls.classId)
      .flatMap((row) => row.terms.map((term) => fieldOfTerm(term, cls)))
      .filter((field) => field !== undefined);
    const fields = [...new Set([...(uncounted ? ['sharesOutstanding'] : []), ...terms])];
    const [beginAt] = fields;
    if (beginAt === undefined) return [];
    return [
      {
        classId: cls.classId,
        name: cls.shortName,
        gaps: joinList(fields.map(gapWords)),
        // A term holds from the day it is stated on, so a missing one is given where the terms
        // start; a count is of its own day.
        versionId: terms.length > 0 ? cls.firstVersionId : (cls.versionId ?? cls.firstVersionId),
        beginAt,
      },
    ];
  });
}

/** What stops a sale that no form of a class mends, in words; null when nothing of the kind does. */
export function stopsSale(answer: CapitalStructure, classes: Classes): string | null {
  if (answer.reason === 'instrument_not_modeled') {
    const names = answer.notModeled.map((id) => nameOf(classes, id));
    return `${names.length === 0 ? 'A class on record' : joinList(names)} ${names.length > 1 ? 'have' : 'has'} terms of a kind a sale is not worked out for, so nobody can say here what is left for the others.`;
  }
  return answer.reason === 'no_residual_holder'
    ? 'No class of common with shares outstanding is on record, so what is left after the others has nobody to go to.'
    : null;
}

export interface ChangingRight {
  id: string;
  name: string;
  summary: string;
  /** Whether a person said that it changes who is paid what, or nobody said either way. */
  isSaid: boolean;
}

/** The rights that change who is paid what, or of which nobody has said, with their class. */
export const rightsWords = (ids: readonly string[], classes: Classes): ChangingRight[] =>
  classes.flatMap((cls) =>
    cls.rights
      .filter(({ id }) => ids.includes(id))
      .map(({ id, summary, affectsWaterfall }) => ({
        id,
        name: cls.shortName,
        summary,
        isSaid: affectsWaterfall === true,
      })),
  );
