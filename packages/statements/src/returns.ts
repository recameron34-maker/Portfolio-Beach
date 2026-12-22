import { D, ZERO } from '@pb/calc';
import type { DecimalValue } from '@pb/calc';
import { choose, doubted } from './answers.js';
import type { Candidate } from './answers.js';
import { doubt } from './draft.js';
import type { Draft } from './draft.js';
import type { Fact } from './facts.js';
import type { Fees } from './headings.js';
import type { ReadFigure } from './reading.js';
import { said } from './say.js';
import { MIXED } from './strips.js';
import type { Strip } from './strips.js';
import type { Concept } from './vocabulary.js';

/* The returns a paper states: its IRR and its multiples, which have to agree with one another. */

const MULTIPLES = ['tvpi', 'dpi', 'rvpi'] as const;

/** The returns stated for us, or for the whole fund where the paper is about the fund. */
export function readReturns(strips: readonly Strip[], draft: Draft, ofWhole = false): void {
  const { figures } = draft;
  const candidates = (
    concept: Concept,
    kinds: readonly Fact['kind'][],
    other: Fees = 'gross',
  ): Candidate[] =>
    strips.flatMap(({ owner, facts, mixed }) =>
      owner === 'other'
        ? []
        : facts
            .filter(({ name, kind }) => name.concept === concept && kinds.includes(kind))
            .filter(({ fees }) => fees !== other)
            .map((fact) => ({
              fact,
              rank: owner === 'whole' && !ofWhole ? 1 : 0,
              doubt:
                owner === 'whole' && !ofWhole
                  ? 'It is the whole fund\u2019s, and not our own.'
                  : mixed
                    ? MIXED
                    : null,
            })),
    );
  // "IRR" under "Net" is the net one, and under "Gross" the gross one.
  const irr = (fees: Fees | null, other?: Fees): Candidate[] =>
    candidates('irr', ['percent'], other).filter(({ fact }) => fact.fees === fees);
  const net = choose([...candidates('net_irr', ['percent']), ...irr('net')], 'percent');
  const bare = choose(irr(null), 'percent');
  if (net !== null) figures.net_irr = net.figure;
  else if (bare !== null)
    figures.net_irr = doubted(bare.figure, 'The paper does not say whether it is net or gross.');
  const gross = choose(
    [...candidates('gross_irr', ['percent'], 'net'), ...irr('gross', 'net')],
    'percent',
  );
  if (gross !== null && 'gross_irr' in figures) figures.gross_irr = gross.figure;
  const chosen = MULTIPLES.map((key) => {
    const answer = choose(
      candidates(key, ['multiple', 'plain']).filter(({ fact }) => isMultiple(fact)),
      'multiple',
    );
    if (answer !== null) figures[key] = answer.figure;
    return answer?.fact ?? null;
  });
  checkMultiples(chosen, draft);
}

/** A hundred times what was paid in and more is an amount that stands under another's name. */
const isMultiple = ({ kind, value }: Fact): boolean =>
  kind === 'multiple' || !/^-?\d{3}/.test(value ?? '');

/** What was paid out and what is left, each over what was paid in, make the whole multiple. */
function checkMultiples([tvpi, dpi, rvpi]: readonly (Fact | null)[], draft: Draft): void {
  if (!tvpi?.value || !dpi?.value || !rvpi?.value) return;
  const [all, paid, left] = [D(tvpi.value), D(dpi.value), D(rvpi.value)];
  const sum = paid.plus(left);
  const off = sum.minus(all).abs();
  const room = [tvpi, dpi, rvpi].reduce(
    (total, { places }) => total.plus(D('0.5').div(D('10').pow(places))),
    ZERO,
  );
  const agrees = off.lte(room);
  const places = Math.max(tvpi.places, dpi.places, rvpi.places);
  const show = (value: DecimalValue): string => said(value, places);
  const verdict = off.isZero()
    ? 'as the paper says'
    : `and the paper says ${show(all)}: ${show(off)} apart${agrees ? ', which rounding explains' : ''}`;
  draft.checks.push({
    name: 'DPI and RVPI make TVPI',
    agrees,
    says: `${show(paid)} + ${show(left)} = ${show(sum)}, ${verdict}.`,
  });
  if (!agrees) doubt(draft, MULTIPLES, 'DPI and RVPI do not add up to TVPI.');
}

