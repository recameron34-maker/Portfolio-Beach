import type { PaperKind } from './figures.js';
import { partsOf, titlesOf } from './kind.js';
import type { TitleKind } from './kind.js';
import type { Paper } from './paper.js';
import { readPaper } from './read.js';
import type { PaperReading, ReadFigure } from './reading.js';
import { plainWords } from './words.js';

/*
 * The papers of one file (decision 0041, D10). An administrator sends the statements of a quarter
 * in one PDF, a page or two for each of our accounts, and a manager puts our own statement behind
 * the fund's report. Each is a paper of its own. A page starts another one when it has a title and
 * the figure its kind is about, and says that it is of another investor, fund, company or date
 * than the paper before it; a page that says none of that goes on with it.
 */

export interface PaperOfFile {
  /** Its pages in the file, from 1. */
  pages: number[];
  paper: Paper;
}

/** Whose a paper is, for which date, and whether it says the figure it is about. */
interface Told {
  names: ReadonlyMap<string, string>;
  /** Null for a report that is on no fund and no company. */
  kind: PaperKind | null;
  whole: boolean;
}

/** The figures one of which a paper of a kind has. A report is known as one by its figures alone. */
const ABOUT: Readonly<Partial<Record<PaperKind, readonly string[]>>> = {
  capital_account: ['ending_capital_balance', 'beginning_capital_balance'],
  capital_call: ['amount'],
  distribution: ['amount'],
};

export function papersIn(paper: Paper): PaperOfFile[] {
  const segments = segmentsOf(paper);
  if (segments.length < 2) return [{ pages: from1(paper.pages), paper }];
  const papers: { kind: TitleKind; pages: number[]; told: Told }[] = [];
  for (const { kind, pages } of segments) {
    const told = tell(readPaper(pagesOf(paper, pages)));
    const open = papers.findLast((one) => one.kind === kind);
    if (open === undefined || isAnother(open.told, told)) papers.push({ kind, pages, told });
    else {
      open.pages.push(...pages);
      open.told = {
        kind: open.told.kind ?? told.kind,
        names: new Map([...told.names, ...open.told.names]),
        whole: open.told.whole || told.whole,
      };
    }
  }
  return papers.map(({ pages }) => ({ pages, paper: pagesOf(paper, pages) }));
}

const from1 = (count: number): number[] => Array.from({ length: count }, (_, index) => index + 1);

/** The file cut before every page with a title of its own. */
function segmentsOf(paper: Paper): { kind: TitleKind; pages: number[] }[] {
  const titles = titlesOf(paper);
  return partsOf(paper, titles).flatMap(({ title, from, to }) => {
    const starts = new Set(
      titles
        .filter(({ kind, page }) => kind === title.kind && page > title.page && page <= to)
        .map(({ page }) => page),
    );
    const segments: { kind: TitleKind; pages: number[] }[] = [{ kind: title.kind, pages: [] }];
    for (let page = from; page <= to; page += 1) {
      if (starts.has(page)) segments.push({ kind: title.kind, pages: [] });
      segments.at(-1)?.pages.push(page);
    }
    return segments;
  });
}

/** Some pages of a file, numbered as they are in it. */
function pagesOf(paper: Paper, pages: readonly number[]): Paper {
  const own = new Set(pages);
  return {
    pages: paper.pages,
    lines: paper.lines.filter(({ page }) => own.has(page)),
    blankPages: paper.blankPages.filter((page) => own.has(page)),
  };
}

function tell({ kind, fund, investor, company, figures }: PaperReading): Told {
  const said: [string, ReadFigure | undefined][] = [
    ['fund', fund],
    ['investor', investor],
    ['company', company],
    ['period_end', figures.period_end],
    ['due_date', figures.due_date],
  ];
  const has = (key: string): boolean => (figures[key]?.value ?? null) !== null;
  return {
    kind,
    names: new Map(
      said.flatMap(([role, figure]): [string, string][] => {
        if (figure === undefined || figure.value === null) return [];
        // The pages of a fund's report have the names of many over them, and stay together.
        if (kind === 'fund_report' && !figure.sure) return [];
        return [[role, plainWords(figure.value).join(' ')]];
      }),
    ),
    whole: kind !== null && (ABOUT[kind]?.some(has) ?? true),
  };
}

function isAnother(before: Told, next: Told): boolean {
  if (!next.whole || (before.kind !== null && before.kind !== next.kind)) return false;
  return [...next.names].some(([role, name]) => (before.names.get(role) ?? name) !== name);
}
