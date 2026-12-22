import type { BookChoices } from '@pb/contracts';

/*
 * What a sheet can be asked that is no field of a record: how its amounts and dates are written,
 * what the headings over its groups of rows name, and whether figures of a paper that contradict
 * each other stand. The question stands in the sheet's needs under one of these keys, and its
 * answer goes back as a fact of the sheet under the same key.
 *
 * The file reader has the same list (packages/validation/src/book/questions.ts, BOOK_ANSWERS).
 * It is written out here only while the two are built apart: with both in one branch this file
 * hands that list on.
 */

export interface BookAnswer {
  value: string;
  words: string;
}

const answers = (list: string): BookAnswer[] =>
  list.split('|').map((one) => {
    const [value = '', words = ''] = one.split('=');
    return { value, words };
  });

export const BOOK_ANSWERS = {
  scale: answers('1=Whole amounts|1000=Thousands|1000000=Millions'),
  dateOrder: answers('day first=Day first: 31/12/2026|month first=Month first: 12/31/2026'),
  decimalMark: answers('point=A point: 1,250.50|comma=A comma: 1.250,50'),
  percentStyle: answers('points=12.5 means 12.5%|fraction=0.125 means 12.5%'),
  months: answers('twelve=The last twelve months|quarter=One quarter'),
  sections: answers(
    'vehicle=The vehicle|sponsor=The sponsor|fund=The sponsor fund|client=The client|company=The company|' +
      'strategy=The strategy|sector=The sector|geography=The geography|dealType=The deal type|none=Nothing to record',
  ),
  figure: answers(
    'revenueLtm=Revenue, last twelve months|ebitdaLtm=EBITDA, last twelve months|ev=Enterprise value|' +
      'netDebt=Net debt|cash=Cash|totalEquity=Total equity|value=Value (NAV)',
  ),
  asPrinted: answers('yes=Take them as printed|no=Leave them out'),
} as const satisfies Readonly<Record<string, readonly BookAnswer[]>>;

/** The answers a question about how a sheet is written takes, or undefined for a field of a record. */
export const answersTo = (question: string): readonly BookAnswer[] | undefined =>
  Object.hasOwn(BOOK_ANSWERS, question)
    ? BOOK_ANSWERS[question as keyof typeof BOOK_ANSWERS]
    : undefined;

/**
 * What was answered to it. The unit of the amounts is said in one place only, whether the file
 * asks for it or the person changes it under "How it was read".
 */
export function saidAnswer(choices: BookChoices, sheet: string, question: string): string | null {
  const said = choices.sheets?.find((one) => one.sheet === sheet);
  return (question === 'scale' ? said?.scale : said?.fixed?.[question]) ?? null;
}
