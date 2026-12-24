import { termOf, wordsOfList } from './terms.js';
import type { TermLists } from './terms.js';

/*
 * How far a deal is (decision 0041, D51). A deal we look at has the headings of an investment we
 * hold, and a fund we look at those of one we committed to. Nothing is held and nothing committed
 * before a deal is closed, so a list whose rows stand at "IC" or "Diligence" is one of deals.
 */

/** Stages that are said of a deal alone. A task is closed too, a paper signed and a request declined. */
export const OF_DEALS_ALONE: ReadonlySet<string> = new Set([
  'deal_stage.screening',
  'deal_stage.prescreen',
  'deal_stage.diligence',
  'deal_stage.ic',
]);
const CLOSED = 'deal_stage.closed';

/**
 * Whether the words of a column give the stage of each deal, with one at least not closed yet. Only
 * a heading that says "Stage" is sure: under "Status" an investment is "New" and "Signed" too.
 */
export function isInPipeline(
  texts: ReadonlySet<string>,
  lists: TermLists,
  isSure: boolean,
): boolean {
  const words = wordsOfList(lists, 'deal_stage');
  const codes = [...texts].flatMap((text) => termOf(text, words)?.code ?? []);
  const isOpen = (code: string): boolean => (isSure ? code !== CLOSED : OF_DEALS_ALONE.has(code));
  return codes.length * 2 >= texts.size && codes.some(isOpen);
}
