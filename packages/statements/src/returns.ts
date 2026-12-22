import { D, ZERO } from '@pb/calc';
import type { DecimalValue } from '@pb/calc';
import { choose, doubted } from './answers.js';
import type { Candidate } from './answers.js';
import { doubt } from './draft.js';
import type { Draft } from './draft.js';
import type { Fact } from './facts.js';
import { said } from './say.js';
import type { Strip } from './strips.js';
import type { Concept } from './vocabulary.js';

/* The returns a paper states: its IRR and its multiples, which have to agree with one another. */

const MULTIPLES = ['tvpi', 'dpi', 'rvpi'] as const;

/** The returns stated for us, or for the whole fund where the paper is about the fund. */
export function readReturns(strips: readonly Strip[], draft: Draft, ofWhole = false): void {
  const { figures } = draft;
  const candidates = (concept: Concept, kinds: readonly Fact['kind'][]): Candidate[] =>
    strips.flatMap(({ owner, facts }) =>
      owner === 'other'
        ? []
        : facts
            .filter(({ name, kind }) => name.concept === concept && kinds.includes(kind))
            .map((fact) => ({
              fact,
              rank: owner === 'whole' && !ofWhole ? 1 : 0,
              doubt:
                owner === 'whole' && !ofWhole
                  ? 'It is the whole fund\u2019s, and not our own.'
                  : null,
            })),
    );
  const net = choose(candidates('net_irr', ['percent']), 'percent');
  const bare = choose(candidates('irr', ['percent']), 'percent');
  if (net !== null) figures.net_irr = net.figure;
  else if (bare !== null)
    figures.net_irr = doubted(bare.figure, 'The paper does not say whether it is net or gross.');
  const gross = choose(candidates('gross_irr', ['percent']), 'percent');
  if (gross !== null && 'gross_irr' in figures) figures.gross_irr = gross.figure;
  const chosen = MULTIPLES.map((key) => {
    const answer = choose(candidates(key, ['multiple', 'plain']), 'multiple');
    if (answer !== null) figures[key] = answer.figure;
    return answer?.fact ?? null;
  });
  checkMultiples(chosen, draft);
}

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