/** Half of the last printed place of an answered money figure, in whole units. */
function roomOf({ value, amount }: ReadFigure): DecimalValue {
  const [printed, whole] = [D(value ?? '0').abs(), D(amount ?? '0').abs()];
  const unit = printed.isZero() ? D('1') : whole.div(printed);
  const places = (value ?? '').split('.')[1]?.length ?? 0;
  return unit.div(D('10').pow(places)).div('2');
}

/**
 * The multiples have to be what the amounts make: what was paid out, and what is left, over what
 * was paid in. A figure taken from the wrong column shows here when it shows nowhere else.
 * Answers with the keys of the figures it proves.
 */
export function holdToAmounts(
  keys: { called: string; distributed: string; left: string },
  draft: Draft,
  /** Those whose lines say no time: where a multiple does not come out, they are the ones to doubt. */
  silent: readonly string[] = [],
): string[] {
  const { figures } = draft;
  const [called, distributed, left] = [keys.called, keys.distributed, keys.left].map((key) => {
    const figure = figures[key];
    return figure?.value && figure.amount !== null ? figure : null;
  });
  if (!called?.amount || D(called.amount).isZero()) return [];
  const made = [
    { key: 'dpi', name: 'DPI', from: [distributed], words: 'distributed' },
    { key: 'rvpi', name: 'RVPI', from: [left], words: 'of value left' },
    { key: 'tvpi', name: 'TVPI', from: [distributed, left], words: 'distributed and left' },
  ].flatMap(({ key, name, from, words }) => {
    const printed = figures[key]?.value;
    const parts = from.filter((one) => one !== null && one !== undefined);
    if (!printed || parts.length < from.length) return [];
    const sum = parts.reduce((total, { amount }) => total.plus(D(amount ?? '0')), ZERO);
    const paid = D(called.amount ?? '1');
    const ratio = sum.div(paid);
    const places = printed.split('.')[1]?.length ?? 0;
    const room = D('0.5')
      .div(D('10').pow(places))
      .plus(parts.reduce((total, one) => total.plus(roomOf(one)), ZERO).div(paid))
      .plus(ratio.abs().mul(roomOf(called)).div(paid));
    return [
      {
        key,
        agrees: ratio.minus(D(printed)).abs().lte(room),
        says: `${said(ratio, places)} ${words} for each 1 called, and the paper says ${name} ${printed}`,
        used: [
          key,
          keys.called,
          ...(from.includes(distributed) ? [keys.distributed] : []),
          ...(from.includes(left) ? [keys.left] : []),
        ],
      },
    ];
  });
  const untimed = made
    .filter(({ agrees }) => !agrees)
    .flatMap(({ used }) => used.filter((key) => silent.includes(key)));
  doubt(draft, [...new Set(untimed)], NOT_SINCE);
  const told = made.filter(({ used }) => !used.some((key) => untimed.includes(key)));
  if (told.length === 0) return untimed;
  const odd = told.filter(({ agrees }) => !agrees);
  draft.checks.push({
    name: 'Multiples from the amounts',
    agrees: odd.length === 0,
    says: `${(odd.length === 0 ? told : odd).map(({ says }) => says).join('; ')}.`,
  });
  if (odd.length > 0)
    doubt(
      draft,
      [...new Set(odd.flatMap(({ used }) => used))],
      'The amounts do not make the multiple the paper prints.',
    );
  return [...untimed, ...(odd.length > 0 ? [] : told.flatMap(({ used }) => used))];
}

const NOT_SINCE =
  'The paper does not say whether it is for the period or since inception, and the multiples it prints do not come out with it.';
