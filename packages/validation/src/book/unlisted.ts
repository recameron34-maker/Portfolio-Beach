import type { BookSheet, BookSheetChoice } from '@pb/contracts';
import { hintOf } from './flow-words.js';
import type { BookField } from './kinds.js';
import { counted, inSentence, listed, upper } from './say.js';
import {
  askedOfList,
  listQuestion,
  questionOfOthers,
  termKey,
  termOf,
  wordsOfList,
} from './terms.js';
import type { Term, TermLists } from './terms.js';
import { isGap } from './values.js';

/*
 * Values a file writes for a coded field and the list on record does not have (decision 0041,
 * D7). None is guessed. Each is asked once for the whole file, under the first sheet that has it,
 * and the answer holds wherever the file writes it. A question's key names the list, so that the
 * page can offer its values (`askedOfList`).
 */

/** How many values of one list are asked by name. What more there is is asked in one question. */
const MOST_BY_NAME = 10;
/** Money without a direction is no record, so its type cannot be left empty. */
const NEEDED = new Set(['flow_type', 'notice_type']);
const LEAVE_EMPTY = /^(?:leave (?:it |them )?)?(?:empty|blank)$|^nothing$/i;

interface Met {
  question: string;
  domain: string;
  label: string;
  /** As the file first writes it. */
  text: string;
  sheets: Set<string>;
  rows: Set<string>;
  /** Where a title says it, of all the rows under it. */
  title: string | null;
}
type Need = BookSheet['needs'][number];

export class Unlisted {
  /** What the person answered, for the reader of a cell. */
  readonly answers: ReadonlyMap<string, Term | null>;
  /** Answers that are no value of the list. */
  private readonly refused = new Map<string, string>();
  private readonly met = new Map<string, Met>();

  constructor(
    private readonly lists: TermLists,
    choices: Iterable<BookSheetChoice>,
  ) {
    const answers = new Map<string, Term | null>();
    for (const { fixed } of choices)
      for (const [question, typed] of Object.entries(fixed ?? {})) {
        const text = typed.trim();
        const domain = askedOfList(question)?.domain;
        if (domain === undefined || !lists.lists.has(domain) || text === '') continue;
        const term = termOf(text, wordsOfList(lists, domain));
        const isLeftEmpty = !NEEDED.has(domain) && (isGap(text) || LEAVE_EMPTY.test(text));
        if (term !== null || isLeftEmpty) answers.set(question, term);
        else this.refused.set(question, text);
      }
    this.answers = answers;
  }

  /** Remembers a value its list does not have: in a row, or where a title says it. */
  meet(
    { domain = '', label }: BookField,
    text: string,
    sheet: string,
    where: number | string,
  ): void {
    const question = listQuestion(domain, text);
    if (question === null || (this.lists.lists.get(domain) ?? []).length === 0) return;
    let met = this.met.get(question);
    if (met === undefined) {
      const line = text.trim().replace(/\s+/g, ' ');
      met = {
        question,
        domain,
        label,
        text: line,
        sheets: new Set(),
        rows: new Set(),
        title: null,
      };
      this.met.set(question, met);
    }
    met.sheets.add(sheet);
    if (typeof where === 'string') met.title ??= where;
    else met.rows.add(`${sheet}|${where}`);
  }

  /** Whether what a row gives for a coded field is asked about. */
  asks(domain: string, sheet: string, row: number): boolean {
    const at = `${sheet}|${row}`;
    return [...this.met.values()].some((one) => one.domain === domain && one.rows.has(at));
  }

  /** Forgets what a row says that is read from another sheet, so that nothing is asked for it. */
  leave(sheet: string, row: number): void {
    for (const [question, met] of this.met) {
      if (!met.rows.delete(`${sheet}|${row}`)) continue;
      if (met.rows.size === 0 && met.title === null) this.met.delete(question);
      else if (![...met.rows].some((at) => at.startsWith(`${sheet}|`)) && met.title === null)
        met.sheets.delete(sheet);
    }
  }

  /** The sheets with their questions: each value once, under the first sheet read that has it. */
  askUnder(sheets: readonly BookSheet[]): BookSheet[] {
    if (this.met.size === 0) return [...sheets];
    const asked = new Map<string, Need[]>();
    const read = sheets.filter(({ use }) => use);
    const ask = (met: readonly Met[], need: Need): void => {
      const first = read.find(({ name }) => met.some((one) => one.sheets.has(name)));
      if (first !== undefined) asked.set(first.name, [...(asked.get(first.name) ?? []), need]);
    };
    for (const domain of new Set([...this.met.values()].map((one) => one.domain))) {
      const all = [...this.met.values()]
        .filter((one) => one.domain === domain)
        .sort((a, b) => b.rows.size - a.rows.size);
      const byName = all.slice(0, all.length === MOST_BY_NAME + 1 ? all.length : MOST_BY_NAME);
      for (const one of byName) ask([one], this.needOf(one));
      const others = all.slice(byName.length);
      if (others.length > 0) ask(others, this.needOfOthers(domain, others));
    }
    return sheets.map((sheet) => {
      const more = asked.get(sheet.name);
      return more === undefined ? sheet : { ...sheet, needs: [...sheet.needs, ...more] };
    });
  }

  private needOf({ question, domain, label, text, rows, title }: Met): Need {
    const inRows = `${counted(rows.size, 'row')} ${rows.size === 1 ? 'says' : 'say'}`;
    const who = title === null || rows.size > 0 ? inRows : `${upper(title)} says`;
    const say = `${who} "${text}" for the ${inSentence(label)}`;
    const refused = this.refusedWords(question);
    const known = refused === '' ? `${say}, and the list has no such value.` : `${refused}${say}.`;
    const hint = domain === 'flow_type' ? hintOf(termKey(text)) : '';
    return {
      field: question,
      label: `${label} "${text}"`,
      reason: `${[known, hint].filter((part) => part !== '').join(' ')} Which is it: ${this.choicesOf(domain, 'it')}`,
    };
  }

  private needOfOthers(domain: string, others: readonly Met[]): Need {
    const question = questionOfOthers(domain);
    const names = others.map(({ text }) => `"${text}"`);
    const shown = names.length > 3 ? `${names.slice(0, 3).join(', ')} and more` : listed(names);
    const rows = new Set(others.flatMap((one) => [...one.rows])).size;
    return {
      field: question,
      label: `${others[0]?.label ?? ''} of the others`,
      reason: `${this.refusedWords(question)}${others.length} more values are not on the list, in ${counted(rows, 'row')}: ${shown}. Which are they: ${this.choicesOf(domain, 'them')}`,
    };
  }

  private refusedWords(question: string): string {
    const refused = this.refused.get(question);
    return refused === undefined ? '' : `Your answer "${refused}" is not on the list. `;
  }

  private choicesOf(domain: string, what: string): string {
    const labels = (this.lists.lists.get(domain) ?? []).map(({ label }) => label);
    const none = NEEDED.has(domain) ? '' : ` Say "none" to leave ${what} empty.`;
    return `${listed(labels, 'or')}?${none}`;
  }
}
